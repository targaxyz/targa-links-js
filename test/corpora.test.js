// The Rust crate's two corpora (tests/innocent.json, tests/disguised.json),
// replayed with the same floors.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { findings } from "targa-links";

const load = (file) => JSON.parse(readFileSync(new URL(`./data/${file}`, import.meta.url), "utf8"));
const sure = (f) => f.confidence === "medium" || f.confidence === "high";

test("innocent lines give no medium or high finding", (t) => {
  const { lines } = load("innocent.json");
  assert.ok(lines.length >= 300);
  const alarms = [];
  let hints = 0;
  for (const line of lines) {
    for (const f of findings(line)) {
      assert.ok(line.slice(f.span.start, f.span.end).length > 0);
      if (sure(f)) alarms.push(`${JSON.stringify(line)} -> ${f.value} (${f.confidence})`);
      else hints += 1;
    }
  }
  t.diagnostic(`innocent: ${lines.length} lines, ${alarms.length} false alarms at medium or high, ${hints} low-confidence hints`);
  assert.deepEqual(alarms, []);
});

// What the Rust crate measured when the corpus was last extended.
const FOUND_FLOOR = 320;
const SURE_FLOOR = 308;

test("disguised links are found", (t) => {
  const { cases } = load("disguised.json");
  assert.ok(cases.length >= 300);
  let found = 0;
  let medium = 0;
  for (const { text, value, label } of cases) {
    const all = findings(text);
    for (const f of all) assert.ok(text.slice(f.span.start, f.span.end).length > 0, text);
    const hit = all.find((f) => f.value === value && f.label === label);
    if (hit) {
      found += 1;
      if (sure(hit)) medium += 1;
    }
  }
  const pct = (n) => ((100 * n) / cases.length).toFixed(1);
  t.diagnostic(`disguised: ${cases.length} lines, ${found} found (${pct(found)}%), ${medium} at medium or high (${pct(medium)}%)`);
  assert.ok(found >= FOUND_FLOOR, `found ${found}, floor ${FOUND_FLOOR}`);
  assert.ok(medium >= SURE_FLOOR, `medium or high ${medium}, floor ${SURE_FLOOR}`);
});
