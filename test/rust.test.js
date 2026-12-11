// Replays answers recorded from the Rust crate targa-links 0.2.2
// (scripts/rust-dump), so the findings, app links and Markdown and HTML
// readers give the same answers in both languages.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { toRust } from "targa-finding";
import {
  appLink,
  appLinks,
  apps,
  findings,
  findingsHtml,
  findingsMarkdown,
  findingsWith,
  isDeceptive,
} from "targa-links";

const rust = JSON.parse(readFileSync(new URL("./rust-findings.json", import.meta.url), "utf8"));
const reasons = (codes) => (codes ? codes.split(" ").map((code) => ({ code, detail: rust.details[code] })) : []);

/** A packed finding as the Rust serde JSON. */
function finding([label, value, start, end, confidence, codes]) {
  const out = { kind: "link", label, value, span: { start, end }, confidence };
  if (codes) out.reasons = reasons(codes);
  return out;
}

/** A packed app link as the Rust serde JSON. */
function appLinkJson([app, form, url, host, handle, telegram, start, end, confidence, codes]) {
  return {
    app,
    form,
    url,
    host,
    handle_or_code: handle,
    telegram,
    span: start === null ? null : { start, end },
    confidence,
    reasons: reasons(codes),
  };
}

/** A JS app link as the Rust serde JSON. */
const linkToRust = (l) => ({
  app: l.app,
  form: l.form,
  url: l.url,
  host: l.host,
  handle_or_code: l.handleOrCode,
  telegram: l.telegram,
  span: l.span ? { start: l.span.byteStart, end: l.span.byteEnd } : null,
  confidence: l.confidence,
  reasons: l.reasons.map((r) => ({ code: r.code, detail: r.detail })),
});

const cases = rust.cases;
const label = (c) => JSON.stringify(c.text.length > 200 ? `${c.text.slice(0, 200)}…` : c.text);

test("the same apps", () => {
  assert.deepEqual(apps(), rust.apps);
});

test(`findings (${cases.length} texts)`, () => {
  for (const c of cases) assert.deepEqual(findings(c.text).map(toRust), c.findings.map(finding), label(c));
});

for (const [name, options] of Object.entries(rust.options)) {
  test(`findingsWith, ${name}: ${JSON.stringify(options)}`, () => {
    for (const c of cases) {
      const expected = c.options?.[name] ?? c.findings;
      assert.deepEqual(findingsWith(c.text, options).map(toRust), expected.map(finding), label(c));
    }
  });
}

test("findingsMarkdown and findingsHtml", () => {
  const allow = rust.options.allow;
  for (const c of cases) {
    const base = c.findings;
    const allowed = c.options?.allow ?? base;
    assert.deepEqual(findingsMarkdown(c.text).map(toRust), (c.markdown ?? base).map(finding), `markdown ${label(c)}`);
    assert.deepEqual(findingsHtml(c.text).map(toRust), (c.html ?? base).map(finding), `html ${label(c)}`);
    assert.deepEqual(
      findingsMarkdown(c.text, allow).map(toRust),
      (c.markdown_allow ?? allowed).map(finding),
      `markdown, allow ${label(c)}`,
    );
    assert.deepEqual(
      findingsHtml(c.text, allow).map(toRust),
      (c.html_allow ?? allowed).map(finding),
      `html, allow ${label(c)}`,
    );
  }
});

test("appLinks", () => {
  for (const c of cases) assert.deepEqual(appLinks(c.text).map(linkToRust), c.app_links.map(appLinkJson), label(c));
});

test("appLink and isDeceptive", () => {
  let n = 0;
  for (const c of cases) {
    c.app_link.forEach(([url, expected], i) => {
      assert.deepEqual(linkToRust(appLink(url)), appLinkJson(expected), JSON.stringify(url));
      assert.equal(isDeceptive(c.text, url), c.deceptive.includes(i), `${label(c)} ${url}`);
      n += 1;
    });
  }
  assert.ok(n > cases.length);
});
