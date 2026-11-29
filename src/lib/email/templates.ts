// Email templates (PRD 9.4). Templated, never model-drafted. Every subject starts [EV-xx] (R15).
import type { EmailKind, EventRow, GuestRow } from "../types";

const FOOTER = "\n\n— Basil & Brass Events, Pune\nReply \"stop\" at any time and we will not email you again.";
const HOST_FOOTER = "\n\n— Basil & Brass RSVP Concierge";

export interface RenderedEmail {
  subject: string;
  text: string;
}

export interface TemplateContext {
  event: Pick<EventRow, "code" | "name" | "close_at" | "venue_capacity">;
  guest?: Pick<GuestRow, "guest_id" | "name">;
  clarifyMissing?: ("attendance" | "plus_ones")[];
  reportText?: string;
  escalation?: { guest_id: string; name: string; reason: string };
  validationErrors?: string[];
}

export function subjectFor(kind: EmailKind, ctx: TemplateContext): string {
  const p = `[${ctx.event.code}]`;
  switch (kind) {
    case "invite":
      return `${p} You're invited: ${ctx.event.name}. Will you join us?`;
    case "reminder_1":
    case "reminder_2":
      return `${p} Reminder: please reply about ${ctx.event.name}`;
    case "clarify":
      return `${p} One quick question about your RSVP`;
    case "waitlist":
      return `${p} You're on the waitlist for ${ctx.event.name}`;
    case "final_report":
      return `${p} Final headcount`;
    case "escalation":
      return `${p} ESCALATION [${ctx.escalation?.guest_id ?? ""}]`;
    case "invalid_upload":
      return `${p} Upload not started: please fix the file`;
  }
}

const THREE_QUESTIONS =
  "Could you reply to this email and tell us: are you coming (yes or no), will you bring anyone (and how many), and do you or your guests have any dietary needs?";

function clarifyQuestion(missing: ("attendance" | "plus_ones")[] = ["attendance", "plus_ones"]) {
  const wantsAttendance = missing.includes("attendance");
  const wantsParty = missing.includes("plus_ones");
  if (wantsAttendance && wantsParty)
    return "are you joining us (yes or no), and how many people will come with you?";
  if (wantsAttendance) return "are you joining us (yes or no)?";
  return "how many people will come with you (0 if just you)?";
}

export function render(kind: EmailKind, ctx: TemplateContext): RenderedEmail {
  const subject = subjectFor(kind, ctx);
  const hello = ctx.guest ? `Dear ${ctx.guest.name || "guest"},\n\n` : "";
  let body: string;
  switch (kind) {
    case "invite":
      body = `${hello}You are warmly invited to ${ctx.event.name}. ${THREE_QUESTIONS}${FOOTER}`;
      break;
    case "reminder_1":
    case "reminder_2":
      body = `${hello}A gentle reminder about ${ctx.event.name}: we have not heard from you yet. ${THREE_QUESTIONS}${FOOTER}`;
      break;
    case "clarify":
      body = `${hello}Thanks for your reply. To hold the right number of seats: ${clarifyQuestion(ctx.clarifyMissing)}${FOOTER}`;
      break;
    case "waitlist":
      body = `${hello}Thank you for replying. ${ctx.event.name} is now full, so you are on the waitlist. You do not have a confirmed seat. If a seat opens up, the host will contact you directly.${FOOTER}`;
      break;
    case "final_report":
      body = `${ctx.reportText ?? ""}${HOST_FOOTER}`;
      break;
    case "escalation": {
      const e = ctx.escalation!;
      body = `VIP guest ${e.guest_id} (${e.name}) ${e.reason}. They have NOT been counted in the headcount.\n\nThis is your call: contact them directly if you want to hold a seat.${HOST_FOOTER}`;
      break;
    }
    case "invalid_upload":
      body = `Your guest list for ${ctx.event.code} was not started, and no guest has been emailed. Please fix the following and upload again:\n\n${(ctx.validationErrors ?? []).map((e) => `- ${e}`).join("\n")}${HOST_FOOTER}`;
      break;
  }
  return { subject, text: body };
}

export const SUBJECT_PREFIX_RE = /^\[[A-Za-z0-9-]+\] /;
