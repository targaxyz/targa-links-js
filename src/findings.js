// Links on any platform: every link in plain text, Markdown or HTML as a
// finding (the result type the Targa tools share) or as an app link, with
// the app it leads to, where it sits and how it was written. The port of the
// Rust crate targa-links 0.2.0: the same answers.

import { CONFIDENCES, finding, spans } from "targa-finding";

import { wellFormed } from "./chars.js";
import {
  CODE_NAME,
  DEFANGED,
  DISGUISES,
  DOT_LOOKALIKE,
  DOT_WORD,
  FULLWIDTH,
  INVISIBLE,
  MISSING_SPACE,
  PRODUCT_NAME,
  SCHEME,
  SPACED,
  UNCOMMON_TLD,
  atLeast,
  mentions as mentionsIn,
  scan,
} from "./find.js";
import * as markup from "./markup.js";
import { absolute, classifyParts, deceptive, split } from "./parse.js";
import { FORMS, apps, getRules, readLink, reason } from "./rules.js";

export { FORMS, apps };

/** The options `findingsWith` and the others use when given none. */
export const DEFAULT_FIND_OPTIONS = Object.freeze({
  allow: Object.freeze([]),
  plain: true,
  schemeless: true,
  disguised: true,
  mentions: false,
  minConfidence: "low",
});

/** The options with the defaults filled in, checked. */
function resolve(options) {
  if (options == null) return DEFAULT_FIND_OPTIONS;
  if (typeof options !== "object") throw new TypeError("options must be an object");
  const o = { ...DEFAULT_FIND_OPTIONS };
  for (const key of Object.keys(DEFAULT_FIND_OPTIONS)) if (options[key] !== undefined) o[key] = options[key];
  if (typeof o.allow === "string" || o.allow == null || typeof o.allow[Symbol.iterator] !== "function") {
    throw new TypeError("options.allow must be a list of hosts");
  }
  o.allow = [...o.allow].map(String);
  if (!CONFIDENCES.includes(o.minConfidence)) throw new TypeError(`unknown confidence: ${o.minConfidence}`);
  for (const key of ["plain", "schemeless", "disguised", "mentions"]) o[key] = Boolean(o[key]);
  return o;
}

const trimWhite = (s) => s.replace(/^\p{White_Space}+/u, "").replace(/(?<!\p{White_Space})\p{White_Space}+$/u, "");
const asciiLowerString = (s) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** Is `host` on the allow list? An entry covers the host and every subdomain. */
function allows(options, host) {
  for (const raw of options.allow) {
    let entry = trimWhite(raw);
    while (entry.startsWith("*.")) entry = entry.slice(2);
    entry = entry.replace(/^\.+/, "");
    let end = entry.length;
    while (end > 0 && entry[end - 1] === ".") end--;
    entry = entry.slice(0, end);
    if (entry === "" || host.length < entry.length) continue;
    const tail = host.slice(host.length - entry.length);
    if (asciiLowerString(tail) !== asciiLowerString(entry)) continue;
    if (host.length === entry.length || host[host.length - entry.length - 1] === ".") return true;
  }
  return false;
}

/** Is a link written this way wanted? */
function wants(options, flags) {
  if (flags & DISGUISES) return options.disguised;
  if (flags & SCHEME) return options.plain;
  return options.schemeless;
}

const WRITTEN = [
  [DEFANGED, "defanged", 'The link is written with brackets around a dot or with "hxxp", so apps do not make it clickable.'],
  [SPACED, "spaced", "The link is broken up with spaces, so apps do not make it clickable."],
  [DOT_WORD, "dot_as_word", 'The dot of the link is written as the word "dot".'],
  [DOT_LOOKALIKE, "dot_lookalike", "A character that looks like a dot stands in for the dot of the link."],
  [FULLWIDTH, "fullwidth", "The link is written with fullwidth or other compatibility characters."],
  [INVISIBLE, "invisible_characters", "Invisible characters are placed inside the link."],
  [
    UNCOMMON_TLD,
    "uncommon_tld",
    "The name ends like a domain, but the ending is also an ordinary word or file type, so this may not be a link.",
  ],
  [
    MISSING_SPACE,
    "missing_space",
    "This reads like two sentences with the space after the full stop left out, so it may not be a link.",
  ],
  [
    CODE_NAME,
    "code_name",
    'The name starts the way a property is read in code ("self.", "s."), so it may not be a link.',
  ],
  [PRODUCT_NAME, "product_name", "The name is also the name of a well-known product, so this may not be a link."],
];

/** The reasons that say how a link was written, from the scanner's flags. */
function written(flags) {
  const reasons = [];
  if (!(flags & SCHEME)) reasons.push(reason("no_scheme", 'The link is written without "http://" or "https://".'));
  else if (!(flags & DISGUISES)) reasons.push(reason("plain", "The link is written in full, with its scheme."));
  for (const [flag, code, detail] of WRITTEN) if (flags & flag) reasons.push(reason(code, detail));
  return reasons;
}

/** A link found by the scanner, labelled; null when the options leave it out. Its span is [startByte, endByte]. */
function foundLink(hit, options) {
  if (!wants(options, hit.flags) || !atLeast(hit.confidence, options.minConfidence)) return null;
  const link = readLink(hit.url);
  // Telegram's other hosts ("telegram.me") count as "t.me", as in `Link.host`.
  const opened = split(link.url)?.host ?? "";
  if (allows(options, opened) || allows(options, link.host)) return null;
  link.span = [hit.start, hit.end];
  link.confidence = hit.confidence;
  link.reasons = [...written(hit.flags), ...link.reasons];
  return link;
}

/** App links with byte spans, in the order they stand in `text` (well-formed). */
function rawAppLinks(text, options) {
  const links = [];
  for (const hit of scan(text, getRules())) {
    const link = foundLink(hit, options);
    if (link) links.push(link);
  }
  if (options.mentions && atLeast("medium", options.minConfidence) && !allows(options, "t.me")) {
    const taken = links.map((link) => link.span);
    let t = 0;
    const found = [];
    for (const [start, end, name] of mentionsIn(text)) {
      while (t < taken.length && taken[t][1] <= start) t++;
      if (t < taken.length && taken[t][0] < end) continue; // Inside a link already found.
      const link = readLink(`https://t.me/${name}`);
      link.span = [start, end];
      link.confidence = "medium";
      link.reasons = [reason("mention", "An @username, which Telegram opens as a link.")];
      found.push(link);
    }
    links.push(...found);
    links.sort((a, b) => a.span[0] - b.span[0]);
  }
  return links;
}

/** The public form of an app link: the byte span made a span over `text`. */
function publicLink(link, over) {
  return {
    app: link.app,
    form: link.form,
    url: link.url,
    host: link.host,
    handleOrCode: link.handleOrCode,
    telegram: link.telegram,
    span: link.span ? over.fromBytes(link.span[0], link.span[1]) : null,
    confidence: link.confidence,
    reasons: link.reasons,
  };
}

/** The link's label: the app and the form joined by "_", such as "whatsapp_invite", or "web". */
export function appLinkLabel(link) {
  return link.app === "web" ? "web" : `${link.app}_${link.form}`;
}

/** An app link as a finding: kind "link", the label of `appLinkLabel`, the URL as the value. */
export function toFinding(link) {
  return finding("link", appLinkLabel(link), link.url, {
    span: link.span ?? null,
    confidence: link.confidence,
    reasons: link.reasons,
  });
}

/**
 * What `url` leads to: the app, what the link does there (one of FORMS), and
 * the account or code it names. A URL without a scheme is read as https://.
 * The reasons name what stands out about the URL itself: `shortener`,
 * `punycode_host`, `ip_host`, `credentials_in_url`.
 */
export function appLink(url) {
  return publicLink(readLink(String(url)), null);
}

/** Every link in `text`, read as `options` say, as app links in the order they stand in the text. */
export function appLinksWith(text, options) {
  const t = wellFormed(String(text));
  const over = spans(String(text));
  return rawAppLinks(t, resolve(options)).map((link) => publicLink(link, over));
}

/** Every link in `text` as an app link, with the default options. */
export function appLinks(text) {
  return appLinksWith(text, null);
}

/** Every link in `text` as a finding, read as `options` say. */
export function findingsWith(text, options) {
  return appLinksWith(text, options).map(toFinding);
}

/** Every link in `text` as a finding, with the default options. */
export function findings(text) {
  return findingsWith(text, null);
}

/**
 * Do the words shown for a link read as a different link than the one they
 * lead to? True when `labelText` shows one or more links and none of them
 * has the host of `url` (and, for Telegram links, the account).
 */
export function isDeceptive(labelText, url) {
  const [, host, username] = classifyParts(absolute(String(url)));
  return deceptive(String(labelText), host, username);
}

const encoder = new TextEncoder();

/** The links behind words in `text`, then the links in the rest of the text, in order. */
function markedFindings(text, read, options) {
  const original = String(text);
  const o = resolve(options);
  const t = wellFormed(original);
  const bytes = encoder.encode(t);
  const marked = read(bytes);
  const over = spans(original);
  const rules = getRules();
  // The text without the marked links, every other byte in its place.
  const rest = new Uint8Array(bytes);
  const found = [];
  for (const link of marked) {
    rest.fill(0x20, link.start, link.end);
    // The target counts when it reads as a link from its first character.
    const hits = scan(link.target, rules);
    if (!hits.length || hits[0].start !== 0) continue;
    const target = foundLink(hits[0], o);
    if (!target) continue;
    target.span = [link.start, link.end];
    target.confidence = "high";
    if (link.label !== null) {
      target.reasons.push(reason("behind_text", "The link is behind other words or an image."));
      if (isDeceptive(link.label, target.url)) {
        target.reasons.push(
          reason("label_mismatch", "The words shown read as a different link than the one they lead to."),
        );
      }
    }
    found.push(target);
  }
  const restText = new TextDecoder("utf-8").decode(rest);
  found.push(...rawAppLinks(restText, o));
  found.sort((a, b) => a.span[0] - b.span[0]);
  return found.map((link) => toFinding(publicLink(link, over)));
}

/**
 * Every link in Markdown `text`: the targets of `[words](url)` and
 * `![alt](url)`, and the links written in the rest of the text. A link
 * behind words spans the whole `[words](url)`, has high confidence and the
 * reason `behind_text`, and `label_mismatch` when the words read as a
 * different link.
 */
export function findingsMarkdown(text, options) {
  return markedFindings(text, markup.markdown, options);
}

/**
 * Every link in HTML `text`: the `href` of each `<a>`, and the links written
 * in the rest of the text. A reader for message markup, not an HTML parser.
 */
export function findingsHtml(text, options) {
  return markedFindings(text, markup.html, options);
}
