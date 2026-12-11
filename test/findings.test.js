// The plain-text entry point for any platform, from the Rust crate's
// tests/findings.rs and its documented examples. Spans here are JavaScript
// string indices; the Rust byte spans are checked in rust.test.js.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hasReason, slice } from "targa-finding";
import {
  DEFAULT_FIND_OPTIONS,
  FORMS,
  appLink,
  appLinkLabel,
  appLinks,
  appLinksWith,
  apps,
  findings,
  findingsHtml,
  findingsMarkdown,
  findingsWith,
  isDeceptive,
  toFinding,
} from "targa-links";

const seen = (text, found) => found.map((f) => [f.label, f.value, slice(text, f.span)]);

test("findings in any script, with string spans", () => {
  const text = "Écrivez-nous: wa . me/12025550123 ou hxxps://discord[.]gg/AbCd, сайт ｅｘａｍｐｌｅ．ｃｏｍ";
  const found = findings(text);
  assert.deepEqual(seen(text, found), [
    ["whatsapp_message", "https://wa.me/12025550123", "wa . me/12025550123"],
    ["discord_invite", "https://discord.gg/AbCd", "hxxps://discord[.]gg/AbCd"],
    ["web", "https://example.com", "ｅｘａｍｐｌｅ．ｃｏｍ"],
  ]);
  assert.equal(found[0].kind, "link");
  assert.equal(found[0].confidence, "high");
  assert.ok(hasReason(found[0], "spaced") && hasReason(found[1], "defanged") && hasReason(found[2], "fullwidth"));
  assert.deepEqual(findings("Fixed in main.rs, see report.pdf (v1.2.3), e.g. at 3.14. Mail me: a@example.com"), []);

  const emoji = "Привет 😀 пиши: t . me / +AbC-dEf, или ｗａ．ｍｅ/12025550123 — «exa​mple.com/ü» 加群discord.gg/AbC进群";
  assert.deepEqual(seen(emoji, findings(emoji)), [
    ["telegram_invite", "https://t.me/+AbC-dEf", "t . me / +AbC-dEf"],
    ["whatsapp_message", "https://wa.me/12025550123", "ｗａ．ｍｅ/12025550123"],
    ["web", "https://example.com/ü", "exa​mple.com/ü"],
    ["discord_invite", "https://discord.gg/AbC", "discord.gg/AbC"],
  ]);
});

test("app links", () => {
  const text = "new group: chat . whatsapp . com / AbCdEf123";
  const [link] = appLinks(text);
  assert.equal(link.url, "https://chat.whatsapp.com/AbCdEf123");
  assert.deepEqual([link.app, link.form, link.handleOrCode, link.telegram], ["whatsapp", "invite", "AbCdEf123", null]);
  assert.equal(slice(text, link.span), "chat . whatsapp . com / AbCdEf123");
  assert.equal(appLinkLabel(link), "whatsapp_invite");
  assert.deepEqual(toFinding(link), findings(text)[0]);

  const one = appLink("discord.gg/AbCdEf");
  assert.deepEqual(one, {
    app: "discord",
    form: "invite",
    url: "https://discord.gg/AbCdEf",
    host: "discord.gg",
    handleOrCode: "AbCdEf",
    telegram: null,
    span: null,
    confidence: "high",
    reasons: [],
  });
  assert.deepEqual([appLink("t.me/addlist/AbC").form, appLink("t.me/addlist/AbC").telegram], ["invite", "folder"]);
  assert.equal(appLink("https://t.me/some_name").handleOrCode, "some_name");
  assert.equal(appLinkLabel(appLink("viber://pa?chatURI=shopbot")), "viber_bot");
  assert.equal(appLink("whatsapp://send?phone=1").host, "whatsapp");
  const ip = appLink("http://user:pw@192.168.0.1/login");
  assert.deepEqual(ip.reasons.map((r) => r.code), ["credentials_in_url", "ip_host"]);
  assert.deepEqual(FORMS, ["invite", "profile", "message", "bot", "web"]);
  assert.equal(apps().length, 19);
  assert.ok(apps().includes("whatsapp") && apps().includes("telegram"));
});

test("options", () => {
  assert.deepEqual(DEFAULT_FIND_OPTIONS, {
    allow: [],
    plain: true,
    schemeless: true,
    disguised: true,
    mentions: false,
    minConfidence: "low",
  });
  const found = findingsWith("see docs.example.com/start and evil.example.net", {
    allow: ["example.com"],
    minConfidence: "medium",
  });
  assert.deepEqual(found.map((f) => f.value), ["https://evil.example.net"]);
  const own = { allow: ["myapp.example"] };
  assert.deepEqual(findingsWith("https://help.myapp.example/faq", own), []);
  assert.equal(findingsWith("https://myapp.example.evil.example", own).length, 1);
  assert.equal(findingsWith("https://myapp.example@evil.example", own).length, 1);
  assert.deepEqual(findingsWith("t . me/some_name @some_name telegram.me/x", { allow: ["t.me"], mentions: true }), []);
  const labels = findingsWith("myforum.example/t/42, t[.]me/+AbCdEf and @some_channel", {
    allow: ["myforum.example"],
    mentions: true,
  }).map((f) => f.label);
  assert.deepEqual(labels, ["telegram_invite", "telegram_profile"]);
  assert.deepEqual(appLinksWith("discord.com/invite/abc and discord.gg/xyz", { allow: ["discord.com"] }).map(appLinkLabel), [
    "discord_invite",
  ]);
  const text = "https://a.example b.example.com c[.]example[.]com @some_name";
  const values = (o) => findingsWith(text, o).map((f) => f.value);
  const all = ["https://a.example", "https://b.example.com", "https://c.example.com"];
  assert.deepEqual(values({}), all);
  assert.deepEqual(values({ plain: false }), all.slice(1));
  assert.deepEqual(values({ schemeless: false }), [all[0], all[2]]);
  assert.deepEqual(values({ disguised: false }), all.slice(0, 2));
  assert.deepEqual(values({ mentions: true }).at(-1), "https://t.me/some_name");
  assert.deepEqual(values({ minConfidence: "high" }), [all[0], all[2]]);
  assert.throws(() => findingsWith("x", { minConfidence: "certain" }), TypeError);
  assert.throws(() => findingsWith("x", { allow: "example.com" }), TypeError);
});

test("deceptive words", () => {
  assert.ok(isDeceptive("paypal.com", "https://paypa1.example/login"));
  assert.ok(isDeceptive("t.me/durov", "https://t.me/durov_support"));
  assert.ok(!isDeceptive("www.example.com/help", "https://example.com/"));
  assert.ok(!isDeceptive("t.me/durov", "https://telegram.me/Durov"));
  assert.ok(!isDeceptive("click here", "https://anything.example"));
  assert.ok(!isDeceptive("", ""));
});

test("Markdown and HTML", () => {
  const md =
    "Log in at [paypal.com](https://paypa1.example/login) or [our group](https://chat.whatsapp.com/AbC), see also example.org";
  const found = findingsMarkdown(md);
  assert.equal(found.length, 3);
  assert.equal(slice(md, found[0].span), "[paypal.com](https://paypa1.example/login)");
  assert.ok(hasReason(found[0], "behind_text") && hasReason(found[0], "label_mismatch"));
  assert.ok(!hasReason(found[1], "label_mismatch"));
  assert.equal(found[2].value, "https://example.org");

  const html = `<p>Visit <a href="https://t.me/+AbCdEf">telegram.org</a> or <a href='/help'>help</a> 😀 example.org</p>`;
  const links = findingsHtml(html, {});
  assert.deepEqual(seen(html, links), [
    ["telegram_invite", "https://t.me/+AbCdEf", '<a href="https://t.me/+AbCdEf">telegram.org</a>'],
    ["web", "https://example.org", "example.org"],
  ]);
  assert.ok(hasReason(links[0], "label_mismatch"));
});

test("lone surrogates count as one replacement character", () => {
  const text = "\ud800 example.com \udc00";
  const [f] = findings(text);
  assert.equal(slice(text, f.span), "example.com");
  assert.deepEqual([f.span.byteStart, f.span.byteEnd], [4, 15]);
});

test("nothing in nothing", () => {
  for (const text of ["", " ", ".", "...", "​", "://", "https://", "http:// x", "a.", ".com", "@", "[.]"]) {
    assert.deepEqual(findings(text), [], text);
    assert.deepEqual(findingsMarkdown(text), [], text);
    assert.deepEqual(findingsHtml(text), [], text);
  }
});
