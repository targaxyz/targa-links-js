#!/usr/bin/env python3
"""Write test/vectors.json: answers from the Python package for a fixed corpus.

The JavaScript tests replay every entry, so the two ports cannot drift apart.

    pip install git+https://github.com/targaxyz/targa-links-py
    python scripts/make-vectors.py
"""

from __future__ import annotations

import dataclasses
import json
import random
from pathlib import Path

import targa_links as tl

rng = random.Random(11)

URLS = [
    "t.me/+AbCdEf123", "https://t.me/joinchat/XyZ", "tg://join?invite=abc", "t.me/addlist/abc", "tg://addlist?slug=abc",
    "t.me/some_bot?start=ref1", "t.me/somebot", "t.me/my_bot?startgroup&admin=delete_messages", "t.me/my_bot?startgroup=src_x",
    "t.me/my_bot?startchannel&admin=post_messages", "tg://resolve?domain=x_bot&start=1", "t.me/wallet/start?startapp=x",
    "t.me/app_bot?startapp", "tg://resolve?domain=app_bot&appname=game&startapp=z", "t.me/durov", "telegram.me/durov",
    "telegram.dog/durov", "durov.t.me", "durov.t.me/123", "joinchat.t.me", "https://www.t.me/durov", "t.me/s/durov",
    "tg:resolve?domain=durov", "tg://user?id=42", "tg://openmessage?user_id=1", "t.me/durov/123", "t.me/durov/s/5",
    "t.me/c/123/45", "tg://privatepost?channel=1&post=2", "t.me/+12025550123", "t.me/+", "tg://resolve?phone=12025550123",
    "t.me/proxy?server=1.2.3.4&port=443", "t.me/socks?server=1.2.3.4", "tg://proxy?server=x", "t.me/addstickers/pack",
    "t.me/$invoice", "t.me", "t.me/", "https://telegram.org", "https://example.com/t.me/durov", "https://t.me.example.com/durov",
    "mailto:a@example.com", "ftp://t.me/durov", "HTTPS://T.ME/Durov?START=x", "https://user@t.me:443/durov", "t.me/ab", "t.me/1abc",
    "t.me/durov?ref=x", "t.me/durov?admin=x", "t.me/durov/game?startapp", "tg://resolve?domain=ab", "tg://resolve",
    "tg://settings", "ton://site", "t.me/durov#frag", "t.me/durov?start=a&start=b", "t.me/%2Bx", "t.me/+١٢٣",
    "https://evil.example\\@t.me/durov", "https://evil.example\\t.me/durov", "https://t%2Eme/+AbCdEf", "https://t%2eme%2F/+a",
    "https://ｔ.ｍｅ/+AbCdEf", "https://t。me/+AbCdEf", "https://t.me｡/durov", "https:t.me/+AbCdEf", "https:/t.me/+AbCdEf",
    "https:\\\\t.me/+AbCdEf", "https:///t.me/durov", "https://evil.example/?x=\\@t.me", "ton:\\\\t.me/durov", "https://%ff.t.me/x",
]

TEXTS = [
    "Visit example.com/a, then t.me/durov (or https://x.com/p).", "file.txt v1.2.3 e.g. this a@example.com user@example.com 3.14",
    "сайт пример.рф и пример.ru", "t . me/scam_demo_bot", "t[.]me/scam_demo_bot", "t(.)me/scam_demo_bot", "t dot me/scam_demo_bot",
    "t​.me/scam_demo_bot", "t․me / scam_demo_bot", "TELEGRAM . ME/scam_demo_bot", "join t . me/+AbCdEf", "t . me/ +Ab / cd",
    "DM @helpdesk_bot or @durov, not a@example.com or @abc", "😀 emoji first t.me/durov and t[.]me/x_bot", "(https://en.wikipedia.org/wiki/Foo_(bar))",
    "see https://example.com/path?q=1&r=2#x.", "«https://example.org»", "tg:resolve?domain=durov and tg://join?invite=zz",
    "example.com:8080/x and localhost:3000", "WWW.EXAMPLE.COM", "http://", "https://t.me/+Secret!!!", "a.b.c.d.example.co.uk/x",
    "t.me/durov t.me/durov", "x.xn--p1ai", "", "@", "@@durov", "@durov_", "email@t.me", "t.me/durov@x",
    "tg:ıІ", "tg:İᎳt . me", "tg:İx", "httpſ://t.me/durov_x", "HTTPS://T.ME/Durov", "T DOT ME/scam_demo_bot", "Telegram . Dog/x_bot",
    "t   dot   me/scam_demo_bot", "t" + " " * 300 + "dot" + " " * 600 + "x",
]


def link_dict(link: tl.Link) -> dict:
    return dataclasses.asdict(link)


def entity_message(text: str) -> dict:
    """A message with random entities over the text, in UTF-16 offsets."""
    units = len(text.encode("utf-16-le")) // 2
    entities = []
    for _ in range(rng.randint(0, 3)):
        if units < 2:
            break
        offset = rng.randrange(units - 1)
        length = rng.randint(1, min(12, units - offset))
        kind = rng.choice(["text_link", "url", "mention", "text_mention", "bold", "email"])
        e = {"type": kind, "offset": offset, "length": length}
        if kind == "text_link":
            e["url"] = rng.choice(URLS + ["https://telegram.org", "https://www.example.com/"])
        if kind == "text_mention":
            e["user"] = {"id": rng.randint(1, 10**9)}
        entities.append(e)
    message = {"text": text, "entities": entities}
    if rng.random() < 0.5:
        rows = []
        for _ in range(rng.randint(1, 2)):
            row = []
            for _ in range(rng.randint(1, 2)):
                b = {"text": rng.choice(["Open", "telegram.org", "t.me/durov", "Claim", ""])}
                field = rng.choice(["url", "web_app", "login_url", "callback_data"])
                u = rng.choice(URLS)
                b[field] = u if field == "url" else ({"url": u} if field != "callback_data" else "x")
                row.append(b)
            rows.append(row)
        message["reply_markup"] = {"inline_keyboard": rows}
    if rng.random() < 0.3:
        message = {"caption": message["text"], "caption_entities": message["entities"], "reply_markup": message.get("reply_markup")}
    return message


classify = [[u, tl.classify(u)] for u in URLS]
find = [[t, [link_dict(l) for l in tl.find_links(t)], [link_dict(l) for l in tl.find_links(t, mentions=False)]] for t in TEXTS]
messages = []
for t in TEXTS + [rng.choice(TEXTS) + " " + rng.choice(TEXTS) for _ in range(40)]:
    for _ in range(3):
        m = entity_message(t)
        messages.append([m, [link_dict(l) for l in tl.extract(m)]])

builder = []
for rights in ([], ["delete_messages"], ["delete_messages", "restrict_members", "delete_messages"], ["ban_users"], ["post_messages"]):
    for source in (None, "site", "src_x-1", "bad space", "x" * 65, ""):
        for channel in (False, True):
            for bot in ("my_bot", "@my_bot", " my_bot ", "no", "1bot"):
                try:
                    out = tl.add_to_group_link(bot, rights=rights, source=source, channel=channel)
                except ValueError:
                    out = None
                builder.append([bot, rights, source, channel, out])

out = {"python_package": tl.__version__, "classify": classify, "find": find, "messages": messages, "builder": builder}
path = Path(__file__).resolve().parent.parent / "test" / "vectors.json"
path.write_text(json.dumps(out, ensure_ascii=True, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"wrote {path}: {len(classify)} urls, {len(find)} texts, {len(messages)} messages, {len(builder)} builder cases")
