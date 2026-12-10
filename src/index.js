/**
 * Find every link in a Telegram message, including the hidden ones.
 *
 * Links hide in many places: in the text, behind words (`text_link`
 * entities), on inline buttons, as @mentions, and broken up with spaces
 * ("t . me/name") so Telegram does not turn them into links. `extract` finds
 * them all in a Bot API message and says what each one is: an invite, a bot,
 * a mini app, a username, a website. `addToGroupLink` builds the link that
 * adds your own bot to a group with the admin rights it needs. The
 * JavaScript port of the Python package `targa-links`; both give the same
 * answers.
 */

import TLDS from "./tlds.js";

/** What a link points to. See `classify`. */
export const KINDS = Object.freeze([
  "invite", "folder", "bot", "mini_app", "username", "user", "message", "phone", "proxy", "telegram", "web",
]);

/** Where a link was found. */
export const SOURCES = Object.freeze(["text", "spaced", "hidden", "mention", "button"]);

/** Admin rights an add-to-group link can ask for, as Telegram names them. */
export const ADMIN_RIGHTS = Object.freeze([
  "change_info", "post_messages", "edit_messages", "delete_messages", "restrict_members",
  "invite_users", "pin_messages", "manage_topics", "promote_members", "manage_video_chats",
  "anonymous", "manage_chat", "post_stories", "edit_stories", "delete_stories",
  "manage_direct_messages", "manage_tags",
]);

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
const clean = (url) => url.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "").replace(/[\t\n\r]/g, "");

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

const TRIM_SPACE = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, "gu");
const absolute = (url) => {
  url = url.replace(TRIM_SPACE, "");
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

function makeLink(url, source, label = null, kindOverride = null) {
  const [kind, host, username, param] = classifyParts(url);
  let deceptive = false;
  if (label !== null) {
    const shown = visibleLinks(label);
    const target = `${stripWww(host)}|${(username ?? "").toLowerCase()}`;
    if (shown.length && shown.every(([, h, u]) => `${stripWww(h)}|${(u ?? "").toLowerCase()}` !== target)) deceptive = true;
  }
  return Object.freeze({ url, kind: kindOverride ?? kind, source, host, username, param, label, deceptive });
}

// --- links in text -----------------------------------------------------------

let tldSet;
const tlds = () => (tldSet ??= new Set(TLDS.split(" ")));

const LABEL = `[${ALNUM}](?:[${ALNUM}]|-){0,62}`;
const NOT_GLUED = `(?<![${W}@./:\\-])`;
const URL_RE = new RegExp(
  `${NOT_GLUED}(?:(?:${ci("https")}?|${ci("tg")}|${ci("ton")})://|${ci("tg")}:(?=[A-Za-z]))[^${SPACE}<>"]+` +
    `|${NOT_GLUED}(?:${LABEL}\\.)+${LABEL}(?::[0-9]{1,5})?(?:[/?#][^${SPACE}<>"]*)?`,
  "gu",
);
const HOST_RE = new RegExp(`^(?:${LABEL}\\.)+(${LABEL})`, "u");
const TRAILING = ".,;:!?'\"»”’>";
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

const count = (s, ch) => s.split(ch).length - 1;

function trim(url) {
  while (url) {
    const last = url[url.length - 1];
    if (TRAILING.includes(last)) url = url.slice(0, -1);
    else if (last === ")" && count(url, "(") < count(url, ")")) url = url.slice(0, -1);
    else if (last === "]" && count(url, "[") < count(url, "]")) url = url.slice(0, -1);
    else break;
  }
  return url;
}

/** Links written in `text`: [url, host, username, param], in order. */
function visibleLinks(text) {
  const out = [];
  for (const m of text.matchAll(URL_RE)) {
    const raw = trim(m[0]);
    if (!raw.includes("://") && !raw.toLowerCase().startsWith("tg:")) {
      const host = HOST_RE.exec(raw);
      if (!host || !tlds().has(host[1].toLowerCase())) continue;
    }
    const url = absolute(raw);
    const [, host, username, param] = classifyParts(url);
    out.push([url, host, username, param]);
  }
  return out;
}

function spacedLinks(text) {
  const clean = text.replace(INVISIBLE, "");
  return [...clean.matchAll(SPACED)].map((m) => `https://t.me/${m[3].replace(new RegExp(`${SP}+`, "gu"), "")}`);
}

/**
 * Links written in plain `text`: shown links, spaced-out Telegram links and
 * @mentions. Use `extract` for a whole message: it also reads hidden links
 * and buttons. A bare domain counts only when it ends in a real top-level
 * domain.
 */
export function findLinks(text, { mentions = true } = {}) {
  const found = [];
  const seen = new Set();
  const add = (link) => {
    const key = `${link.url}\u0000${link.source}`;
    if (seen.has(key) || (link.source === "spaced" && seen.has(`${link.url}\u0000text`))) return;
    seen.add(key);
    found.push(link);
  };
  for (const [url] of visibleLinks(text)) add(makeLink(url, "text"));
  for (const url of spacedLinks(text)) add(makeLink(url, "spaced"));
  if (mentions) for (const m of text.matchAll(MENTION)) add(makeLink(`https://t.me/${m[1]}`, "mention"));
  return found;
}

// --- links in a message ------------------------------------------------------

const get = (obj, name) => (obj == null ? undefined : obj[name]);
// Some libraries hand over enum-like values that print as "Type.TEXT_LINK".
const entityType = (e) => {
  const t = String(get(e, "type") ?? "");
  return t.slice(t.lastIndexOf(".") + 1).toLowerCase();
};

/** `text` with the words of hidden links blanked out. */
function maskLabels(text, entities) {
  const spans = [];
  for (const e of entities ?? []) {
    if (entityType(e) === "text_link" || entityType(e) === "text_mention") {
      const lo = get(e, "offset") ?? 0;
      spans.push([lo, lo + (get(e, "length") ?? 0)]);
    }
  }
  if (!spans.length) return text;
  let out = "";
  let pos = 0; // UTF-16 code units, as the Bot API counts them
  for (const ch of text) {
    out += spans.some(([lo, hi]) => lo <= pos && pos < hi) ? " " : ch;
    pos += ch.length;
  }
  return out;
}

function entityLinks(text, entities) {
  const out = [];
  for (const e of entities ?? []) {
    const kind = entityType(e);
    const offset = get(e, "offset") ?? 0;
    const shown = text.substring(offset, offset + (get(e, "length") ?? 0));
    if (kind === "url") out.push(makeLink(absolute(shown), "text"));
    else if (kind === "text_link" && get(e, "url")) out.push(makeLink(get(e, "url"), "hidden", shown));
    else if (kind === "mention" && shown.startsWith("@")) out.push(makeLink(`https://t.me/${shown.slice(1)}`, "mention"));
    else if (kind === "text_mention" && get(get(e, "user"), "id") != null) {
      out.push(makeLink(`tg://user?id=${get(get(e, "user"), "id")}`, "mention", shown));
    }
  }
  return out;
}

function buttonLinks(markup) {
  const out = [];
  for (const row of get(markup, "inline_keyboard") ?? []) {
    for (const button of row ?? []) {
      const label = get(button, "text") ?? null;
      if (get(button, "url")) out.push(makeLink(get(button, "url"), "button", label));
      const login = get(get(button, "login_url"), "url");
      if (login) out.push(makeLink(login, "button", label));
      const app = get(get(button, "web_app"), "url");
      if (app) out.push(makeLink(app, "button", label, "mini_app"));
    }
  }
  return out;
}

/**
 * Every link in a Telegram message, each with its kind and where it was found.
 *
 * `message` is a Bot API Message, such as grammY's `ctx.message` or
 * Telegraf's `ctx.message`. Reads the text or caption, its entities, spaced-out
 * Telegram links and the inline keyboard (URL, login and web app buttons).
 * Each link appears once per source, grouped in the order of SOURCES.
 */
export function extract(message, { mentions = true } = {}) {
  let found = [];
  for (const [textField, entitiesField] of [["text", "entities"], ["caption", "caption_entities"]]) {
    const text = get(message, textField);
    if (!text) continue;
    const entities = get(message, entitiesField);
    found.push(...findLinks(maskLabels(text, entities), { mentions }), ...entityLinks(text, entities));
  }
  found.push(...buttonLinks(get(message, "reply_markup")));
  if (!mentions) found = found.filter((link) => link.source !== "mention");
  const unique = new Map();
  const textUrls = new Set();
  for (const link of found) {
    if (link.source === "spaced" && textUrls.has(link.url)) continue;
    const key = `${link.url}\u0000${link.source}\u0000${link.label}`;
    if (!unique.has(key)) unique.set(key, link);
    if (link.source === "text") textUrls.add(link.url);
  }
  return [...unique.values()].sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source));
}

// --- add-to-group links ------------------------------------------------------

const PARAM = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The link that adds `bot` to a group (or channel) with the admin rights it needs.
 *
 * `rights` are names from ADMIN_RIGHTS. `source` is a start parameter (up to
 * 64 letters, digits, "_" or "-"); once the bot is added, the group receives
 * "/start@<bot> <source>". For a channel (`channel: true`) at least one
 * right is required and `source` is not allowed. Throws a RangeError on bad
 * input.
 *
 * addToGroupLink("my_bot", { rights: ["delete_messages", "restrict_members"], source: "site" })
 * // "https://t.me/my_bot?startgroup=site&admin=delete_messages+restrict_members"
 */
export function addToGroupLink(bot, { rights = [], source = null, channel = false } = {}) {
  const name = bot.trim().replace(/^@/, "");
  if (!USERNAME.test(name)) throw new RangeError(`not a bot username: ${JSON.stringify(bot)}`);
  const wanted = [...new Set(rights)];
  const unknown = wanted.filter((r) => !ADMIN_RIGHTS.includes(r));
  if (unknown.length) throw new RangeError(`unknown admin rights: ${unknown.join(", ")}`);
  if (source != null && !PARAM.test(source)) throw new RangeError("source must be 1 to 64 letters, digits, '_' or '-'");
  let query;
  if (channel) {
    if (source != null) throw new RangeError("a channel link takes no source parameter");
    if (!wanted.length) throw new RangeError("a channel link needs at least one admin right");
    query = "startchannel";
  } else {
    query = source == null ? "startgroup" : `startgroup=${source}`;
  }
  if (wanted.length) query += `&admin=${wanted.join("+")}`;
  return `https://t.me/${name}?${query}`;
}
