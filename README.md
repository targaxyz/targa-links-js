# targa-links (JavaScript)

[![Tests](https://github.com/targaxyz/targa-links-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-links-js/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/targa-links)](https://www.npmjs.com/package/targa-links)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Find every link in a message on any platform, including hidden and disguised
ones, and say which app it leads to. In JavaScript and TypeScript.

Spam, scams and abuse rarely show their link plainly. It is written as
`hxxp://example[.]com` or `wa . me/1555…` so the app does not make it
clickable and a link filter does not see it, set in fullwidth letters, split
by invisible characters, or put behind innocent words. People who want to
move a conversation off a chat app, a dating app, a job board or a
marketplace do the same with a WhatsApp, Telegram or Discord link.

This library reads the text and returns every link as a normal URL, with
its place in the text, how sure it is, how the link was written, and what it
leads to: a WhatsApp invite, a Telegram bot, a Discord server, a Signal
chat, or a plain website. You decide what to allow.

- **Any platform**: `findings`, `appLinks` and the Markdown and HTML readers
  for plain text and marked-up messages.
- **Telegram in depth**: `extract` reads a whole Bot API message (entities,
  inline buttons, spaced-out links), `classify` tells Telegram link kinds
  apart, `addToGroupLink` builds the link that adds your bot to a group.

ES modules, TypeScript types included. Node.js 18+, Deno, Bun and browsers.
One dependency: [`targa-finding`](https://github.com/targaxyz/targa-finding-js),
the result type all Targa tools share. The port of the Rust crate
[`targa-links`](https://github.com/targaxyz/targa-links-rs) 0.2.0; the tests
replay answers recorded from it, so both give the same results.

## Install

```sh
npm install targa-links
```

It works with pnpm, yarn, Bun and Deno (`npm:targa-links`).

## Example

```js
import { findings, findingsWith } from "targa-links";

const text = "Écris-moi 👉 wa . me/12025550123 ou hxxps://discord[.]gg/AbCd, site: ｅｘａｍｐｌｅ．ｃｏｍ";
for (const f of findings(text)) {
  console.log(f.label, f.value, f.confidence, JSON.stringify(text.slice(f.span.start, f.span.end)));
}
// whatsapp_message https://wa.me/12025550123 high "wa . me/12025550123"
// discord_invite https://discord.gg/AbCd high "hxxps://discord[.]gg/AbCd"
// web https://example.com medium "ｅｘａｍｐｌｅ．ｃｏｍ"

findings("Fixed in main.rs, see report.pdf (v1.2.3), e.g. at 3.14. Mail: a@example.com"); // []

// Your own links are not findings.
findingsWith("see help.myapp.example/faq", { allow: ["myapp.example"] }); // []
```

Each finding is a plain object `{ kind, label, value, span, confidence, reasons }`
from `targa-finding`. `span.start` and `span.end` are string indices, so
`text.slice(span.start, span.end)` is the link as written; the span also
carries `byteStart`/`byteEnd` (UTF-8, as Rust counts) and
`charStart`/`charEnd` (code points, as Python counts).

## API

| Function | What it returns |
|---|---|
| `findings(text)` | One finding per link in plain text, in order: kind `"link"`, label such as `whatsapp_invite` (or `web`), the normal URL as `value`, span, confidence, reasons. |
| `findingsWith(text, options)` | The same, read as `options` say (see below). |
| `findingsMarkdown(text, options?)` | Also the targets of `[words](url)` and `![alt](url)`, with `behind_text` and, when the words read as another link, `label_mismatch`. |
| `findingsHtml(text, options?)` | Also the `href` of each `<a>`, the same way. |
| `appLinks(text)`, `appLinksWith(text, options)` | The same links as `AppLink` objects. |
| `appLink(url)` | What one URL leads to, as an `AppLink` with `span: null`. A URL without a scheme is read as `https://`. |
| `AppLink` | `{ app, form, url, host, handleOrCode, telegram, span, confidence, reasons }`: the fields of the Rust `AppLink` in camelCase. `handleOrCode` is the phone number, username, invite code or meeting number; `telegram` the `classify` kind of a Telegram link, else `null`. |
| `appLinkLabel(link)`, `toFinding(link)` | The label (`"whatsapp_invite"`), and the link as a finding. |
| `apps()`, `FORMS` | The 19 apps labelled; the forms `invite`, `profile`, `message`, `bot`, `web`. |
| `isDeceptive(labelText, url)` | True when the words shown for a link show a link of their own and it is not the one they lead to. |
| `DEFAULT_FIND_OPTIONS` | The defaults below. |
| `extract(message, { mentions = true })` | Every `Link` in a Telegram Bot API message: text or caption, entities, spaced-out links, inline buttons. |
| `findLinks(text, { mentions = true })` | Telegram reading of plain text: shown links, spaced-out Telegram links, @mentions. |
| `classify(url)` | What a Telegram URL points to, one of `KINDS`. |
| `addToGroupLink(bot, { rights = [], source = null, channel = false })` | The `t.me/<bot>?startgroup=…&admin=…` link. Throws `RangeError` on an unknown right or a bad source tag. |
| `Link` | `url`, `kind`, `source`, `host`, `username`, `param`, `label`, `deceptive`. |
| `KINDS`, `SOURCES`, `ADMIN_RIGHTS` | The possible Telegram kinds, sources and admin right names. |

### Options

A plain object; every field is optional.

| Option | Default | Meaning |
|---|---|---|
| `allow` | `[]` | Hosts that are your own and are never reported. An entry covers the host and every subdomain: `example.com` covers `www.example.com`, not `notexample.com` or `example.com.evil.example.net`. The host compared is the one a browser opens, so `https://example.com@evil.example` is still reported. `t.me` also covers `telegram.me` and `telegram.dog`. |
| `plain` | `true` | Links written in full, with a scheme. |
| `schemeless` | `true` | Links written without a scheme. |
| `disguised` | `true` | Defanged, spaced-out, spelled-out, fullwidth and invisible-character links. |
| `mentions` | `false` | @usernames as links to Telegram accounts. Turn it on when the text is a Telegram message. |
| `minConfidence` | `"low"` | The lowest confidence reported: `"low"`, `"medium"` or `"high"`. |

## Apps, forms and reasons

A label is the app and the form: `whatsapp_invite`, `telegram_bot`,
`discord_profile`, `signal_message`, `zoom_invite`, or `web` for any other
site. The apps: WhatsApp, Telegram, Discord, Signal, LINE, Messenger,
Instagram, WeChat, Snapchat, Viber, Skype, Zoom, Google Meet, Microsoft
Teams, Slack, KakaoTalk, Threema, QQ and VK. The rules are the Rust crate's
`data/apps.json`, bundled in `src/data.js`.

Reason codes (stable; the sentences may be reworded):

| How it was written | What stands out | Why it may not be a link |
|---|---|---|
| `plain`, `no_scheme`, `defanged` (`hxxp`, `[.]`, `(dot)`), `spaced`, `dot_as_word`, `dot_lookalike`, `fullwidth`, `invisible_characters` | `shortener`, `punycode_host`, `ip_host`, `credentials_in_url`, `behind_text`, `label_mismatch`, `mention` | `uncommon_tld`, `missing_space`, `code_name`, `product_name` |

Confidence: `high` for a scheme, a known app or shortener host, or a
defanged link; `medium` for a common top-level domain, or any real one with
a path, `www.` or a made-up looking name; `low` for what could well be
innocent (`yes.no`, `example.io`, a lone `example . com`). The Rust crate's
README explains each rule.

Measured on the shared corpora (targa-testdata, in `test/data/`), replayed in `test/corpora.test.js`:
of 342 ordinary lines none gives a medium or high finding (27 low hints);
of 334 disguised links 321 (96.1%) are found with the exact URL and label,
314 (94.0%) at medium or high. The same numbers as in Rust.

## In a Telegram bot

```js
import { Bot } from "grammy";
import { extract } from "targa-links";

const bot = new Bot(process.env.BOT_TOKEN);
const RISKY = new Set(["invite", "folder", "proxy"]);

bot.on("message", async (ctx) => {
  if (extract(ctx.message).some((l) => RISKY.has(l.kind) || l.deceptive)) await ctx.deleteMessage();
});
bot.start();
```

`extract` sorts links by `source`: `"text"` (shown), `"spaced"` (a Telegram
link broken up so it is not clickable), `"hidden"` (behind other words),
`"mention"` or `"button"`. `addToGroupLink("my_bot", { rights: ["delete_messages"], source: "site" })`
builds the add-to-group link; once the bot is added, the group receives
`/start@my_bot site`.

## Limits

- It finds and labels links; it does not know whether a site or account is
  safe. You decide what to allow.
- A label is read from the link alone: `telegram_bot` from a username ending
  in "bot" is a strong hint, not proof.
- Not read yet: letters spaced one by one (`e x a m p l e . c o m`), links
  with no dot at all (`wa me 1555…`), "slash" as a word, digits for letters
  (`d0t`). Look-alike letters (`exаmple.com` with a Cyrillic "а") are
  reported as written; see
  [targa-lookalike](https://github.com/targaxyz/targa-lookalike-js).
- A link's path ends where Chinese, Japanese, Korean or Thai writing begins,
  since such text follows a link without a space.
- Input bounds, the same as in Rust: a host longer than 253 bytes is not
  looked up; at most 5 separators with spaces in one host and 3 spaces on
  each side of one; a label holds 63 characters; Markdown targets and HTML
  tags are read up to 2048 bytes, titles up to 512, the words of an `<a>` up
  to 4096. Every scanner reads each character a bounded number of times, so
  the time grows in step with the length of the text
  (`test/pathological.test.js` runs 100 kB inputs built to make a
  backtracking matcher slow).
- Which characters are letters follows the Unicode tables of your
  JavaScript engine (`\p{L}`, `normalize("NFKC")`). A lone surrogate counts
  as U+FFFD.
- `findingsMarkdown` and `findingsHtml` read message markup; they are not
  full Markdown or HTML parsers.

## Alternatives

- [`linkifyjs`](https://www.npmjs.com/package/linkifyjs): finds URLs, email
  addresses, hashtags and mentions in plain text and turns them into HTML
  links. Choose it for rendering ordinary text. It does not rejoin defanged
  or spaced-out links or say which app a link leads to.
- [`url-regex-safe`](https://www.npmjs.com/package/url-regex-safe): a
  maintained regular expression for URLs. Enough when you only need plain
  URLs in text.
- This library: links people tried to hide, as normal URLs with positions,
  labelled by app and form, with confidence and reasons.

## Data and parity

`src/data.js` (app rules and host lists) and `src/tlds.js` (IANA's
top-level domains) are built from the Rust crate with
`node scripts/build-data.mjs`. `test/rust-findings.json` holds the Rust
crate's answers for its corpora, its test texts and the vectors (made by
`scripts/rust-dump`); `test/vectors.json` holds answers recorded from the
Python package for the Telegram functions.

## License

MIT, see [LICENSE](LICENSE).

Built and used by [Targa](https://targa.dev)
