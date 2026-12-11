// Replies that go to the sender address (the Gmail account) rather than EMAIL_REPLY_TO.
// Each tick reads that inbox read-only, and only messages whose subject carries an event tag
// ([EV-xx]); nothing is marked read, moved or deleted. Each is recorded once (keyed on its
// Message-ID) and processed exactly like a Resend webhook reply.
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { config, hasSmtp } from "../config";
import { getStore, type Store } from "../store";
import { processInbound, recordInbound } from "./inbound";

const TAG_RE = /\[EV-[^\]\s]+\]/i;
const MAX_PER_POLL = 40;

interface Found {
  messageId: string;
  from: string;
  subject: string;
  inReplyTo: string | null;
  body: string;
  receivedAtIso: string;
}

export async function pollGmailInbox(store: Store = getStore()): Promise<{ found: number; recorded: number } | null> {
  if (!hasSmtp()) return null;
  const me = config.smtpUser!.toLowerCase();
  const client = new ImapFlow({
    host: config.imapHost,
    port: 993,
    secure: true,
    auth: { user: config.smtpUser!, pass: config.smtpPass! },
    logger: false,
    socketTimeout: 20_000,
  });
  const found: Found[] = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      // Gmail search runs server-side, so only tagged mail is ever fetched.
      const uids = await client.search({ gmraw: "subject:EV newer_than:2d" }, { uid: true });
      const recent = (uids || []).slice(-MAX_PER_POLL);
      if (recent.length) {
        for await (const msg of client.fetch(recent, { envelope: true, source: true, internalDate: true }, { uid: true })) {
          const subject = msg.envelope?.subject ?? "";
          const from = msg.envelope?.from?.[0]?.address?.toLowerCase() ?? "";
          const messageId = msg.envelope?.messageId ?? "";
          if (!TAG_RE.test(subject) || !from || !messageId || !msg.source) continue;
          // Our own letters (a copy can land here when the host or a guest is this account).
          if (from === me && !/^\s*re\s*:/i.test(subject)) continue;
          const parsed = await simpleParser(msg.source);
          const refs = Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [];
          const date = msg.internalDate ? new Date(msg.internalDate) : new Date();
          found.push({
            messageId,
            from,
            subject,
            inReplyTo: parsed.inReplyTo ?? refs.at(-1) ?? null,
            body: parsed.text?.trim() || "(empty reply)",
            receivedAtIso: date.toISOString(),
          });
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }

  let recorded = 0;
  for (const f of found) {
    const own = await store.findMessageByRfcId(f.messageId);
    if (own) continue; // one of our own letters, or already received by another path
    const { inserted, row } = await recordInbound(
      { providerId: `gmail:${f.messageId}`, from: f.from, subject: f.subject, inReplyTo: f.inReplyTo, body: f.body, receivedAtIso: f.receivedAtIso, rfcMessageId: f.messageId },
      store,
    );
    if (!inserted) continue;
    recorded++;
    await processInbound(row.id, store).catch((e) => console.error("[gmail-inbox] processing failed; tick will retry", e));
  }
  return { found: found.length, recorded };
}
