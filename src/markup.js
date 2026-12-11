// Links in Markdown and HTML, where the words shown and the link they lead
// to are written side by side: `[words](url)` and `<a href="url">words</a>`.
//
// Both readers work on the UTF-8 bytes of the text, as the Rust crate does,
// and look ahead a bounded distance from each place a link may start, so the
// work grows in step with the length of the text. Each returns
// `{ start, end, label, target }`, with `start` and `end` in bytes.

/** Longest link target, title and HTML tag read, in bytes. */
const TARGET = 2048;
const TITLE = 512;
/** Longest run of words between `<a>` and `</a>` read, in bytes. */
const WORDS = 4096;

const utf8 = new TextDecoder("utf-8");
const decode = (bytes, from, to) => utf8.decode(bytes.subarray(from, to));

const BANG = 0x21;
const QUOTE = 0x22;
const APOS = 0x27;
const OPEN_ROUND = 0x28;
const CLOSE_ROUND = 0x29;
const LT = 0x3c;
const GT = 0x3e;
const OPEN_SQUARE = 0x5b;
const BACKSLASH = 0x5c;
const CLOSE_SQUARE = 0x5d;

/** Rust's `u8::is_ascii_whitespace`: space, tab, line feed, form feed, carriage return. */
const isBlank = (b) => b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0c || b === 0x0d;

function skipBlank(bytes, at) {
  const limit = at + 16;
  while (at < limit && (bytes[at] === 0x20 || bytes[at] === 0x09)) at++;
  return at;
}

/** The target of a Markdown link whose "(" is just before `at`: [from, to, after the ")"] or null. */
function markdownTarget(bytes, at) {
  const start = skipBlank(bytes, at);
  const limit = Math.min(start + TARGET, bytes.length);
  let from;
  let to;
  let next;
  if (bytes[start] === LT) {
    let close = -1;
    for (let i = start + 1; i < limit; i++) {
      if (bytes[i] === GT || bytes[i] === 0x0a) {
        close = i;
        break;
      }
    }
    if (close < 0) return null;
    [from, to, next] = [start + 1, close, close + 1];
  } else {
    // Up to whitespace or the ")" that closes the link; "(" and ")" inside the target pair up.
    let depth = 0;
    let end = start;
    while (end < limit) {
      const b = bytes[end];
      if (b === OPEN_ROUND) depth++;
      else if (b === CLOSE_ROUND) {
        if (depth === 0) break;
        depth--;
      } else if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) break;
      end++;
    }
    [from, to, next] = [start, end, end];
  }
  next = skipBlank(bytes, next);
  const quote = bytes[next];
  if (quote === QUOTE || quote === APOS) {
    const titleLimit = Math.min(next + 1 + TITLE, bytes.length);
    let close = -1;
    for (let i = next + 1; i < titleLimit; i++) {
      if (bytes[i] === quote || bytes[i] === 0x0a) {
        close = i;
        break;
      }
    }
    if (close < 0) return null;
    next = skipBlank(bytes, close + 1);
  }
  return bytes[next] === CLOSE_ROUND && to > from ? [from, to, next + 1] : null;
}

/** `[words](target)` and `![words](target)` in the UTF-8 `bytes`, in order. */
export function markdown(bytes) {
  const out = [];
  let open = -1;
  let at = 0;
  while (at < bytes.length) {
    const b = bytes[at];
    if (b === BACKSLASH) at++;
    else if (b === OPEN_SQUARE) open = at;
    else if (b === CLOSE_SQUARE) {
      const start = open;
      open = -1;
      if (start >= 0 && bytes[at + 1] === OPEN_ROUND) {
        const found = markdownTarget(bytes, at + 2);
        if (found) {
          const [from, to, end] = found;
          const image = start > 0 && bytes[start - 1] === BANG;
          out.push({
            start: start - (image ? 1 : 0),
            end,
            label: decode(bytes, start + 1, at),
            target: decode(bytes, from, to),
          });
          at = end;
          continue;
        }
      }
    }
    at++;
  }
  return out;
}

const NAMED = { amp: 0x26, lt: 0x3c, gt: 0x3e, quot: 0x22, apos: 0x27, nbsp: 0xa0, period: 0x2e, sol: 0x2f, colon: 0x3a };

/** A number as Rust's `u32` parsing reads it ("+" allowed, nothing else), or null. */
function number(digits, hex) {
  if (!(hex ? /^\+?[0-9A-Fa-f]+$/ : /^\+?[0-9]+$/).test(digits)) return null;
  const n = parseInt(digits.replace("+", ""), hex ? 16 : 10);
  return n <= 0xffffffff ? n : null;
}

/** `text` with the character references HTML allows in an attribute or in words read out: `&amp;`, `&#46;`, `&#x2e;` and the common names. */
export function unescape(text) {
  let out = "";
  let i = 0;
  for (;;) {
    const amp = text.indexOf("&", i);
    if (amp < 0) break;
    out += text.slice(i, amp);
    // A ";" within the first 12 bytes.
    let end = -1;
    let used = 0;
    for (let j = amp; j < text.length && used < 12; ) {
      const c = text.codePointAt(j);
      if (c === 0x3b) {
        end = j;
        break;
      }
      used += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
      j += c > 0xffff ? 2 : 1;
    }
    let code = null;
    if (end >= 0) {
      const name = text.slice(amp + 1, end);
      if (name.startsWith("#")) {
        const digits = name.slice(1);
        code = digits.startsWith("x") || digits.startsWith("X") ? number(digits.slice(1), true) : number(digits, false);
      } else if (Object.prototype.hasOwnProperty.call(NAMED, name)) {
        code = NAMED[name];
      }
    }
    if (code !== null && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
      out += String.fromCodePoint(code);
      i = end + 1;
    } else {
      out += "&";
      i = amp + 1;
    }
  }
  return out + text.slice(i);
}

/** The value of the `href` attribute among the bytes `from` to `to`: [from, to] or null. */
function href(bytes, start, stop) {
  const blank = (b) => isBlank(b) || b === 0x2f;
  const get = (i) => (i < stop ? bytes[i] : -1);
  let at = start;
  while (at < stop) {
    while (at < stop && blank(bytes[at])) at++;
    const nameStart = at;
    while (at < stop && !blank(bytes[at]) && bytes[at] !== 0x3d) at++;
    const nameEnd = at;
    while (at < stop && isBlank(bytes[at])) at++;
    if (get(at) !== 0x3d) {
      if (at === nameStart) at++;
      continue;
    }
    at++;
    while (at < stop && isBlank(bytes[at])) at++;
    let from;
    let to;
    const q = get(at);
    if (q === QUOTE || q === APOS) {
      let close = -1;
      for (let i = at + 1; i < stop; i++) {
        if (bytes[i] === q) {
          close = i;
          break;
        }
      }
      [from, to] = [at + 1, close < 0 ? stop : close];
    } else {
      let end = -1;
      for (let i = at; i < stop; i++) {
        if (isBlank(bytes[i])) {
          end = i;
          break;
        }
      }
      [from, to] = [at, end < 0 ? stop : end];
    }
    at = to + 1;
    if (nameEnd - nameStart === 4 && decode(bytes, nameStart, nameEnd).toLowerCase() === "href") return [from, to];
  }
  return null;
}

/** Where the tag opened at `at` ends: its ">" outside quotes, or -1. */
function tagEnd(bytes, at) {
  const limit = Math.min(at + TARGET, bytes.length);
  let quote = -1;
  for (let i = at; i < limit; i++) {
    const b = bytes[i];
    if (quote < 0) {
      if (b === GT) return i;
      if (b === QUOTE || b === APOS) quote = b;
    } else if (b === quote) quote = -1;
  }
  return -1;
}

/** The words in a piece of HTML: tags dropped, character references read. */
function words(html) {
  let out = "";
  let inTag = false;
  let copied = 0;
  for (let i = 0; i < html.length; i++) {
    const c = html[i];
    if (c === "<") {
      if (!inTag) out += html.slice(copied, i);
      inTag = true;
    } else if (c === ">" && inTag) {
      inTag = false;
      copied = i + 1;
    }
  }
  if (!inTag) out += html.slice(copied);
  return unescape(out);
}

/** Rust's `str::trim`: Unicode White_Space at either end. */
const trimSpace = (s) => s.replace(/^\p{White_Space}+/u, "").replace(/(?<!\p{White_Space})\p{White_Space}+$/u, "");

/** `<a href="target">words</a>` in the UTF-8 `bytes`, in order. */
export function html(bytes) {
  const n = bytes.length;
  const isAt = (at, word) => {
    if (at + word.length > n) return false;
    for (let i = 0; i < word.length; i++) {
      let b = bytes[at + i];
      if (b >= 0x41 && b <= 0x5a) b += 0x20;
      if (b !== word.charCodeAt(i)) return false;
    }
    return true;
  };
  // Every "</a", so the end of a link's words is found without rereading.
  const closes = [];
  for (let i = 0; i < n; i++) if (bytes[i] === LT && isAt(i, "</a")) closes.push(i);
  const firstCloseAfter = (at) => {
    let lo = 0;
    let hi = closes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (closes[mid] <= at) lo = mid + 1;
      else hi = mid;
    }
    return lo < closes.length ? closes[lo] : -1;
  };
  const out = [];
  // The next ">" at or after `at`; it only moves forward.
  let gt = 0;
  let at = 0;
  while (at < n) {
    const opens = bytes[at] === LT && isAt(at, "<a") && at + 2 < n && isBlank(bytes[at + 2]);
    if (!opens) {
      at++;
      continue;
    }
    gt = Math.max(gt, at);
    while (gt < n && bytes[gt] !== GT) gt++;
    const tagClose = gt < at + TARGET ? tagEnd(bytes, at) : -1;
    if (tagClose < 0) {
      at++;
      continue;
    }
    const value = href(bytes, at + 2, tagClose);
    const target = value ? unescape(trimSpace(decode(bytes, value[0], value[1]))) : "";
    if (target === "") {
      at = tagClose + 1;
      continue;
    }
    const close = firstCloseAfter(tagClose);
    let label = null;
    let end = tagClose + 1;
    if (close >= 0 && close - tagClose <= WORDS) {
      let after = -1;
      for (let i = close + 3; i < Math.min(close + 19, n); i++) {
        if (bytes[i] === GT) {
          after = i;
          break;
        }
      }
      label = words(decode(bytes, tagClose + 1, close));
      end = after < 0 ? close + 3 : after + 1;
    }
    out.push({ start: at, end, label, target });
    at = end;
  }
  return out;
}
