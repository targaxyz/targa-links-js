# targa-links (JavaScript)

[![Tests](https://github.com/targaxyz/targa-links-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-links-js/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Find every link in a Telegram message, including the hidden ones, in JavaScript and TypeScript.

Spam rarely shows its link plainly. It sits behind innocent words, on an
inline button, in an @mention, or broken up as "t . me/+AbC" so Telegram does
not make it clickable and a link filter does not see it. This library reads a
Bot API message and returns every link with what it is and where it was:

- **Every place a link hides**: links in the text, links behind words
  (`text_link` entities), inline buttons (URL, login and web app buttons),
  @mentions, and spaced-out Telegram links ("t . me/x", "t[.]me/x", "t dot me/x").
- **What each link is**: `invite`, `folder`, `bot`, `mini_app`, `username`,
  `user`, `message`, `phone`, `proxy`, `telegram` or `web`, for `t.me`,
  `telegram.me`, `telegram.dog`, `<name>.t.me` and `tg://` links.
- **Deceptive labels**: words that read as one link but lead to another
  ("telegram.org" pointing at "telegrarn.org").
- **Add-to-group links**: build the link that adds your bot to a group with
  the admin rights it needs and a tag that tells you where the add came from.

Zero dependencies, ES modules, TypeScript types included. Node.js 18+, Deno,
Bun and browsers. Reads grammY and Telegraf messages as they are. The
JavaScript port of the Python package
[`targa-links`](https://github.com/targaxyz/targa-links-py); the tests replay
answers recorded from the Python version, so both give the same results.

## Install

```sh
npm install targa-links
```

It is on npm as [`targa-links`](https://www.npmjs.com/package/targa-links) and works with pnpm, yarn, Bun and Deno (`npm:targa-links`).

## Example

```js
import { addToGroupLink, classify, extract } from "targa-links";

const message = { // a Bot API Message, such as grammY's ctx.message
  text: "Free gift: t . me/+Secret, details here",
  entities: [{ type: "text_link", offset: 27, length: 7, url: "https://evil.example" }],
  reply_markup: { inline_keyboard: [[{ text: "Claim", url: "https://t.me/claim_bot?start=x" }]] },
};
for (const link of extract(message)) console.log(link.source, link.kind, link.url);
// spaced invite https://t.me/+Secret
// hidden web https://evil.example
// button bot https://t.me/claim_bot?start=x

classify("t.me/addlist/abc"); // 'folder'
addToGroupLink("my_bot", { rights: ["delete_messages", "restrict_members"], source: "site" });
// 'https://t.me/my_bot?startgroup=site&admin=delete_messages+restrict_members'
```

## API

| Function | What it returns |
|---|---|
| `extract(message, { mentions = true })` | Every `Link` in a Bot API message: text or caption, entities, spaced-out links, inline buttons. |
| `findLinks(text, { mentions = true })` | Links in plain text: shown links, spaced-out Telegram links, @mentions. |
| `classify(url)` | What a URL points to, one of `KINDS`. |
| `addToGroupLink(bot, { rights = [], source = null, channel = false })` | The `t.me/<bot>?startgroup=…&admin=…` link. Throws `RangeError` on an unknown right or a bad source tag. |
| `Link` | `url`, `kind`, `source`, `host`, `username`, `param` (invite hash, folder slug or start parameter), `label` (the words shown instead), `deceptive`. |
| `KINDS`, `SOURCES`, `ADMIN_RIGHTS` | The possible kinds, sources and admin right names. |

`source` is `"text"` (shown in the text), `"spaced"` (a Telegram link broken
up so it is not clickable), `"hidden"` (behind other words), `"mention"` or
`"button"`. Names are the Python ones in camelCase.

## In a Telegram bot

Delete messages that carry an invite, a folder, a proxy or a deceptive link.
With [grammY](https://grammy.dev):

```js
import { Bot } from "grammy";
import { addToGroupLink, extract } from "targa-links";

const bot = new Bot(process.env.BOT_TOKEN);
const RISKY = new Set(["invite", "folder", "proxy"]);

bot.on("message", async (ctx) => {
  if (extract(ctx.message).some((l) => RISKY.has(l.kind) || l.deceptive)) await ctx.deleteMessage();
});

// The "Add to group" button for your own bot:
const addLink = addToGroupLink("my_bot", { rights: ["delete_messages", "restrict_members"], source: "site" });
bot.command("start", (ctx) => ctx.reply("Add me to your group", { reply_markup: { inline_keyboard: [[{ text: "Add to group", url: addLink }]] } }));

bot.start();
```

Once the bot is added through that link, the group receives a message
`/start@my_bot site`, so the bot learns where the add came from.

## Limits

- It finds and labels links; it does not know whether a site or account is
  safe. You decide what to allow.
- `kind` is read from the link alone. "bot" from a username ending in "bot"
  is a strong hint (Telegram requires it of bot usernames), but only the Bot
  API can tell whether an account really is a bot.
- A bare domain in plain text counts as a link when it ends in a real
  top-level domain (IANA list, bundled). File names whose extension is also a
  country domain, such as "readme.md", count too, as Telegram does.
- Spaced-out detection covers Telegram links only ("t . me", "telegram . me"),
  with dots, brackets, "dot" and common dot look-alikes. Words split across
  messages, links inside images or QR codes, and links written out in other
  scripts are out of scope; for disguised letters see
  [targa-unmask](https://github.com/targaxyz/targa-unmask-js).
- Messages are read by Bot API field names. MTProto objects (GramJS, TDLib)
  are not supported.
- `addToGroupLink` checks names and formats only; Telegram decides what the
  person adding the bot may grant.

## Alternatives

- [`linkifyjs`](https://www.npmjs.com/package/linkifyjs): finds URLs, email
  addresses, hashtags and mentions in any plain text and turns them into
  HTML links. Choose it for general text and rendering.
- [`url-regex-safe`](https://www.npmjs.com/package/url-regex-safe): a
  maintained regular expression for URLs. Enough when you only need URLs in
  text.
- This library: reads the whole Telegram message (entities, buttons,
  spaced-out links), labels Telegram link kinds, flags deceptive labels and
  builds add-to-group links, with no dependencies.

## TLD data

`src/tlds.js` is IANA's list of top-level domains, built from the Python
package's copy (`node scripts/build-data.mjs`). Link formats follow
Telegram's [deep link documentation](https://core.telegram.org/api/links).
`test/vectors.json` holds answers recorded from the Python package
(`python scripts/make-vectors.py`).

## License

MIT, see [LICENSE](LICENSE).

Made by [Targa](https://targa.dev), the Telegram anti-spam bot that protects whole groups.
