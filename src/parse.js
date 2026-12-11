// Reading one URL as a browser reads it, and the links written in plain
// text (shown links, spaced-out Telegram links, @mentions), as the Python
// package reads them. Shared by `extract`, `findLinks` and the findings.

import { codePoints, isAlnum, isAsciiAlpha, isSpace, isWord } from "./chars.js";
import TLDS from "./tlds.js";

// Character classes written to match Python's re classes.
const W = "\\p{L}\\p{N}_"; // \w
const ALNUM = "\\p{L}\\p{N}"; // [^\W_]
const SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000"; // \s

// --- URL parsing -------------------------------------------------------------

const TELEGRAM_HOSTS = ["t.me", "telegram.me", "telegram.dog"];

// Paths on t.me that are not usernames; also never taken as <name>.t.me.
const RESERVED = new Set([
  "addemoji", "addlist", "addstickers", "addstyle", "addtheme", "auction", "auth", "boost",
  "call", "confirmphone", "contact", "giftcode", "invoice", "joinchat", "login", "m", "nft",
  "proxy", "setlanguage", "share", "socks", "web", "a", "k", "z", "c", "s", "iv", "bg", "www",
]);

const USERNAME = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
const DIGITS = /^[0-9]+$/;
const PARTS = /^([A-Za-z][A-Za-z0-9+.\-]*):(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?/;

// Schemes browsers parse as "special" (WHATWG URL): "\\" counts as "/", and
// any run of slashes after "scheme:" leads to the host ("https:t.me/x").
const SPECIAL = new Set(["http", "https", "ws", "wss", "ftp"]);
// Label separators that host parsing (UTS #46) reads as ".".
const DOTS = /[\u3002\uff0e\uff61]/g;
const PERCENT = /(?:%[0-9A-Fa-f]{2})+/g;
// Code points host parsing drops (UTS #46 "ignored" after NFKC, as WHATWG URL
// parsers apply it): soft hyphen, zero width space, word joiner, variation
// selectors, Hangul fillers and the like. "t\u00ad.me" opens t.me.
const IGNORED = /[\u00ad\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u2060-\u2064\u206a-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0100}-\u{e01ef}]/gu;
// Browsers remove ASCII tab and newlines anywhere in a URL, and C0 controls
// and spaces at either end, before parsing it.
// (Trimmed by hand: a regular expression anchored at the end would read a
// long run of spaces once per character.)
const clean = (url) => trimWith(url, (c) => c <= 0x20).replace(/[\t\n\r]/g, "");

/** `s` without the characters `drop` matches (by code point) at either end. */
function trimWith(s, drop) {
  let start = 0;
  let end = s.length;
  while (start < end && drop(s.codePointAt(start))) start += s.codePointAt(start) > 0xffff ? 2 : 1;
  while (end > start) {
    const low = s.charCodeAt(end - 1);
    const pair = low >= 0xdc00 && low <= 0xdfff && end - 2 >= start && (s.charCodeAt(end - 2) & 0xfc00) === 0xd800;
    const cp = pair ? s.codePointAt(end - 2) : low;
    if (!drop(cp)) break;
    end -= pair ? 2 : 1;
  }
  return s.slice(start, end);
}

// `word` matching either case of ASCII letters only, as the Python port does.
const ci = (word) => [...word].map((c) => `[${c.toUpperCase()}${c.toLowerCase()}]`).join("");

/** `url` as a browser reads it when its scheme is special: backslashes before
 * the query are slashes, and "https:t.me" or "https:/t.me" mean "https://t.me". */
function special(url) {
  const i = url.indexOf(":");
  const scheme = url.slice(0, i);
  const rest = url.slice(i + 1);
  const cuts = [rest.indexOf("?"), rest.indexOf("#")].filter((n) => n >= 0);
  const cut = cuts.length ? Math.min(...cuts) : rest.length;
  const head = rest.slice(0, cut).replaceAll("\\", "/").replace(/^\/+/, "");
  return `${scheme}://${head}${rest.slice(cut)}`;
}

const utf8 = new TextDecoder("utf-8");
const isAscii = (s) => /^[\x00-\x7f]*$/.test(s);

/** The host of `authority` as a browser opens it: no user or port,
 * percent-decoded, fullwidth letters and dots folded (NFKC, UTS #46 dots),
 * ignored code points such as a soft hyphen dropped. */
function hostOf(authority) {
  let host = authority.slice(authority.lastIndexOf("@") + 1).replace(/:[0-9]*$/, "");
  if (host.includes("%")) {
    host = host.replace(PERCENT, (run) => utf8.decode(new Uint8Array(run.slice(1).split("%").map((h) => parseInt(h, 16)))));
  }
  if (!isAscii(host)) host = host.normalize("NFKC").replace(DOTS, ".").replace(IGNORED, "");
  return host.toLowerCase().replace(/\.+$/, "");
}

function parseQuery(q) {
  const out = new Map();
  for (const pair of (q ?? "").split("&")) {
    if (!pair) continue;
    const i = pair.indexOf("=");
    const key = (i < 0 ? pair : pair.slice(0, i)).toLowerCase();
    if (!out.has(key)) out.set(key, i < 0 ? "" : pair.slice(i + 1));
  }
  return out;
}

/** [scheme, host, path segments, query] without decoding anything. */
function parse(url) {
  url = clean(url);
  let m = PARTS.exec(url);
  if (!m) return ["", "", [], new Map()];
  const scheme = m[1].toLowerCase();
  if (SPECIAL.has(scheme)) {
    m = PARTS.exec(special(url));
    if (!m) return ["", "", [], new Map()];
  }
  let host = hostOf(m[2] ?? "");
  let path = m[3];
  if (scheme === "tg" && m[2] === undefined && path && !path.includes("/")) {
    host = path.toLowerCase(); // tg:resolve?domain=...
    path = "";
  }
  return [scheme, host, path.split("/").filter(Boolean), parseQuery(m[4])];
}

const stripWww = (host) => (host.startsWith("www.") ? host.slice(4) : host);

/** [is Telegram's host, username of a <username>.t.me host]. */
function telegramHost(host) {
  host = stripWww(host);
  if (TELEGRAM_HOSTS.includes(host)) return [true, null];
  for (const base of TELEGRAM_HOSTS) {
    if (host.endsWith(`.${base}`)) {
      const sub = host.slice(0, -base.length - 1);
      if (USERNAME.test(sub) && !RESERVED.has(sub)) return [true, sub];
    }
  }
  return [false, null];
}

function usernameKind(username, rest, q) {
  if (rest.length) {
    if (DIGITS.test(rest[0]) || rest[0] === "s") return ["message", null];
    return ["mini_app", q.get("startapp") ?? null]; // t.me/<bot>/<app>
  }
  if (q.has("startapp")) return ["mini_app", q.get("startapp")];
  for (const key of ["start", "startgroup", "startchannel"]) {
    if (q.has(key)) return ["bot", q.get(key) || null];
  }
  if (q.has("admin") || q.has("ref")) return ["bot", null];
  if (username.toLowerCase().endsWith("bot")) return ["bot", null];
  return ["username", null];
}

/** [kind, host, username, param]. */
function classifyParts(url) {
  let [scheme, host, seg, q] = parse(url);
  if (scheme === "tg") return classifyTg(host, q);
  if (!["http", "https", "ton"].includes(scheme) || !host) return ["web", host, null, null];
  const [isTelegram, sub] = telegramHost(host);
  if (!isTelegram) return ["web", host, null, null];
  host = "t.me";
  if (sub) seg = [sub, ...seg];
  if (!seg.length) return ["telegram", host, null, null];
  const first = seg[0];
  if (first.startsWith("+")) {
    const rest = first.slice(1);
    if (DIGITS.test(rest)) return ["phone", host, null, rest];
    return ["invite", host, null, rest || null];
  }
  const low = first.toLowerCase();
  if (low === "joinchat") return ["invite", host, null, seg[1] ?? null];
  if (low === "addlist") return ["folder", host, null, seg[1] ?? null];
  if (low === "proxy" || low === "socks") return ["proxy", host, null, null];
  if (low === "c") return ["message", host, null, null];
  if (low === "s" && seg.length > 1 && USERNAME.test(seg[1])) return ["username", host, seg[1], null];
  if (RESERVED.has(low) || first.startsWith("$") || !USERNAME.test(first)) return ["telegram", host, null, null];
  const [kind, param] = usernameKind(first, seg.slice(1), q);
  return [kind, host, first, param];
}

function classifyTg(action, q) {
  const host = "tg";
  if (action === "resolve") {
    if (q.has("phone")) return ["phone", host, null, q.get("phone")];
    const name = q.get("domain");
    if (!name || !USERNAME.test(name)) return ["telegram", host, null, null];
    if (q.has("post") || q.has("story")) return ["message", host, name, null];
    const rest = q.get("appname") ? [q.get("appname")] : [];
    const [kind, param] = usernameKind(name, rest, q);
    return [kind, host, name, param];
  }
  if (action === "join") return ["invite", host, null, q.get("invite") || null];
  if (action === "addlist") return ["folder", host, null, q.get("slug") || null];
  if (action === "proxy" || action === "socks") return ["proxy", host, null, null];
  if (action === "privatepost") return ["message", host, null, null];
  if (action === "user" || action === "openmessage") return ["user", host, null, null];
  return ["telegram", host, null, null];
}

const ONE_SPACE = new RegExp(`^[${SPACE}]$`, "u");
const isSpaceCp = (c) => ONE_SPACE.test(String.fromCodePoint(c));
const absolute = (url) => {
  url = trimWith(url, isSpaceCp);
  return PARTS.test(clean(url)) ? url : `https://${url}`;
};

/**
 * What `url` points to, one of KINDS: "invite", "folder", "bot", "mini_app",
 * "username", "user", "message", "phone", "proxy", "telegram" or "web".
 * Covers t.me, telegram.me, telegram.dog, <name>.t.me and tg: links. A URL
 * without a scheme is read as https://.
 */
export function classify(url) {
  return classifyParts(absolute(url))[0];
}

// --- links in text -----------------------------------------------------------

let tldSet;
const tlds = () => (tldSet ??= new Set(TLDS.split(" ")));

const MENTION = new RegExp(`(?<![${W}@/.])@([A-Za-z][A-Za-z0-9_]{3,31})(?![${W}])`, "gu");

// Telegram links broken up so the app does not make them clickable. No two
// whitespace runs touch, so a long run of spaces cannot make matching slow.
const SP = `[${SPACE}]`;
const SPACED = new RegExp(
  `(?<![${W}.])(${ci("t")}|${ci("telegram")})` +
    `(?:${SP}*(?:[.,·‧•∙․。．]|\\[${SP}*\\.${SP}*\\]|\\(${SP}*\\.${SP}*\\))${SP}*|${SP}+${ci("dot")}${SP}+)` +
    `(${ci("me")}|${ci("dog")})(?![${W}])${SP}*/${SP}*` +
    `(\\+?[A-Za-z0-9_]{1,64}(?:${SP}*/${SP}*[A-Za-z0-9_]{1,64})?)`,
  "gu",
);
// Invisible characters dropped before looking for spaced links.
const INVISIBLE = /[­͏᠎​-‏⁠-⁤﻿]/g;

const TRAILING = ".,;:!?'\"»”’>";

/** `url` without the punctuation that follows a link in a sentence, and without closing brackets never opened inside it. */
function trimUrl(url) {
  let round = 0;
  let square = 0;
  let roundClosed = 0;
  let squareClosed = 0;
  for (let i = 0; i < url.length; i++) {
    const c = url[i];
    if (c === "(") round++;
    else if (c === "[") square++;
    else if (c === ")") roundClosed++;
    else if (c === "]") squareClosed++;
  }
  let end = url.length;
  while (end > 0) {
    const last = url[end - 1];
    if (last === ")" && round < roundClosed) roundClosed--;
    else if (last === "]" && square < squareClosed) squareClosed--;
    else if (!TRAILING.includes(last)) break;
    end--;
  }
  return url.slice(0, end);
}

// The scanners below read code points (see `codePoints`) and each character
// a bounded number of times, where the regular expressions they replace
// could read a long run again from every place in it.

/** A domain label at `at`: a letter or digit, then up to 62 letters, digits or hyphens. Returns where it ends, or -1. */
function labelEnd(cps, at) {
  if (at >= cps.length || !isAlnum(cps[at])) return -1;
  let i = at + 1;
  for (let count = 0; i < cps.length; i++, count++) {
    if (count === 62 || !(isAlnum(cps[i]) || cps[i] === 0x2d)) return i;
  }
  return i;
}

/**
 * A host at `at`: labels each followed by a dot, then a last label. Returns
 * where the last label starts and ends, or null. Greedy like
 * `(?:LABEL\.)+LABEL`: when no label follows the last dot it gives that dot
 * back ("a.b." is the host "a.b").
 */
function hostAt(cps, at) {
  let dotted = 0;
  let previous = at;
  let next = at;
  for (;;) {
    const end = labelEnd(cps, next);
    if (end >= 0 && cps[end] === 0x2e) {
      dotted++;
      previous = next;
      next = end + 1;
    } else if (end >= 0 && dotted >= 1) return [next, end];
    else if (end < 0 && dotted >= 2) return [previous, next - 1];
    else return null;
  }
}

const inUrl = (c) => !(isSpace(c) || c === 0x3c || c === 0x3e || c === 0x22);

function urlRun(cps, from) {
  while (from < cps.length && inUrl(cps[from])) from++;
  return from;
}

/** Do the code points at `at` spell `word`, in either case of ASCII letters? */
function startsWithCi(cps, at, word) {
  if (at + word.length > cps.length) return false;
  for (let i = 0; i < word.length; i++) {
    let c = cps[at + i];
    if (c >= 0x41 && c <= 0x5a) c += 0x20;
    if (c !== word.charCodeAt(i)) return false;
  }
  return true;
}

/** A link with a scheme at `at`: "http://", "https://", "tg://", "ton://" or "tg:" before a letter, then everything up to whitespace. */
function schemeUrl(cps, at) {
  for (const prefix of ["https://", "http://", "tg://", "ton://"]) {
    if (startsWithCi(cps, at, prefix)) {
      const n = at + prefix.length;
      if (n < cps.length && inUrl(cps[n])) return urlRun(cps, n);
      break;
    }
  }
  if (startsWithCi(cps, at, "tg:") && at + 3 < cps.length && isAsciiAlpha(cps[at + 3])) return urlRun(cps, at + 3);
  return -1;
}

/** A link without a scheme at `at`: a host, then maybe a port and a path. */
function bareUrl(cps, at) {
  const host = hostAt(cps, at);
  if (!host) return -1;
  let end = host[1];
  if (cps[end] === 0x3a) {
    let digits = 0;
    while (digits < 5 && end + 1 + digits < cps.length && cps[end + 1 + digits] >= 0x30 && cps[end + 1 + digits] <= 0x39) digits++;
    if (digits > 0) end += 1 + digits;
  }
  if (cps[end] === 0x2f || cps[end] === 0x3f || cps[end] === 0x23) end = urlRun(cps, end + 1);
  return end;
}

/** May a link start right after `prev`? Not inside a word, an email address, a path or another link. */
const glued = (prev) => prev >= 0 && (isWord(prev) || prev === 0x40 || prev === 0x2e || prev === 0x2f || prev === 0x3a || prev === 0x2d);

/** Links written in `text`: [url, host, username, param], in order. */
function visibleLinks(text) {
  const { text: t, cps, units } = codePoints(text);
  const out = [];
  let prev = -1;
  let at = 0;
  while (at < cps.length) {
    let end = -1;
    if (!glued(prev)) {
      end = schemeUrl(cps, at);
      if (end < 0) end = bareUrl(cps, at);
    }
    if (end < 0) {
      prev = cps[at];
      at += 1;
      continue;
    }
    const raw = trimUrl(t.slice(units[at], units[end]));
    prev = cps[end - 1];
    at = end;
    if (!raw.includes("://") && !/^[Tt][Gg]:/.test(raw)) {
      // A bare domain counts only when it ends in a real top-level domain.
      const r = codePoints(raw);
      const host = hostAt(r.cps, 0);
      if (!host || !tlds().has(r.text.slice(r.units[host[0]], r.units[host[1]]).toLowerCase())) continue;
    }
    const url = absolute(raw);
    const [, host, username, param] = classifyParts(url);
    out.push([url, host, username, param]);
  }
  return out;
}

/**
 * `url` split into the parts the app rules match on, read as a browser reads
 * it: `{ scheme, web, authority, host, path, query, fragment }`, or null when
 * it has no scheme. `url` must carry one (see `absolute`).
 */
function split(url) {
  url = clean(url);
  const first = PARTS.exec(url);
  if (!first) return null;
  const scheme = first[1].toLowerCase();
  let text = SPECIAL.has(scheme) ? special(url) : url;
  let fragment = null;
  const hash = text.indexOf("#");
  if (hash >= 0) {
    fragment = text.slice(hash + 1);
    text = text.slice(0, hash);
  }
  const m = PARTS.exec(text);
  if (!m) return null;
  const authority = m[2] ?? "";
  return {
    scheme,
    web: scheme === "http" || scheme === "https",
    authority,
    host: hostOf(authority),
    path: m[3],
    query: m[4] ?? null,
    fragment,
  };
}

/** Do the words of `label` read as a link, and as none that leads to `[host, username]`? */
function deceptive(label, host, username) {
  const shown = visibleLinks(label);
  const target = `${stripWww(host)}|${(username ?? "").toLowerCase()}`;
  return shown.length > 0 && shown.every(([, h, u]) => `${stripWww(h)}|${(u ?? "").toLowerCase()}` !== target);
}

export {
  ALNUM, INVISIBLE, MENTION, PARTS, SP, SPACE, SPACED, USERNAME, W,
  absolute, classifyParts, deceptive, split, clean, isSpaceCp, trimWith, hostOf, isAscii, special, SPECIAL, stripWww, tlds, trimUrl, visibleLinks,
};
