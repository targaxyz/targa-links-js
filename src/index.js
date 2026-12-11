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

import {
  INVISIBLE, MENTION, SP, SPACED, USERNAME, absolute, classifyParts, deceptive as misleads, visibleLinks,
} from "./parse.js";

export { classify } from "./parse.js";
export {
  FORMS, apps, appLink, appLinkLabel, appLinks, appLinksWith, DEFAULT_FIND_OPTIONS, findings, findingsHtml,
  findingsMarkdown, findingsWith, isDeceptive, toFinding,
} from "./findings.js";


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


function makeLink(url, source, label = null, kindOverride = null) {
  const [kind, host, username, param] = classifyParts(url);
  const deceptive = label !== null && misleads(label, host, username);
  return Object.freeze({ url, kind: kindOverride ?? kind, source, host, username, param, label, deceptive });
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
