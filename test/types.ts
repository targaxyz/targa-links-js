// Compiled in CI (tsc --noEmit) to check the published types.
import { addToGroupLink, classify, extract, findLinks, type Link, type LinkKind } from "targa-links";

const links: Link[] = extract({ text: "t.me/durov", entities: [{ type: "url", offset: 0, length: 10 }] });
const kind: LinkKind = classify("t.me/durov");
const found: Link[] = findLinks("x", { mentions: false });
const url: string = addToGroupLink("my_bot", { rights: ["delete_messages"], source: "site" });
export { links, kind, found, url };
