// Which app a link leads to, and what it does there.
//
// The rules are data: src/data.js holds the Rust crate's data/apps.json (per
// app, the link shapes and the form each one has) and data/hosts.json (link
// shorteners and the top-level domains the plain-text scanner treats with
// more or less caution). Both are read once, on first use.

import { APPS, HOSTS } from "./data.js";
import { asciiLower, byteLength } from "./chars.js";
import { absolute, classifyParts, split, stripWww } from "./parse.js";

/** The longest host name the domain name system allows, in bytes. Longer ones are not looked up. */
const MAX_HOST = 253;

/** What a link does in the app it leads to. */
export const FORMS = Object.freeze(["invite", "profile", "message", "bot", "web"]);

const isScheme = (name) => /^[A-Za-z][A-Za-z0-9+-]*$/.test(name);
const isCapture = (part) => part.startsWith("{") && part.endsWith("}");

/** The parts of a path or fragment pattern, or null when "**" is not last. */
function segments(text) {
  const segs = text
    .split("/")
    .filter((part) => part !== "")
    .map((part) => {
      if (part === "**") return { rest: true };
      if (part === "*") return { any: true };
      if (isCapture(part)) return { capture: true };
      return { literal: asciiLower(part) };
    });
  const rests = segs.filter((seg) => seg.rest).length;
  const lastIsRest = segs.length > 0 && segs[segs.length - 1].rest === true;
  return rests === 0 || (rests === 1 && lastIsRest) ? segs : null;
}

const splitOnce = (s, mark) => {
  const i = s.indexOf(mark);
  return i < 0 ? null : [s.slice(0, i), s.slice(i + mark.length)];
};

/** One `match` pattern of data/apps.json: [target, rule], or null when malformed. */
function compile(pattern, app, form, not) {
  let fragment = null;
  const hash = splitOnce(pattern, "#");
  if (hash) {
    pattern = hash[0];
    fragment = segments(hash[1]);
    if (!fragment) return null;
  }
  const [base, query] = splitOnce(pattern, "?") ?? [pattern, ""];
  pattern = base;
  const queryRules = [];
  for (const part of query.split("&")) {
    if (part === "") continue;
    const pair = splitOnce(part, "=");
    if (!pair) queryRules.push(isCapture(part) ? { whole: true } : { key: asciiLower(part), capture: false });
    else if (isCapture(pair[1])) queryRules.push({ key: asciiLower(pair[0]), capture: true });
    else return null;
  }
  let target;
  let wild = false;
  let path;
  const slashed = splitOnce(pattern, "://");
  const opaque = splitOnce(pattern, ":");
  if (slashed) {
    target = { scheme: asciiLower(slashed[0]), opaque: false };
    path = slashed[1];
  } else if (opaque && isScheme(opaque[0])) {
    target = { scheme: asciiLower(opaque[0]), opaque: true };
    path = opaque[1];
  } else {
    const slash = pattern.indexOf("/");
    let host = slash < 0 ? pattern : pattern.slice(0, slash);
    path = slash < 0 ? "" : pattern.slice(slash);
    if (host.startsWith("*.")) {
      host = host.slice(2);
      wild = true;
    }
    if (host === "" || /[*{:]/.test(host)) return null;
    target = { host: asciiLower(host) };
  }
  const pathSegs = segments(path);
  if (!pathSegs) return null;
  return [target, { app, form, wild, path: pathSegs, query: queryRules, fragment, not }];
}

/** Do `parts` fit `rule`? Returns `{ kept }`, what the last `{...}` held, or null. */
function fit(rule, parts, lastTakesRest) {
  let kept = null;
  for (let i = 0; i < rule.length; i++) {
    const seg = rule[i];
    if (seg.rest) return { kept };
    if (i >= parts.length) return null;
    const part = parts[i];
    if (seg.literal !== undefined) {
      if (asciiLower(part) !== seg.literal) return null;
    } else if (seg.capture) {
      if (lastTakesRest && i + 1 === rule.length) return { kept: parts.slice(i).join("/") };
      kept = part;
    }
  }
  return parts.length === rule.length ? { kept } : null;
}

/** Does the URL fit `rule`? Returns `{ kept }`, the handle or code it names, or null. */
function matches(rule, path, query, fragment) {
  const found = fit(rule.path, path, false);
  if (!found) return null;
  let kept = found.kept;
  for (const q of rule.query) {
    if (query === null || query === "") return null;
    if (q.whole) {
      kept = query;
      continue;
    }
    let value = null;
    for (const pair of query.split("&")) {
      const kv = splitOnce(pair, "=") ?? [pair, ""];
      if (asciiLower(kv[0]) === q.key) {
        value = kv[1];
        break;
      }
    }
    if (value === null) return null;
    if (q.capture) {
      if (value === "") return null;
      kept = value;
    }
  }
  if (rule.fragment) {
    if (fragment === null) return null;
    const parts = fragment.split("/").filter((part) => part !== "");
    const inner = fit(rule.fragment, parts, true);
    if (!inner) return null;
    if (inner.kept !== null) kept = inner.kept;
  }
  if (kept !== null && rule.not.includes(kept.toLowerCase())) return null;
  return { kept };
}

const strings = (value, key) => {
  const items = value && typeof value === "object" && Array.isArray(value[key]) ? value[key] : [];
  return items.filter((item) => typeof item === "string");
};
const lowerSet = (value, key) => new Set(strings(value, key).map((s) => s.toLowerCase()));

function emptyRules() {
  const none = new Set();
  return {
    apps: [],
    byHost: new Map(),
    byScheme: new Map(),
    schemes: none,
    opaque: none,
    known: none,
    shorteners: none,
    commonTlds: none,
    wordTlds: none,
    codeTlds: none,
    sentenceWords: none,
    codeNames: none,
    productNames: none,
    dotWordStoplist: none,
  };
}

/** The rules in the two data files, or null when one is malformed. */
function load(appsJson, hostsJson) {
  const rules = emptyRules();
  rules.schemes = new Set();
  rules.opaque = new Set();
  rules.known = new Set();
  const entries = appsJson && typeof appsJson === "object" ? appsJson.apps : undefined;
  if (entries === undefined) return null;
  for (const entry of Array.isArray(entries) ? entries : []) {
    const name = entry && typeof entry === "object" ? entry.app : undefined;
    if (typeof name !== "string" || name === "" || name === "web" || !/^[a-z0-9]+$/.test(name)) return null;
    const app = rules.apps.length;
    rules.apps.push(name);
    for (const host of lowerSet(entry, "hosts")) rules.known.add(host);
    for (const link of Array.isArray(entry.links) ? entry.links : []) {
      const form = link && typeof link === "object" ? link.form : undefined;
      if (typeof form !== "string" || !FORMS.includes(form)) return null;
      if (typeof link.match !== "string") return null;
      const not = strings(link, "not").map((s) => s.toLowerCase());
      const compiled = compile(link.match, app, form, not);
      if (!compiled) return null;
      const [target, rule] = compiled;
      const add = (map, key) => {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(rule);
      };
      if (target.host !== undefined) {
        rules.known.add(target.host);
        add(rules.byHost, target.host);
      } else {
        (target.opaque ? rules.opaque : rules.schemes).add(target.scheme);
        add(rules.byScheme, target.scheme);
      }
    }
  }
  if (!hostsJson || typeof hostsJson !== "object") return null;
  rules.shorteners = lowerSet(hostsJson, "shorteners");
  for (const host of rules.shorteners) rules.known.add(host);
  rules.commonTlds = lowerSet(hostsJson, "common_tlds");
  rules.wordTlds = lowerSet(hostsJson, "word_tlds");
  rules.codeTlds = lowerSet(hostsJson, "code_tlds");
  rules.sentenceWords = lowerSet(hostsJson, "sentence_words");
  rules.codeNames = lowerSet(hostsJson, "code_names");
  rules.productNames = lowerSet(hostsJson, "product_names");
  rules.dotWordStoplist = lowerSet(hostsJson, "dot_word_stoplist");
  return rules;
}

let RULES;

/** The bundled rules, read once. */
export const getRules = () => (RULES ??= load(APPS, HOSTS) ?? emptyRules());

/** Is `host` (lower case), or a domain above it, in `names`? */
function within(names, host) {
  if (byteLength(host) > MAX_HOST) return false;
  let rest = host;
  for (;;) {
    if (names.has(rest)) return true;
    const dot = rest.indexOf(".");
    if (dot < 0) return false;
    rest = rest.slice(dot + 1);
  }
}

/** Does `host` belong to an app or a link shortener? */
export const knownHost = (rules, host) => within(rules.known, host);

/** The app, form and handle of a link that is not Telegram's: [app, form, kept] or null. */
function read(rules, url) {
  const hit = (rule, kept) => [rules.apps[rule.app], rule.form, kept];
  if (!url.web) {
    // "whatsapp://send?phone=1" and "skype:name": the parts after the scheme.
    const parts = [url.authority, ...url.path.split("/")].filter((part) => part !== "");
    for (const rule of rules.byScheme.get(url.scheme) ?? []) {
      const found = matches(rule, parts, url.query, url.fragment);
      if (found) return hit(rule, found.kept);
    }
    return null;
  }
  const host = stripWww(url.host);
  if (byteLength(host) > MAX_HOST) return null;
  const parts = url.path.split("/").filter((part) => part !== "");
  let domain = host;
  for (;;) {
    for (const rule of rules.byHost.get(domain) ?? []) {
      if (domain.length === host.length || rule.wild) {
        const found = matches(rule, parts, url.query, url.fragment);
        if (found) return hit(rule, found.kept);
      }
    }
    const dot = domain.indexOf(".");
    if (dot < 0) return null;
    domain = domain.slice(dot + 1);
  }
}

/** The apps whose links are labelled, as their names appear in labels. */
export const apps = () => [...getRules().apps];

const FORM_OF = {
  invite: "invite",
  folder: "invite",
  bot: "bot",
  mini_app: "bot",
  username: "profile",
  user: "profile",
  phone: "message",
};

function isIp(host) {
  const number = (part) => /^0x[0-9A-Fa-f]+$/.test(part) || /^[0-9]+$/.test(part);
  return host.startsWith("[") || (host !== "" && host.split(".").every(number));
}

export const reason = (code, detail) => ({ code, detail });

/**
 * What `url` leads to, as a plain object without a place in a text:
 * `{ app, form, url, host, handleOrCode, telegram, span: null, confidence, reasons }`.
 */
export function readLink(url) {
  const rules = getRules();
  url = absolute(url);
  const [kind, host, username, param] = classifyParts(url);
  const parts = split(url);
  const link = {
    app: "web",
    form: "web",
    url,
    host,
    handleOrCode: null,
    telegram: null,
    span: null,
    confidence: "high",
    reasons: [],
  };
  if (kind !== "web") {
    link.app = "telegram";
    link.form = FORM_OF[kind] ?? "web";
    link.telegram = kind;
    link.handleOrCode = kind === "invite" || kind === "folder" || kind === "phone" ? param : username;
  } else if (parts) {
    const found = read(rules, parts);
    if (found) [link.app, link.form, link.handleOrCode] = found;
    if (!parts.web) link.host = parts.scheme;
  }
  if (parts && parts.web) {
    if (parts.authority.includes("@")) {
      link.reasons.push(
        reason("credentials_in_url", "The link has a user name before the host, which can hide where it really leads."),
      );
    }
    if (isIp(parts.host)) {
      link.reasons.push(reason("ip_host", "The link leads to a numeric address instead of a domain name."));
    }
    if (parts.host.split(".").some((label) => label.startsWith("xn--"))) {
      link.reasons.push(
        reason("punycode_host", "The host is an encoded international name (punycode), which can imitate another name."),
      );
    }
    if (rules.shorteners.has(stripWww(parts.host))) {
      link.reasons.push(
        reason("shortener", "The link goes through a link shortener, so its destination is not visible."),
      );
    }
  }
  return link;
}
