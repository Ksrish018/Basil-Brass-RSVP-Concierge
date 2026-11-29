import { describe, expect, it } from "vitest";
import type { EventView, ViewGuest } from "@/lib/client/api";
import { attentionItems, briefing, describeGuest, fmtCountdown } from "@/lib/client/describe";
import { render } from "@/lib/email/templates";

const g = (p: Partial<ViewGuest>): ViewGuest => ({
  guest_id: "G001", name: "Neha Joshi", is_vip: false, state: "INVITED", plus_ones: null, dietary: [], reminders_sent: 0,
  clarification_sent: false, flagged: false, undeliverable: false, final_status: null, final_count: null, ...p,
});

describe("concierge sentences", () => {
  it("describes a couple who are both vegetarian", () => {
    const d = describeGuest(g({ state: "ACCEPTED", plus_ones: 1, dietary: [{ who: "guest", category: "vegetarian", detail: "" }, { who: "plus_one", category: "vegetarian", detail: "" }] }), false);
    expect(d.label).toBe("Joining");
    expect(d.sentence).toBe("Joining with one guest. Both vegetarian.");
  });
  it("describes clarifying, reminded and final states", () => {
    expect(describeGuest(g({ state: "CLARIFYING" }), false).label).toBe("Confirming");
    expect(describeGuest(g({ reminders_sent: 2 }), false).sentence).toBe("Invited, with 2 gentle reminders so far.");
    expect(describeGuest(g({ final_status: "WAITLISTED" }), true).label).toBe("Reserve list");
    expect(describeGuest(g({ is_vip: true, final_status: "NO_REPLY" }), true).label).toBe("Your discretion");
    expect(describeGuest(g({ final_status: "ATTENDING", final_count: 3 }), true).sentence).toBe("3 covers confirmed.");
  });
  it("writes a briefing and flags a silent VIP", () => {
    const v = {
      event: { status: "running" }, banners: [],
      counts: { guests: 48, replied: 31, accepted: 20, seats_requested: 42, capacity: 60, declined: 5, clarifying: 2, flagged: 0, send_failed: 0, queued_replies: 0 },
      guests: [g({ is_vip: true, name: "Vikram Rao" })],
    } as unknown as EventView;
    expect(briefing(v)[0]).toBe("31 of 48 guests have replied, and we're holding 42 covers of 60.");
    expect(briefing(v)[1]).toBe("2 guests are confirming details.");
    expect(attentionItems(v)[0].title).toBe("Vikram Rao, a VIP, hasn't confirmed yet.");
  });
  it("formats the countdown", () => {
    expect(fmtCountdown(125)).toBe("2 min 05 s left");
    expect(fmtCountdown(0)).toBe("closing now");
  });
});

describe("letter-style emails keep every rule", () => {
  const event = { code: "EV-01", name: "Annual Client Dinner", close_at: null, venue_capacity: 60 };
  it("the invite asks all three questions and offers 'stop' (R1, R3)", () => {
    const r = render("invite", { event, guest: { guest_id: "G001", name: "Neha Joshi" } });
    expect(r.subject).toBe("[EV-01] You're invited: Annual Client Dinner. Will you join us?");
    expect(r.text).toContain("Dear Neha Joshi");
    expect(r.text).toMatch(/joining us \(yes or no\)/);
    expect(r.text).toMatch(/accompany you, and if so how many/);
    expect(r.text).toMatch(/dietary preferences/);
    expect(r.text).toContain('reply "stop"');
    expect(r.text).not.toContain("\\n");
  });
  it("the final report keeps the exact report text", () => {
    const r = render("final_report", { event, reportText: "G001 | ATTENDING | 2" });
    expect(r.subject).toBe("[EV-01] Final headcount");
    expect(r.text).toContain("G001 | ATTENDING | 2");
  });
});
