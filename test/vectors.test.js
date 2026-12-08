// Replays answers recorded from the Python package (scripts/make-vectors.py),
// so the two ports stay in step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { addToGroupLink, classify, extract, findLinks } from "targa-links";

const v = JSON.parse(readFileSync(new URL("./vectors.json", import.meta.url), "utf8"));
const plain = (links) => links.map((l) => ({ ...l }));

test(`classify (${v.classify.length})`, () => {
  for (const [url, kind] of v.classify) assert.equal(classify(url), kind, url);
});

test(`findLinks (${v.find.length})`, () => {
  for (const [text, withMentions, without] of v.find) {
    assert.deepEqual(plain(findLinks(text)), withMentions, JSON.stringify(text));
    assert.deepEqual(plain(findLinks(text, { mentions: false })), without, JSON.stringify(text));
  }
});

test(`extract (${v.messages.length})`, () => {
  for (const [message, links] of v.messages) assert.deepEqual(plain(extract(message)), links, JSON.stringify(message));
});

test(`addToGroupLink (${v.builder.length})`, () => {
  for (const [bot, rights, source, channel, expected] of v.builder) {
    let got;
    try {
      got = addToGroupLink(bot, { rights, source, channel });
    } catch (e) {
      assert.ok(e instanceof RangeError);
      got = null;
    }
    assert.equal(got, expected, JSON.stringify([bot, rights, source, channel]));
  }
});
