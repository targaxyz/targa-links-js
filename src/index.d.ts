import type { Confidence, Finding, Reason, Span } from "targa-finding";

/** What a link points to. */
export type LinkKind =
  | "invite" | "folder" | "bot" | "mini_app" | "username" | "user"
  | "message" | "phone" | "proxy" | "telegram" | "web";

/** Where a link was found. */
export type LinkSource = "text" | "spaced" | "hidden" | "mention" | "button";

/** An admin right an add-to-group link can ask for. */
export type AdminRight =
  | "change_info" | "post_messages" | "edit_messages" | "delete_messages" | "restrict_members"
  | "invite_users" | "pin_messages" | "manage_topics" | "promote_members" | "manage_video_chats"
  | "anonymous" | "manage_chat" | "post_stories" | "edit_stories" | "delete_stories"
  | "manage_direct_messages" | "manage_tags";

export declare const KINDS: readonly LinkKind[];
export declare const SOURCES: readonly LinkSource[];
export declare const ADMIN_RIGHTS: readonly AdminRight[];

/** One link found in a message. */
export interface Link {
  /** The link as it would be opened ("https://" added when the text left it out). */
  readonly url: string;
  readonly kind: LinkKind;
  readonly source: LinkSource;
  readonly host: string;
  /** The Telegram account the link points to, if any. */
  readonly username: string | null;
  /** Invite hash, folder slug or start parameter. */
  readonly param: string | null;
  /** The words shown instead of the link (hidden links and buttons). */
  readonly label: string | null;
  /** The label itself reads as a different link. */
  readonly deceptive: boolean;
}

/** The parts of a Bot API Message this library reads (grammY and Telegraf messages fit). */
export interface MessageLike {
  text?: string;
  entities?: readonly unknown[];
  caption?: string;
  caption_entities?: readonly unknown[];
  reply_markup?: unknown;
}

/** Every link in a Telegram message: text or caption, entities, spaced-out links, inline buttons. */
export declare function extract(message: MessageLike, options?: { mentions?: boolean }): Link[];

/** Links in plain text: shown links, spaced-out Telegram links, @mentions. */
export declare function findLinks(text: string, options?: { mentions?: boolean }): Link[];

/** What a URL points to. */
export declare function classify(url: string): LinkKind;

/** The t.me/<bot>?startgroup=…&admin=… link. Throws RangeError on bad input. */
export declare function addToGroupLink(
  bot: string,
  options?: { rights?: Iterable<AdminRight>; source?: string | null; channel?: boolean },
): string;

// --- Links on any platform --------------------------------------------------

/** What a link does in the app it leads to. */
export type Form = "invite" | "profile" | "message" | "bot" | "web";

/** Every form: invite, profile, message, bot, web. */
export declare const FORMS: readonly Form[];

/** One link, with the app it leads to and what it does there. The fields of the Rust `AppLink`, in camelCase. */
export interface AppLink {
  /** The app, as data/apps.json names it ("whatsapp", "telegram", "discord", ...), or "web". */
  app: string;
  form: Form;
  /** The link as a normal absolute URL. */
  url: string;
  /** The host as a browser opens it, in lower case; for an app's own scheme (`whatsapp://`), the scheme. */
  host: string;
  /** The account, phone number, invite code or meeting number the link names, when its form has one. */
  handleOrCode: string | null;
  /** For a Telegram link: its kind, as `classify` gives it. */
  telegram: LinkKind | null;
  /** Where the link sits in the text it was found in; null from `appLink`. */
  span: Span | null;
  confidence: Confidence;
  /** How the link was written and what stands out about it. */
  reasons: Reason[];
}

/** How `findingsWith` and the others read a text. Every field is optional; the defaults are those of the Rust `FindOptions`. */
export interface FindOptions {
  /** The platform's own hosts, never reported; each covers its subdomains. "t.me" also covers telegram.me and telegram.dog. Default []. */
  allow?: Iterable<string>;
  /** Report links written in full, with a scheme. Default true. */
  plain?: boolean;
  /** Report links written without a scheme ("example.com/a"). Default true. */
  schemeless?: boolean;
  /** Report disguised links: defanged, spaced out, "dot", look-alike dots, fullwidth, invisible characters. Default true. */
  disguised?: boolean;
  /** Report @usernames as links to Telegram accounts. Default false. */
  mentions?: boolean;
  /** Leave out links below this confidence. Default "low". */
  minConfidence?: Confidence;
}

/** The defaults: everything reported except @mentions, nothing allowed. */
export declare const DEFAULT_FIND_OPTIONS: Readonly<Required<FindOptions> & { allow: readonly string[] }>;

/** Every link in plain `text`, one finding each (kind "link"), with the default options. */
export declare function findings(text: string): Finding[];
/** Every link in plain `text`, one finding each, read as `options` say. */
export declare function findingsWith(text: string, options?: FindOptions | null): Finding[];
/** Every link in Markdown `text`: link targets behind words, and the links in the rest. */
export declare function findingsMarkdown(text: string, options?: FindOptions | null): Finding[];
/** Every link in HTML `text`: the href of each `<a>`, and the links in the rest. */
export declare function findingsHtml(text: string, options?: FindOptions | null): Finding[];

/** Every link in `text` as an app link, with the default options. */
export declare function appLinks(text: string): AppLink[];
/** Every link in `text` as an app link, read as `options` say. */
export declare function appLinksWith(text: string, options?: FindOptions | null): AppLink[];
/** What one URL leads to. A URL without a scheme is read as https://. */
export declare function appLink(url: string): AppLink;
/** "whatsapp_invite", "telegram_bot", ... or "web". */
export declare function appLinkLabel(link: AppLink): string;
/** An app link as a finding: kind "link", the label of `appLinkLabel`, the URL as the value. */
export declare function toFinding(link: AppLink): Finding;
/** The apps whose links are labelled. */
export declare function apps(): string[];
/** Do the words shown for a link read as a different link than the one they lead to? */
export declare function isDeceptive(labelText: string, url: string): boolean;
