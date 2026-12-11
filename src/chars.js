// Character classes on code points, as the Rust crate reads them. Results for
// characters outside ASCII are kept, so each regular expression runs once per
// distinct character.

const cached = (re) => {
  const memo = new Map();
  return (c) => {
    let hit = memo.get(c);
    if (hit === undefined) {
      hit = re.test(String.fromCodePoint(c));
      if (memo.size < 65536) memo.set(c, hit);
    }
    return hit;
  };
};

const letterOrNumber = cached(/^[\p{L}\p{N}]$/u);
const whiteSpace = cached(/^\p{White_Space}$/u);
const alphabetic = cached(/^\p{Alphabetic}$/u);
const uppercase = cached(/^\p{Uppercase}$/u);
const lowercase = cached(/^\p{Lowercase}$/u);

/** "a" as a code point. */
export const cp = (s) => s.codePointAt(0);

export const isAsciiAlpha = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
export const isAsciiDigit = (c) => c >= 0x30 && c <= 0x39;
export const isAsciiAlnum = (c) => isAsciiAlpha(c) || isAsciiDigit(c);

/** A letter or a number in any script (general category L or N). */
export const isAlnum = (c) => (c < 0x80 ? isAsciiAlnum(c) : letterOrNumber(c));

/** A letter, a number or "_". */
export const isWord = (c) => c === 0x5f || isAlnum(c);

/** Unicode White_Space, plus the four ASCII separators U+001C to U+001F. */
export const isSpace = (c) => (c >= 0x1c && c <= 0x1f) || (c < 0x80 ? c === 0x20 || (c >= 0x09 && c <= 0x0d) : whiteSpace(c));

export const isAlphabetic = (c) => (c < 0x80 ? isAsciiAlpha(c) : alphabetic(c));
export const isUppercase = (c) => (c < 0x80 ? c >= 0x41 && c <= 0x5a : uppercase(c));
export const isLowercase = (c) => (c < 0x80 ? c >= 0x61 && c <= 0x7a : lowercase(c));

/** A character's lower case, which may be more than one character. */
export const lower = (c) => String.fromCodePoint(c).toLowerCase();

/** ASCII letters in lower case, every other character kept. */
export const asciiLower = (s) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** The UTF-8 length of a code point. */
export const utf8Len = (c) => (c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4);

/** The UTF-8 length of a well-formed string. */
export function byteLength(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i += 1;
    } else n += 3;
  }
  return n;
}

/** The number of code points in a well-formed string. */
export function cpCount(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (!(c >= 0xdc00 && c <= 0xdfff && i > 0 && (s.charCodeAt(i - 1) & 0xfc00) === 0xd800)) n += 1;
  }
  return n;
}

const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** `s` with each lone surrogate replaced by U+FFFD, as UTF-8 encoders write it. Same length. */
export const wellFormed = (s) => s.replace(LONE, "�");

/** Invisible characters set aside when reading a link. */
export const isInvisible = (c) =>
  c === 0xad || c === 0x34f || c === 0x180e || (c >= 0x200b && c <= 0x200f) || (c >= 0x2060 && c <= 0x2064) || c === 0xfeff;

/** Code points host parsing drops (UTS #46 "ignored"): soft hyphen, zero width space, variation selectors, ... */
export const isIgnored = (c) =>
  c === 0xad ||
  c === 0x34f ||
  c === 0x115f ||
  c === 0x1160 ||
  c === 0x17b4 ||
  c === 0x17b5 ||
  (c >= 0x180b && c <= 0x180f) ||
  c === 0x200b ||
  (c >= 0x2060 && c <= 0x2064) ||
  (c >= 0x206a && c <= 0x206f) ||
  c === 0x3164 ||
  (c >= 0xfe00 && c <= 0xfe0f) ||
  c === 0xfeff ||
  c === 0xffa0 ||
  (c >= 0x1bca0 && c <= 0x1bca3) ||
  (c >= 0x1d173 && c <= 0x1d17a) ||
  (c >= 0xe0100 && c <= 0xe01ef);

/**
 * A text as code points, with where each starts in UTF-8 bytes and in UTF-16
 * units (one more entry each for the end). Lone surrogates read as U+FFFD.
 */
export function codePoints(text) {
  const t = wellFormed(text);
  const cps = [];
  const bytes = [];
  const units = [];
  let b = 0;
  for (let i = 0; i < t.length; ) {
    const c = t.codePointAt(i);
    cps.push(c);
    bytes.push(b);
    units.push(i);
    b += utf8Len(c);
    i += c > 0xffff ? 2 : 1;
  }
  bytes.push(b);
  units.push(t.length);
  return { text: t, cps, bytes, units };
}
