// The Python package's main tests, ported.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ADMIN_RIGHTS, addToGroupLink, classify, extract, findLinks } from "targa-links";

test("classify", () => {
  for (const [url, kind] of [
    ["t.me/+AbCdEf123", "invite"], ["https://t.me/joinchat/XyZ", "invite"], ["t.me/addlist/abc", "folder"],
    ["t.me/some_bot?start=ref1", "bot"], ["t.me/somebot", "bot"], ["t.me/wallet/start?startapp=x", "mini_app"],
    ["t.me/app_bot?startapp", "mini_app"], ["t.me/durov", "username"], ["durov.t.me", "username"],
    ["tg://user?id=42", "user"], ["t.me/durov/123", "message"], ["t.me/c/123/45", "message"],
    ["t.me/+12025550123", "phone"], ["t.me/proxy?server=1.2.3.4", "proxy"], ["t.me/addstickers/pack", "telegram"],
    ["https://telegram.org", "web"], ["https://t.me.example.com/durov", "web"],
  ]) {
    assert.equal(classify(url), kind, url);
  }
});

test("plain text, spaced links and mentions", () => {
  assert.deepEqual(findLinks("Visit example.com/a, then t.me/durov (or https://x.com/p).").map((l) => l.url), [
    "https://example.com/a", "https://t.me/durov", "https://x.com/p",
  ]);
  assert.deepEqual(findLinks("file.txt v1.2.3 a@example.com"), []);
  for (const text of ["t . me/scam_demo_bot", "t[.]me/scam_demo_bot", "t dot me/scam_demo_bot", "t​.me/scam_demo_bot"]) {
    assert.deepEqual(findLinks(text).map((l) => [l.url, l.source, l.kind]), [["https://t.me/scam_demo_bot", "spaced", "bot"]], text);
  }
  assert.deepEqual(findLinks("DM @helpdesk_bot or @durov").map((l) => [l.username, l.kind]), [["helpdesk_bot", "bot"], ["durov", "username"]]);
});

test("extract every source", () => {
  const text = "Free gift t . me/+Secret, details here, write @gift_demo_bot or visit example.org";
  const message = {
    text,
    entities: [
      { type: "text_link", offset: text.indexOf("details"), length: 7, url: "https://evil.example/p" },
      { type: "mention", offset: text.indexOf("@gift_demo_bot"), length: 14 },
      { type: "url", offset: text.indexOf("example.org"), length: 11 },
    ],
    reply_markup: {
      inline_keyboard: [
        [{ text: "Claim", url: "https://t.me/claim_demo_bot?start=x" }],
        [{ text: "Open", web_app: { url: "https://app.example" } }, { text: "Log in", login_url: { url: "https://login.example" } }],
      ],
    },
  };
  assert.deepEqual(extract(message).map((l) => [l.source, l.kind, l.url, l.label]), [
    ["text", "web", "https://example.org", null],
    ["spaced", "invite", "https://t.me/+Secret", null],
    ["hidden", "web", "https://evil.example/p", "details"],
    ["mention", "bot", "https://t.me/gift_demo_bot", null],
    ["button", "bot", "https://t.me/claim_demo_bot?start=x", "Claim"],
    ["button", "mini_app", "https://app.example", "Open"],
    ["button", "web", "https://login.example", "Log in"],
  ]);
});

test("deceptive hidden link", () => {
  const [link] = extract({ text: "Log in at telegram.org", entities: [{ type: "text_link", offset: 10, length: 12, url: "https://telegrarn.org/login" }] });
  assert.ok(link.deceptive);
  assert.equal(link.label, "telegram.org");
});

test("offsets count UTF-16 units", () => {
  const message = { text: "😀😀 go t.me/durov", entities: [{ type: "text_link", offset: 5, length: 2, url: "https://example.com" }] };
  assert.equal(extract(message).find((l) => l.source === "hidden").label, "go");
});

test("add-to-group links", () => {
  assert.equal(
    addToGroupLink("@my_bot", { rights: ["delete_messages", "restrict_members"], source: "site" }),
    "https://t.me/my_bot?startgroup=site&admin=delete_messages+restrict_members",
  );
  assert.equal(addToGroupLink("my_bot"), "https://t.me/my_bot?startgroup");
  assert.equal(addToGroupLink("my_bot", { rights: ["post_messages"], channel: true }), "https://t.me/my_bot?startchannel&admin=post_messages");
  assert.throws(() => addToGroupLink("my_bot", { rights: ["ban_users"] }), RangeError);
  assert.throws(() => addToGroupLink("my_bot", { source: "has space" }), RangeError);
  assert.throws(() => addToGroupLink("my_bot", { channel: true }), RangeError);
  assert.equal(classify(addToGroupLink("my_bot", { source: "site" })), "bot");
  assert.equal(new Set(ADMIN_RIGHTS).size, 17);
});

test("hosts are read as a browser reads them", () => {
  const button = (url) => extract({ text: "hi", reply_markup: { inline_keyboard: [[{ text: "t.me/durov", url }]] } })[0];
  for (const [url, kind, host] of [
    ["https://evil.example\\@t.me/durov", "web", "evil.example"],
    ["https://t%2Eme/+AbCdEf", "invite", "t.me"],
    ["https://ｔ.ｍｅ/+AbCdEf", "invite", "t.me"],
    ["https://t。me/+AbCdEf", "invite", "t.me"],
    ["https:t.me/+AbCdEf", "invite", "t.me"],
    ["https:/t.me/+AbCdEf", "invite", "t.me"],
    ["https://evil.example/?x=\\@t.me", "web", "evil.example"],
    // Code points host parsing ignores, raw or percent-encoded.
    ["https://t\u00ad.me/+AbCdEf", "invite", "t.me"],
    ["https://t\u200b.me/durov", "username", "t.me"],
    ["https://t\u2060.me/durov", "username", "t.me"],
    ["https://t\ufe0f.me/durov", "username", "t.me"],
    ["https://t%C2%AD.me/+AbCdEf", "invite", "t.me"],
    ["https://t%E2%80%8B.me/durov", "username", "t.me"],
    // Tab and newlines are removed anywhere in the URL.
    ["https://\tt.me/durov", "username", "t.me"],
    ["https://t.\nme/+AbCdEf", "invite", "t.me"],
    ["ht\rtps://t.me/durov", "username", "t.me"],
    ["https://t.me/+Ab\tCdEf", "invite", "t.me"],
    // A zero width joiner is not ignored: browsers refuse this host.
    ["https://t\u200d.me/durov", "web", "t\u200d.me"],
  ]) {
    const link = button(url);
    assert.deepEqual([link.kind, link.host], [kind, host], url);
    if (URL.canParse(url)) assert.equal(link.host, new URL(url).host, url); // the WHATWG parser agrees
  }
  assert.ok(button("https://evil.example\\@t.me/durov").deceptive);
});

test("only ASCII letters count in schemes and spaced links", () => {
  for (const text of ["tg:ıx", "tg:İx", "httpſ://t.me/durov_x"]) {
    assert.deepEqual(findLinks(text).filter((l) => l.source !== "spaced"), [], text);
  }
  assert.deepEqual(findLinks("T DOT ME/scam_demo_bot and Telegram . Dog/other_bot").map((l) => l.url), [
    "https://t.me/scam_demo_bot", "https://t.me/other_bot",
  ]);
});

test("long whitespace runs stay fast", () => {
  for (const text of [
    `t${" ".repeat(1000)}dot${" ".repeat(3000)}x`,
    `t${" ".repeat(4000)}x`,
    `telegram${" ".repeat(2000)}[${" ".repeat(2000)}`,
    `t . me${" ".repeat(4000)}x`,
  ]) {
    const start = performance.now();
    findLinks(text);
    assert.ok(performance.now() - start < 500);
  }
});
