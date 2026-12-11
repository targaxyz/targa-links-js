// Compiled in CI (tsc --noEmit) to check the published types.
import type { Finding } from "targa-finding";
import {
  addToGroupLink, appLink, appLinkLabel, appLinks, appLinksWith, apps, classify, DEFAULT_FIND_OPTIONS, extract,
  findings, findingsHtml, findingsMarkdown, findingsWith, findLinks, FORMS, isDeceptive, toFinding,
  type AppLink, type FindOptions, type Form, type Link, type LinkKind,
} from "targa-links";

const links: Link[] = extract({ text: "t.me/durov", entities: [{ type: "url", offset: 0, length: 10 }] });
const kind: LinkKind = classify("t.me/durov");
const found: Link[] = findLinks("x", { mentions: false });
const url: string = addToGroupLink("my_bot", { rights: ["delete_messages"], source: "site" });

const options: FindOptions = { allow: ["example.com"], mentions: true, minConfidence: "medium" };
const all: Finding[] = [
  ...findings("x"), ...findingsWith("x", options), ...findingsMarkdown("[a](b.com)"), ...findingsHtml("<a href=x>y</a>", null),
];
const app: AppLink[] = [...appLinks("x"), ...appLinksWith("x", options)];
const one: AppLink = appLink("wa.me/1");
const handle: string | null = one.handleOrCode;
const form: Form = one.form;
const telegram: LinkKind | null = one.telegram;
const label: string = appLinkLabel(one);
const asFinding: Finding = toFinding(one);
const names: string[] = apps();
const forms: readonly Form[] = FORMS;
const deceptive: boolean = isDeceptive("paypal.com", "https://paypa1.example");
const lowest = DEFAULT_FIND_OPTIONS.minConfidence;
export { links, kind, found, url, all, app, handle, form, telegram, label, asFinding, names, forms, deceptive, lowest };
