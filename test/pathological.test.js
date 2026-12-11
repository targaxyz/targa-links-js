// Inputs built to make a backtracking matcher slow, from the Rust crate's
// tests/pathological.rs. Every scanner reads each character a bounded number
// of times, so 100 kB of any of these takes milliseconds; the limit leaves
// room for a slow machine.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  appLink,
  classify,
  extract,
  findLinks,
  findingsHtml,
  findingsMarkdown,
  findingsWith,
  isDeceptive,
} from "targa-links";

const SIZE = 100_000;
const LIMIT = 3000;

const fill = (piece) => piece.repeat(Math.floor(SIZE / piece.length) + 1);

const PIECES = [
  ".", " ", "-", "/", ":", "@", "(", ")", "[", "]", "t", "a", "1", "%", "\\", "?", "#", "&", "=", "​", "😀", "。",
  "a.", ".a", "a-", "a.-", "a.b.", "a..", "1.2.", "a:", "a:1", "a/", "(.", "[.", "[.]", "(.)", "[ . ", "( . ", "((",
  "))", ")]", "([", "a.b)", "a.b/)", "a.b/]", "a.b/(", "x.com/a)).,;", "x.com ", "x.com/", "x.com:", "x.com:80",
  "x.txt ", "t . me", "t . me ", "t . me/", "t . me / ", "t . me/a", "t . me/a / ", "t . me/a / b ", "t.", "t .", "t [",
  "t [ .", "t [ . ]", "t ( . ) me", "t dot", "t dot ", "t dot me", "t dot me /", "t  dot  ", "telegram", "telegram ",
  "telegram . ", "telegram dot me / ", "t​", "t​.​me/", "T . ME / +", "t me", "t,", "t·me/x ", "http://",
  "https://", "https://a", "https:// ", "tg:", "tg:a", "tg://", "tg:/", "ton://", "http", "@a", "@abcd", "@abcd@",
  "@abcd ", "a@b.c", "%2", "%2E", "%ff", "%C2", "&a=b", "?a", "a=&",
];

const RUNS = [
  ["t", " ", "x"], ["t", " ", "dot"], ["t dot", " ", "x"], ["t . me", " ", "x"], ["t . me /", " ", "x"],
  ["t . me/a", " ", "/"], ["t . me/a /", " ", "!"], ["telegram", " ", "["], ["telegram [", " ", "."],
  ["telegram [ .", " ", "x"], ["https://x.com/", ")", ""], ["https://x.com/", "(", ")"], ["x.com/", "]", ""],
  ["x.com/", ".", ""], ["x.com:", "1", ""], ["a", ".a", "-"], ["https://", "@", "t.me"], ["https://", "%2E", ""],
  ["https:", "/", "t.me/x"], ["https:", "\\", "t.me/x"], ["https://t.me/x?", "&", ""], ["https://t.me/x?", "a=b&", "start=1"],
  ["https://t.me", "/", ""], ["tg://resolve?domain=", "a", ""], ["https://t.me/", "a", "bot"], ["https://", ":", ""],
  ["https://", "1", ":1"], ["https://", "­", ".t.me"], ["https://", "ｔ。", "me/x"],
];

function inputs() {
  const out = PIECES.map(fill);
  const label63 = "a".repeat(63);
  const label64 = "a".repeat(64);
  out.push(fill(`${label63}.`), fill(`${label64}.`), fill(`${label63}.${label64} `));
  out.push(fill(`@${"a".repeat(32)} `), fill(`@${"a".repeat(33)} `));
  for (const [head, run, tail] of RUNS) out.push(`${head}${fill(run)}${tail}`);
  return out;
}

const DISGUISE_PIECES = [
  "a . ", "a .", "a. ", "a dot ", " dot", "a dot b dot ", "a [.] ", "a[.]", "a[.", "a(dot)", "a (dot", "a{.}b", "a<dot>",
  "a[точка]", "a точка ", "a,b", "a , b", "a·b·", "a.b , ", "a.b . c.d ", "x . x . x . x . x . x . ", "x dot com ",
  "x . com ", "x . com/", "x.com / a / b / c / d / ", "t . me / a / b / c / ", "t,me/", "wa . me / ", "www.", "www . ",
  "hxxp://", "hxxps[:]//", "hxxp://a[.]", "https : // ", "https : // a . ", "https[://]", "http :", "skype:", "skype:a",
  "whatsapp://", "weixin://dl/", "ａ．", "ｅ．ｃｏｍ", "a。", "a​.", "a​", "​a.​", "a.b­", "访问a.com",
  "a.com访问", "点", "1.2.3.4", "1.2.3.4:", "1.2.3.4:80/a", "a.com@", "a.b.", "A.B", "a.com.{", "[", "](", "[a](", "[a](b",
  "[a](<", '[a](b "', "[a](b)", "![a](", "\\[", "<a ", "<a href=", '<a href="', "<a href='a.com'", "<a >", "<a href=a.com>",
  "<a href=a.com>x</a>", "</a", "</a>", "&", "&#", "&amp;", "<", ">", '"',
];

const DISGUISE_RUNS = [
  ["a", " ", ".com"], ["a .", " ", "com"], ["a", " ", "dot com"], ["a dot", " ", "com"], ["a", ".a", " . com"],
  ["a", " . a", ".com"], ["https", " ", "://a.com"], ["https :", " ", "//a.com"], ["https://a", " . a", ""],
  ["a.com/", "(", ")"], ["a.com/", "`", ""], ["a.com/", "](", ""], ["t . me", " ", "/a"], ["t . me /", " ", "a"],
  ["a", "​", ".com"], ["a.", "​", "com"], ["a", "[", ".]com"], ["a[", " ", ".]com"], ["[a](", "(", ")"],
  ["[a](b", " ", ")"], ['[a](b "', "t", '")'], ["[", "[", "](a.com)"], ["<a ", "x ", "href=a.com>"],
  ['<a href="', "a", '">'], ["<a href=a.com>", "x", "</a>"], ["<a href=a.com>", "<", "</a>"], ["<a href=a.com", " ", ">"],
  ["", '<a x="', ">"], ["", "&#x", ";"],
];

function disguiseInputs() {
  const out = DISGUISE_PIECES.map(fill);
  for (const [head, run, tail] of DISGUISE_RUNS) out.push(`${head}${fill(run)}${tail}`);
  // Lone surrogates and many emojis, which JavaScript strings can hold.
  out.push(fill("\ud800a."), fill("a.\udc00"), fill("😀.com "), fill("[😀](😀.com)"));
  return out;
}

function timed(what, input, run) {
  const start = performance.now();
  run();
  const took = performance.now() - start;
  assert.ok(took < LIMIT, `${what} took ${took.toFixed(0)} ms on ${input.length} units starting ${JSON.stringify(input.slice(0, 24))}`);
}

test("findings stay fast", () => {
  const options = { mentions: true };
  [...inputs(), ...disguiseInputs()].forEach((input, n) => {
    timed("findingsWith", input, () => findingsWith(input, options));
    if (n % 3 === 0) timed("appLink", input, () => appLink(input));
  });
});

test("marked-up findings stay fast", () => {
  const all = [...inputs().filter((_, i) => i % 5 === 0), ...disguiseInputs()];
  all.forEach((input, n) => {
    timed("findingsMarkdown", input, () => findingsMarkdown(input));
    timed("findingsHtml", input, () => findingsHtml(input));
    if (n % 3 === 0) timed("isDeceptive", input, () => isDeceptive(input, input));
  });
});

test("the Telegram readers stay fast", () => {
  inputs().forEach((input, n) => {
    if (n % 3) return;
    timed("findLinks", input, () => findLinks(input));
    timed("classify", input, () => classify(input));
    timed("extract", input, () =>
      extract({ text: input, reply_markup: { inline_keyboard: [[{ text: input, url: input }]] } }),
    );
  });
});
