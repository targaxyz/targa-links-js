// Finding links in plain text, with their positions, for any platform.
//
// One pass over the text. Invisible characters are set aside and
// compatibility characters (fullwidth letters, ideographic full stops) are
// folded first, each visible character keeping its place in the original
// text. At every place a link may start, a scheme or a host is read ahead; a
// failed read skips what it consumed or looked at a bounded distance, so the
// work grows in step with the length of the text. A port of the Rust crate's
// find.rs: the same rules, in the same order.

import {
  codePoints,
  cp,
  cpCount,
  isAlnum,
  isAlphabetic,
  isAsciiAlnum,
  isAsciiAlpha,
  isAsciiDigit,
  isIgnored,
  isInvisible,
  isLowercase,
  isSpace,
  isUppercase,
  isWord,
  lower,
  utf8Len,
} from "./chars.js";
import { knownHost } from "./rules.js";
import { isAscii, tlds, trimUrl } from "./parse.js";

// How a link was written. One bit each.
export const SCHEME = 1;
export const DEFANGED = 1 << 1;
export const SPACED = 1 << 2;
export const DOT_WORD = 1 << 3;
export const DOT_LOOKALIKE = 1 << 4;
export const FULLWIDTH = 1 << 5;
export const INVISIBLE = 1 << 6;
export const UNCOMMON_TLD = 1 << 7;
export const PRODUCT_NAME = 1 << 8;
export const MISSING_SPACE = 1 << 9;
export const CODE_NAME = 1 << 10;
/** Any way of writing a link so that it is not one to the app showing it. */
export const DISGUISES = DEFANGED | SPACED | DOT_WORD | DOT_LOOKALIKE | FULLWIDTH | INVISIBLE;

const RANK = { low: 0, medium: 1, high: 2 };

const DOT = cp(".");
const SLASH = cp("/");
const COLON = cp(":");
const AT = cp("@");
const HYPHEN = cp("-");
const UNDERSCORE = cp("_");
const PLUS = cp("+");
const TILDE = cp("~");

/** Characters that stand for a dot in a broken-up link to a known host. */
const LOOKALIKE_DOTS = [cp(","), 0xb7, 0x2027, 0x2022, 0x2219];

/** "dot" in the languages it is spelled out in. Inside brackets any of these counts; as a bare word only the first two do. */
const DOT_WORDS = ["dot", "точка", "punto", "ponto", "punkt", "点"].map((w) => [...w].map(cp));
const BARE_DOT_WORDS = 2;

const CLOSING = new Map([
  [cp("["), cp("]")],
  [cp("("), cp(")")],
  [cp("{"), cp("}")],
  [cp("<"), cp(">")],
]);

/** Most whitespace allowed on each side of a separator in a broken-up link. */
const GAP = 3;
/** Most separators with whitespace around them in one host. */
const LOOSE = 5;

const FOLDED = 1;
const AFTER_INVISIBLE = 2;

// Separator kinds.
const SEP_DOT = 0; // "."
const SEP_DEFANG = 1; // "[.]", "(.)", "{.}", "[dot]", ...
const SEP_SPACED = 2; // "." with whitespace beside it
const SEP_WORD = 3; // " dot "
const SEP_LOOKALIKE = 4; // "," or "·"

/** Weak separators also occur between honest words, so a host built on one needs more to count as a link. */
const weak = (sep) => sep.kind === SEP_SPACED || sep.kind === SEP_WORD || sep.kind === SEP_LOOKALIKE;

const PLAIN_MARKS = new Set([..."./:-_@?=&#%+[](){}"].map(cp));
const foldMemo = new Map();

/**
 * The plain form of a compatibility character that can stand in a host: "ｅ"
 * is "e", "。" is ".". Only single characters that fold to one ASCII letter,
 * digit or URL mark; -1 for any other.
 */
function fold(c) {
  if (c === 0x3002 || c === 0xff0e || c === 0xff61) return DOT;
  let hit = foldMemo.get(c);
  if (hit === undefined) {
    const folded = [...String.fromCodePoint(c).normalize("NFKC")].map(cp);
    const first = folded.length ? folded[0] : -1;
    const plain = first >= 0 && (isAsciiAlnum(first) || PLAIN_MARKS.has(first));
    hit = folded.length === 1 && first !== c && plain ? first : -1;
    if (foldMemo.size < 65536) foldMemo.set(c, hit);
  }
  return hit;
}

/** Scripts written without spaces between words (Chinese, Japanese, Korean, Thai). */
const isWide = (c) =>
  (c >= 0x0e00 && c <= 0x0e7f) ||
  (c >= 0x2e80 && c <= 0x9fff) ||
  (c >= 0xac00 && c <= 0xd7af) ||
  (c >= 0xf900 && c <= 0xfaff) ||
  (c >= 0x20000 && c <= 0x3ffff);

/** May a link go on with `c`? Not through whitespace, "<", ">" or a quote. */
const inUrl = (c) => !(isSpace(c) || c === 0x3c || c === 0x3e || c === 0x22);

/** Where the run of link characters starting at `from` ends (code point indices). */
function urlRun(cps, from) {
  let i = from;
  while (i < cps.length && inUrl(cps[i])) i++;
  return i;
}

/**
 * Where the run of link characters starting at `from` ends: at whitespace,
 * and also where Chinese, Japanese, Korean or Thai writing or its
 * punctuation begins ("加群t.me/abc进群").
 */
function linkRun(cps, from) {
  const end = urlRun(cps, from);
  for (let i = from; i < end; i++) {
    const c = cps[i];
    if (isWide(c) || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff00 && c <= 0xffef)) return i;
  }
  return end;
}

/**
 * `url` without what follows a link in a sentence or in Markdown: closing
 * punctuation, the "](" between a Markdown link's words and its target, and
 * the "`" or "*" that close code or bold text.
 */
function tidy(url) {
  const md = url.indexOf("](");
  if (md >= 0) url = url.slice(0, md);
  for (;;) {
    let shorter = trimUrl(url);
    let end = shorter.length;
    while (end > 0 && (shorter[end - 1] === "`" || shorter[end - 1] === "*")) end--;
    shorter = shorter.slice(0, end);
    if (shorter.length === url.length) return url;
    url = shorter;
  }
}

/** `s` without invisible or ignored characters at its end. */
function trimHiddenEnd(s) {
  let end = s.length;
  while (end > 0) {
    const low = s.charCodeAt(end - 1);
    const pair = low >= 0xdc00 && low <= 0xdfff && end >= 2 && (s.charCodeAt(end - 2) & 0xfc00) === 0xd800;
    const c = pair ? s.codePointAt(end - 2) : low;
    if (!(isInvisible(c) || isIgnored(c))) break;
    end -= pair ? 2 : 1;
  }
  return s.slice(0, end);
}

/** Where the first of "/", "?" or "#" stands in `s`, or -1. */
function firstMark(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "/" || c === "?" || c === "#") return i;
  }
  return -1;
}

const lowerIs = (c, w) => c === w || lower(c) === String.fromCodePoint(w);

class Scanner {
  constructor(text, rules) {
    const raw = codePoints(text);
    this.raw = raw;
    this.rules = rules;
    // The visible characters: folded code point, place in `raw.cps`, flags.
    const s = [];
    const pos = [];
    const flags = [];
    let hidden = false;
    for (let i = 0; i < raw.cps.length; i++) {
      let c = raw.cps[i];
      if (isInvisible(c) || isIgnored(c)) {
        hidden = true;
        continue;
      }
      let f = 0;
      if (c >= 0x80) {
        const plain = fold(c);
        if (plain >= 0) {
          c = plain;
          f = FOLDED;
        }
      }
      if (hidden) {
        f |= AFTER_INVISIBLE;
        hidden = false;
      }
      s.push(c);
      pos.push(i);
      flags.push(f);
    }
    this.s = s;
    this.pos = pos;
    this.flags = flags;
  }

  /** The character at `at`, or -1. */
  c(at) {
    return at >= 0 && at < this.s.length ? this.s[at] : -1;
  }

  /** The place in the stream of the first character at or after `rawAt` in the text. */
  indexAt(rawAt) {
    let lo = 0;
    let hi = this.pos.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.pos[mid] < rawAt) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Where the text ends for the character before `at`. */
  endAt(at) {
    return at >= 1 && at - 1 < this.s.length ? this.pos[at - 1] + 1 : 0;
  }

  /** The text from `from` to `to`, code point places in the text. */
  slice(from, to) {
    return this.raw.text.slice(this.raw.units[from], this.raw.units[to]);
  }

  chars(from, to) {
    let out = "";
    for (let i = from; i < to; i++) out += String.fromCodePoint(this.s[i]);
    return out;
  }

  /** May a link start at `at`? Not inside a word, an email address, a path or another link. */
  glued(at) {
    if (at === 0) return false;
    const prev = this.s[at - 1];
    const here = this.s[at];
    const inWord = () => at >= 2 && isAlnum(this.s[at - 2]);
    switch (prev) {
      case DOT:
        // A dot that was typed as one; "。" ends a sentence.
        return (this.flags[at - 1] & FOLDED) === 0;
      case AT:
      case SLASH:
      case HYPHEN:
      case 0x5c: // \
      case 0x24: // $
        return true;
      case UNDERSCORE:
      case 0x27: // '
      case 0x2019:
        // "id_rsa.pub", "I'm.me": inside a word. "_example.com_" is not.
        return inWord();
      default:
        return isAlnum(prev) && isWide(prev) === isWide(here);
    }
  }

  skipSpace(at, most) {
    const limit = at + most;
    while (at < limit && at < this.s.length && isSpace(this.s[at])) at++;
    return at;
  }

  /** One of the first `words` spellings of "dot" at `at`, in either case. Returns where it ends, or -1. */
  dotWord(at, words) {
    for (let k = 0; k < words; k++) {
      const word = DOT_WORDS[k];
      let end = at;
      let ok = true;
      for (const w of word) {
        const c = this.c(end);
        if (c < 0 || !lowerIs(c, w)) {
          ok = false;
          break;
        }
        end++;
      }
      if (ok) return end;
    }
    return -1;
  }

  /** A domain label at `at`: a letter or digit, then up to 62 letters, digits or hyphens, in one kind of script. Returns where it ends, or -1. */
  label(at) {
    const first = this.c(at);
    if (first < 0 || !isAlnum(first)) return -1;
    const wide = isWide(first);
    let end = at + 1;
    while (end - at < 63) {
      const c = this.c(end);
      if (c >= 0 && ((isAlnum(c) && isWide(c) === wide) || c === HYPHEN)) end++;
      else break;
    }
    return end;
  }

  /** "[.]" or "[dot]" (also with round or curly brackets, and a space or two inside) at `at`. Returns where it ends, or -1. */
  bracketDot(at) {
    const close = CLOSING.get(this.c(at));
    if (close === undefined) return -1;
    const inner = this.skipSpace(at + 1, 2);
    let after;
    if (this.c(inner) === DOT) after = inner + 1;
    else {
      after = this.dotWord(inner, DOT_WORDS.length);
      if (after < 0) return -1;
    }
    const end = this.skipSpace(after, 2);
    return this.c(end) === close ? end + 1 : -1;
  }

  /** A separator written tight against the label before it: [next, sep] or null. */
  tightSep(at) {
    if (at >= this.s.length) return null;
    if (this.s[at] === DOT) {
      return [at + 1, { kind: SEP_DOT, spaced: false, folded: (this.flags[at] & FOLDED) !== 0 }];
    }
    const end = this.bracketDot(at);
    return end < 0 ? null : [end, { kind: SEP_DEFANG, spaced: false, folded: false }];
  }

  /** A separator with whitespace beside it, or a dot look-alike: [next, sep] or null. */
  looseSep(at) {
    const start = this.skipSpace(at, GAP);
    const before = start > at;
    if (start >= this.s.length) return null;
    const c = this.s[start];
    const folded = (this.flags[start] & FOLDED) !== 0;
    const sep = (kind, spaced) => ({ kind, spaced, folded });
    if (c === DOT) {
      const next = this.skipSpace(start + 1, GAP);
      return before || next > start + 1 ? [next, sep(SEP_SPACED, true)] : null;
    }
    if (CLOSING.has(c)) {
      const end = this.bracketDot(start);
      if (end < 0) return null;
      return [this.skipSpace(end, GAP), sep(SEP_DEFANG, true)];
    }
    if (LOOKALIKE_DOTS.includes(c)) {
      const next = this.skipSpace(start + 1, GAP);
      return [next, sep(SEP_LOOKALIKE, before || next > start + 1)];
    }
    if (before) {
      const end = this.dotWord(start, BARE_DOT_WORDS);
      if (end < 0) return null;
      const next = this.skipSpace(end, GAP);
      return next > end ? [next, sep(SEP_WORD, true)] : null;
    }
    return null;
  }

  /** The host that starts at `at`: labels with separators between them, as far as they go. */
  readHost(at) {
    const firstEnd = this.label(at);
    if (firstEnd < 0) return null;
    const labels = [[at, firstEnd]];
    const seps = [];
    let loose = 0;
    const next = (found) => {
      if (!found) return null;
      const end = this.label(found[0]);
      return end < 0 ? null : [found[0], end, found[1]];
    };
    for (;;) {
      const end = labels[labels.length - 1][1];
      let found = next(this.tightSep(end));
      if (!found && loose < LOOSE) found = next(this.looseSep(end));
      if (!found) break;
      const [start, labelEnd, sep] = found;
      if (sep.spaced || weak(sep)) loose++;
      labels.push([start, labelEnd]);
      seps.push(sep);
    }
    let name = "";
    const ends = [];
    for (let i = 0; i < labels.length; i++) {
      if (i > 0) name += ".";
      for (let j = labels[i][0]; j < labels[i][1]; j++) name += lower(this.s[j]);
      ends.push(name.length);
    }
    return { labels, seps, name, ends };
  }

  /** Do the first `k + 1` labels end in a top-level domain, or form an IP address? */
  endsWell(host, k) {
    return this.isIp(host, k) || tlds().has(hostLabel(host, k));
  }

  isIp(host, k) {
    if (k !== 3) return false;
    for (let i = 0; i < 3; i++) if (host.seps[i].kind !== SEP_DOT) return false;
    for (let i = 0; i < 4; i++) {
      const text = hostLabel(host, i);
      if (!(text.length <= 3 && /^[0-9]+$/.test(text) && Number(text) < 256)) return false;
    }
    return true;
  }

  /** A path broken up with whitespace after a known host: " / name", up to four times. Returns [path, end] or null. */
  loosePath(at) {
    const slash = this.skipSpace(at, GAP);
    if (this.c(slash) !== SLASH) return null;
    const first = this.skipSpace(slash + 1, GAP);
    if (slash === at && first === slash + 1) return null; // Written tight: an ordinary path.
    const name = (from) => {
      const lead = this.c(from) === PLUS || this.c(from) === TILDE ? 1 : 0;
      let len = 0;
      for (let i = from + lead; i < this.s.length && len < 64; i++) {
        const c = this.s[i];
        if (!(isAsciiAlnum(c) || c === UNDERSCORE || c === HYPHEN)) break;
        len++;
      }
      const end = from + lead + len;
      // "t.me/ t.me": what follows is a host of its own, not a path.
      const host = this.c(end) === DOT && this.c(end + 1) >= 0 && isAlnum(this.c(end + 1));
      return len > 0 && !host && this.c(end) !== AT ? end : -1;
    };
    let end = name(first);
    if (end < 0) return null;
    let path = this.chars(first, end);
    for (let i = 0; i < 3; i++) {
      const slash2 = this.skipSpace(end, GAP);
      const next = this.skipSpace(slash2 + 1, GAP);
      const nextEnd = this.c(slash2) === SLASH ? name(next) : -1;
      if (nextEnd < 0) break;
      path += `/${this.chars(next, nextEnd)}`;
      end = nextEnd;
    }
    return [path, end];
  }

  /** What follows a host written tight against it: a port, then a path, query or fragment up to whitespace. Returns [tail, end in the text]. */
  tail(at) {
    const hostEnd = this.endAt(at);
    let next = at;
    if (this.c(next) === COLON) {
      let digits = 0;
      for (let i = next + 1; i < this.s.length && digits < 5 && isAsciiDigit(this.s[i]); i++) digits++;
      if (digits > 0) next += 1 + digits;
    }
    const mark = this.c(next);
    if (mark === SLASH || mark === cp("?") || mark === cp("#")) {
      // A path typed in fullwidth runs on through fullwidth characters.
      const run = this.flags[next] & FOLDED ? urlRun : linkRun;
      next = this.indexAt(run(this.raw.cps, this.pos[next]));
    }
    if (next === at) return ["", hostEnd];
    const from = this.pos[at];
    const raw = tidy(this.slice(from, this.endAt(next)));
    const rawEnd = from + cpCount(raw);
    // A port or slash typed in fullwidth: use the folded characters.
    const end = this.indexAt(rawEnd);
    for (let i = at; i < end; i++) {
      if (this.flags[i] & FOLDED && "/:?#".includes(String.fromCodePoint(this.s[i]))) {
        return [this.chars(at, end), rawEnd];
      }
    }
    return [raw, rawEnd];
  }

  /** Is the host made of the first `k + 1` labels a link? `scheme` is the scheme written before it, or null. */
  judge(host, k, scheme) {
    const rules = this.rules;
    const labels = host.labels.slice(0, k + 1);
    const seps = host.seps.slice(0, k);
    const first = labels[0];
    const last = labels[k];
    const ip = this.isIp(host, k);
    const tld = hostLabel(host, k);
    if (!ip && !tlds().has(tld)) return null;
    // The top-level domain must end the word it is in.
    const next = this.c(last[1]);
    if (next >= 0) {
      const sameScript = isWide(next) === isWide(this.s[last[0]]);
      // "_example.com_": an underscore that closes italics ends it too.
      const after = this.c(last[1] + 1);
      const closes = next === UNDERSCORE && !(after >= 0 && isWord(after));
      if (next === AT || (isWord(next) && sameScript && !closes)) return null;
    }
    // Once a separator is weak, a plain dot after it starts something else: "e.g. example.com", "join, t.me/x".
    const weakAt = seps.findIndex(weak);
    if (weakAt >= 0 && seps.slice(weakAt).some((sep) => !weak(sep))) return null;
    // "。" between words in Chinese or Japanese ends a sentence.
    if (!isAscii(tld) && seps.some((sep) => sep.folded)) return null;
    const name = host.name.slice(0, host.ends[k]);
    const before = labels[Math.max(k - 1, 0)];
    let letters = false;
    for (let i = first[0]; i < before[1]; i++) {
      if (isAlphabetic(this.s[i])) {
        letters = true;
        break;
      }
    }
    if (!ip && (k === 0 || !letters)) return null;

    let flags = 0;
    for (const sep of seps) {
      if (sep.kind === SEP_DEFANG) flags |= DEFANGED;
      else if (sep.kind === SEP_SPACED) flags |= SPACED;
      else if (sep.kind === SEP_WORD) flags |= DOT_WORD;
      else if (sep.kind === SEP_LOOKALIKE) flags |= DOT_LOOKALIKE;
      if (sep.spaced && sep.kind !== SEP_WORD) flags |= SPACED;
    }
    for (let i = first[0]; i < last[1]; i++) {
      if (this.flags[i] & FOLDED) flags |= FULLWIDTH;
      if (i > first[0] && this.flags[i] & AFTER_INVISIBLE) flags |= INVISIBLE;
    }

    const known = knownHost(rules, name);
    const loose = known || scheme ? this.loosePath(last[1]) : null;
    let tail;
    let end;
    if (loose) {
      flags |= SPACED;
      tail = `/${loose[0]}`;
      end = this.endAt(loose[1]);
    } else {
      [tail, end] = this.tail(last[1]);
    }
    const afterMark = (mark) => {
      const i = tail.indexOf(mark);
      return i >= 0 && i + 1 < tail.length;
    };
    const path = afterMark("/");
    const www = k >= 2 && hostLabel(host, 0) === "www";
    const weakCount = seps.filter(weak).length;
    // "example.com.au": a country's domain under "com", "co", "net", ...
    const secondLevel =
      k >= 2 && cpCount(tld) === 2 && ["com", "co", "net", "org", "gov", "edu", "ac"].includes(hostLabel(host, k - 1));
    const common = rules.commonTlds.has(tld) || secondLevel;
    // Names with a digit or a hyphen ("bonus777", "cheap-pills") are rarely the last word of a sentence.
    let madeUp = false;
    if (!rules.wordTlds.has(tld)) {
      let alpha = false;
      let digit = false;
      for (let i = before[0]; i < before[1]; i++) {
        const c = this.s[i];
        if (isAlphabetic(c)) alpha = true;
        if (isAsciiDigit(c) || c === HYPHEN) digit = true;
      }
      madeUp = alpha && digit;
    }
    // "end.Start": a capital after a full stop starts a sentence.
    const rawTld = this.s.slice(last[0], last[1]);
    const capital = isUppercase(rawTld[0]) && rawTld.slice(1).some(isLowercase);
    // "i18n.CODES": a constant in code. A domain is typed in one case.
    let constant = false;
    if (rawTld.length > 1 && rawTld.every(isUppercase)) {
      for (let i = first[0]; i < before[1]; i++) {
        if (isLowercase(this.s[i])) {
          constant = true;
          break;
        }
      }
    }
    // "miniapp.cn.{id}": a dot runs on into something that is no label.
    const following = this.c(last[1] + 1);
    const runsOn =
      this.c(last[1]) === DOT && following >= 0 && !(isSpace(following) || ")]}>\"'»”’".includes(String.fromCodePoint(following)));

    let confidence;
    if (scheme) {
      confidence = "high";
    } else if (ip) {
      // A bare "10.0.0.1" may be a version; "10.0.0.0/8" is a network.
      const port = tail.startsWith(":");
      const slash = tail.indexOf("/");
      const named = slash >= 0 && [...tail.slice(slash + 1)].some((ch) => isAlphabetic(cp(ch)));
      if (weakCount > 0 || !(port || named)) return null;
      confidence = "medium";
    } else if (flags & DOT_LOOKALIKE) {
      // "t,me/x": only a host on the list, written with nothing else.
      const only = seps.every((sep) => sep.kind === SEP_LOOKALIKE);
      if (!(only && path && rules.known.has(name))) return null;
      confidence = "high";
    } else if (weakCount > 0) {
      // "the dot com bubble", "e x a m p l e dot com": not a name.
      const stopped = seps.some((sep, i) => {
        const word = hostLabel(host, i);
        return sep.kind === SEP_WORD && (rules.dotWordStoplist.has(word) || cpCount(word) === 1);
      });
      if (known && path) confidence = "high";
      else if (www || (path && common) || (weakCount >= 2 && common && !stopped)) confidence = "medium";
      else if (path) confidence = "low";
      else if (capital || stopped || weakCount > 1) return null;
      else if (flags & DOT_WORD && (tld === "com" || (madeUp && common))) confidence = "medium";
      else if (["com", "net", "org"].includes(tld) || (flags & DOT_WORD && common)) confidence = "low";
      else return null;
    } else if (flags & DEFANGED && seps.some((sep) => sep.spaced) && !(common || path || known || www)) {
      // "a dot (.) as decimal separator": brackets set apart by spaces need a top-level domain that is not also a word.
      return null;
    } else if (flags & DEFANGED || (known && (path || !rules.codeTlds.has(tld)))) {
      // Written with brackets, or a host of an app or a shortener. ("s.id" alone is more often a column in code than a link.)
      confidence = "high";
    } else if (www) {
      confidence = "medium";
    } else if (path) {
      // "main.py/utils.py" names two files; "docs.rs/serde" is a link.
      if (rules.codeTlds.has(tld)) {
        flags |= UNCOMMON_TLD;
        confidence = "low";
      } else {
        confidence = "medium";
      }
    } else {
      // "e.g.it", "9 a.m.to 5": an abbreviation run into the next word.
      const initials = k >= 2 && labels.slice(0, k).every((label) => label[1] - label[0] === 1);
      if (capital || constant || runsOn || initials || rules.codeTlds.has(tld)) return null;
      const receiver = hostLabel(host, 0);
      if (rules.productNames.has(name)) {
        flags |= PRODUCT_NAME;
        confidence = "low";
      } else if (
        rules.codeNames.has(receiver) ||
        (k === 1 && receiver.length === 1 && receiver.charCodeAt(0) < 0x80 && !/\p{N}/u.test(receiver))
      ) {
        // "self.de", "s.co": what code calls the thing before a dot.
        flags |= CODE_NAME;
        confidence = "low";
      } else if (k === 1 && rules.sentenceWords.has(receiver)) {
        // "ok.de rest komt later": two sentences, a space left out.
        flags |= MISSING_SPACE;
        confidence = "low";
      } else if (common || madeUp || afterMark("?")) {
        confidence = "medium";
      } else {
        flags |= UNCOMMON_TLD;
        confidence = "low";
      }
    }

    return {
      url: `${scheme ? scheme.name : "https"}://${name}${tail}`,
      // With a scheme, the caller knows where the link starts.
      start: scheme ? 0 : this.pos[first[0]],
      end,
      confidence,
      flags: flags | (scheme ? scheme.flags | SCHEME : 0),
    };
  }

  /** The hosts in `host` that end at a weak separator or at its end, longest first, each judged until one is a link. */
  judgeLoose(host, scheme) {
    const first = firstGroup(host);
    const last = host.labels.length - 1;
    for (let k = last; k >= first + 1; k--) {
      if (k === last || weak(host.seps[k])) {
        const hit = this.judge(host, k, scheme);
        if (hit) return hit;
      }
    }
    return null;
  }

  /**
   * A scheme at `at`: a known name, then "://" written plainly, with brackets
   * ("[:]//", "[://]") or with whitespace (" : // "); or an app's `name:`
   * before a letter.
   */
  schemeAt(at) {
    let len = 0;
    let folded = false;
    let word = "";
    for (let i = at; i < this.s.length && len < 24; i++) {
      const c = this.s[i];
      if (!(isAsciiAlnum(c) || c === HYPHEN || c === PLUS)) break;
      if (this.flags[i] & FOLDED) folded = true;
      word += String.fromCodePoint(c).toLowerCase();
      len++;
    }
    let flags = folded ? FULLWIDTH : 0;
    const rules = this.rules;
    let name;
    let web;
    if (word === "http" || word === "https") {
      name = word;
      web = true;
    } else if (word === "hxxp" || word === "hxxps") {
      flags |= DEFANGED;
      name = len === 4 ? "http" : "https";
      web = true;
    } else if (word === "tg" || word === "ton" || rules.schemes.has(word) || rules.opaque.has(word)) {
      name = word;
      web = false;
    } else {
      return null;
    }
    const end = at + len;
    const is = (from, marks) => [...marks].every((m, i) => this.c(from + i) === cp(m));
    const scheme = (after, opaque, f) => ({ name, web, opaque, after, flags: f });
    const slashed = web || name === "tg" || name === "ton" || rules.schemes.has(name);
    if (slashed) {
      if (is(end, "://")) return scheme(end + 3, false, flags);
      for (const marks of ["[:]//", "[://]", "(:)//", "[:]\\\\"]) {
        if (is(end, marks)) return scheme(end + [...marks].length, false, flags | DEFANGED);
      }
      const colon = this.skipSpace(end, GAP);
      if (this.c(colon) === COLON) {
        const first = this.skipSpace(colon + 1, GAP);
        const second = this.skipSpace(first + 1, 2);
        const after = this.skipSpace(second + 1, GAP);
        const spaces = after - end - 3;
        if (this.c(first) === SLASH && this.c(second) === SLASH && spaces > 0) {
          return scheme(after, false, flags | SPACED);
        }
      }
    }
    const opaque = name === "tg" || rules.opaque.has(name);
    const letter = this.c(end + 1) >= 0 && isAsciiAlpha(this.c(end + 1));
    if (opaque && this.c(end) === COLON && letter) return scheme(end + 1, true, flags);
    return null;
  }

  /** The link whose scheme was read at `at`. */
  afterScheme(at, scheme) {
    const start = this.pos[at];
    if (scheme.after >= this.s.length) return null;
    const from = this.pos[scheme.after];
    const hit = (url, end, f) => ({ url, start, end, confidence: "high", flags: f | scheme.flags | SCHEME });
    if (scheme.web) {
      // "https://example . com": the host is broken up after the scheme.
      const host = this.readHost(scheme.after);
      if (host) {
        const first = firstGroup(host);
        if (!(first >= 1 && this.endsWell(host, first))) {
          const found = this.judgeLoose(host, scheme);
          if (found) return { ...found, start };
        }
      }
    }
    // The host may be in any script; what follows it ends where Chinese, Japanese, Korean or Thai writing begins.
    const cps = this.raw.cps;
    const whole = urlRun(cps, from);
    let hostEnd = from;
    if (scheme.web) {
      hostEnd = whole;
      for (let i = from; i < whole; i++) {
        if (cps[i] === SLASH || cps[i] === cp("?") || cps[i] === cp("#")) {
          hostEnd = i;
          break;
        }
      }
    }
    const folded = this.flags[scheme.after] & FOLDED;
    const run = folded ? whole : Math.min(linkRun(cps, hostEnd), whole);
    const rest = trimHiddenEnd(tidy(this.slice(from, run)));
    if (rest === "") return null;
    const end = from + cpCount(rest);
    if (!scheme.web) {
      const slashes = scheme.opaque ? "" : "//";
      return hit(`${scheme.name}:${slashes}${rest}`, end, 0);
    }
    const cut = firstMark(rest);
    const [authority, f] = authorityOf(cut < 0 ? rest : rest.slice(0, cut));
    return hit(`${scheme.name}://${authority}${cut < 0 ? "" : rest.slice(cut)}`, end, f);
  }

  /** A link without a scheme at `at`: { hit } or { skip } or null. */
  bare(at) {
    const host = this.readHost(at);
    if (!host || host.labels.length < 2) return null;
    const first = firstGroup(host);
    // "join.skype .com/x": the run before the space ends in a real top-level domain too, but the longer host is the sure one.
    const loose = this.judgeLoose(host, null);
    let found;
    if (loose && loose.confidence === "high") found = loose;
    else if (first >= 1 && this.endsWell(host, first)) found = this.judge(host, first, null);
    else found = loose;
    return found ? { hit: found } : { skip: host.labels[first][1] };
  }

  linkAt(at) {
    const scheme = this.schemeAt(at);
    if (scheme) {
      const hit = this.afterScheme(at, scheme);
      if (hit) return { hit };
    }
    return this.bare(at);
  }
}

function hostLabel(host, k) {
  const start = k === 0 ? 0 : host.ends[k - 1] + 1;
  return host.name.slice(start, host.ends[k]);
}

/** The last label of the run that starts the host and holds no weak separator: "a.b" in "a.b . c". */
function firstGroup(host) {
  const i = host.seps.findIndex(weak);
  return i < 0 ? host.seps.length : i;
}

const AUTHORITY_DOTS = [".", "。", "．", "dot", "точка", "punto", "ponto", "punkt", "点"].map((w) => [...w]);

/** The authority of a link as it would be opened: bracketed dots made plain, compatibility characters folded, invisible ones dropped. */
function authorityOf(raw) {
  const chars = [...raw];
  let out = "";
  let flags = 0;
  let i = 0;
  while (i < chars.length) {
    const c = cp(chars[i]);
    const close = CLOSING.get(c);
    if (close !== undefined) {
      let len = -1;
      for (const word of AUTHORITY_DOTS) {
        const n = word.length;
        if (i + 1 + n > chars.length) continue;
        let same = true;
        for (let j = 0; j < n; j++) {
          if (chars[i + 1 + j].toLowerCase() !== word[j]) {
            same = false;
            break;
          }
        }
        if (same && i + 1 + n < chars.length && cp(chars[i + 1 + n]) === close) {
          len = n;
          break;
        }
      }
      if (len >= 0) {
        out += ".";
        flags |= DEFANGED;
        i += len + 2;
        continue;
      }
    }
    i++;
    if (isInvisible(c) || isIgnored(c)) {
      flags |= INVISIBLE;
    } else if (c >= 0x80 && fold(c) >= 0) {
      out += String.fromCodePoint(fold(c));
      flags |= FULLWIDTH;
    } else {
      out += chars[i - 1];
    }
  }
  if (!out.includes("@")) out = out.toLowerCase();
  return [out, flags];
}

/**
 * Every link written in `text`, in order: `{ url, start, end, confidence,
 * flags }` with `start` and `end` in UTF-8 bytes.
 */
export function scan(text, rules) {
  const scanner = new Scanner(text, rules);
  const bytes = scanner.raw.bytes;
  const out = [];
  let at = 0;
  const n = scanner.s.length;
  while (at < n) {
    if (scanner.glued(at)) {
      at += 1;
      continue;
    }
    const step = scanner.linkAt(at);
    if (step && step.hit) {
      const hit = step.hit;
      const next = scanner.indexAt(hit.end);
      out.push({ ...hit, start: bytes[hit.start], end: bytes[hit.end] });
      at = Math.max(next, at + 1);
    } else if (step && step.skip !== undefined) {
      at = Math.max(step.skip, at + 1);
    } else {
      at += 1;
    }
  }
  return out;
}

/** Usernames written as @mentions in `text`: [startByte, endByte, name], the span covering the "@". */
export function mentions(text) {
  const { cps, bytes } = codePoints(text);
  const out = [];
  let prev = -1;
  let at = 0;
  while (at < cps.length) {
    const c = cps[at];
    const start = at + 1;
    const free = !(prev >= 0 && (isWord(prev) || prev === AT || prev === SLASH || prev === DOT));
    if (c === AT && free && start < cps.length && isAsciiAlpha(cps[start])) {
      // 4 to 32 characters, and the name must end there.
      let len = 0;
      while (len < 33 && start + len < cps.length && (isAsciiAlnum(cps[start + len]) || cps[start + len] === UNDERSCORE)) len++;
      const end = start + len;
      const ends = !(end < cps.length && isWord(cps[end]));
      if (len >= 4 && len <= 32 && ends) {
        out.push([bytes[at], bytes[end], String.fromCodePoint(...cps.slice(start, end))]);
        prev = cps[end - 1];
        at = end;
        continue;
      }
    }
    prev = c;
    at += 1;
  }
  return out;
}

export const atLeast = (confidence, lowest) => RANK[confidence] >= RANK[lowest];
export { utf8Len };
