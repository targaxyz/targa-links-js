# Changelog

All notable changes to this package. Versions follow [semantic versioning](https://semver.org).

## Unreleased

- Test data from targa-testdata (`test/data/`), with fictional phone
  numbers, example domains and demo handles; the parity fixture is made
  again from the Rust crate targa-links 0.2.2, and test/vectors.json is
  its re-recorded copy

## 0.2.0 (2026-12-11)

Links on any platform, ported from the Rust crate targa-links 0.2.0 with the
same answers. Everything here is added; `extract`, `findLinks`, `classify`
and `addToGroupLink` give the same results as in 0.1.2.

- `findings`, `findingsWith`: every link in plain text as a `targa-finding`
  finding (kind `link`), with label, normal URL, span, confidence and reasons
- `appLinks`, `appLinksWith`, `appLink`: the same links as `AppLink` objects
  (`app`, `form`, `url`, `host`, `handleOrCode`, `telegram`, `span`,
  `confidence`, `reasons`); `appLinkLabel`, `toFinding`, `apps()`, `FORMS`
- Labels for 19 apps (WhatsApp, Telegram, Discord, Signal, LINE, Messenger,
  Instagram, WeChat, Snapchat, Viber, Skype, Zoom, Google Meet, Microsoft
  Teams, Slack, KakaoTalk, Threema, QQ, VK), from the Rust crate's
  `data/apps.json` and `data/hosts.json`, bundled in `src/data.js`
- Disguised links on any host: `hxxp`, `[.]`, `(.)`, `{.}`, `[dot]`, "dot" as
  a word, spaces around dots, slashes and the scheme, fullwidth and invisible
  characters, links without a scheme
- Options as a plain object: `allow`, `plain`, `schemeless`, `disguised`,
  `mentions`, `minConfidence` (`DEFAULT_FIND_OPTIONS`)
- `isDeceptive(labelText, url)`, `findingsMarkdown`, `findingsHtml`
- Tests replay the Rust crate's answers (`test/rust-findings.json`), its two
  corpora and its pathological inputs
- New dependency: `targa-finding`
- The scanner for links shown in the text (used by `findLinks`, `extract` and
  `deceptive`) and the trimming of URLs no longer use regular expressions
  that could read a long run once per character; the answers are unchanged

## 0.1.2 (2026-12-10)

- Drop code points that host parsing ignores, and tabs and newlines
- Linear spaced-link matching
- Hosts read as a browser reads them

## 0.1.1 (2026-12-08)

- JavaScript port of targa-links 0.1.1
