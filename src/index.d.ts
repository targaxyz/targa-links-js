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
