// Supabase store (service role, server only). Column names match the TS row types 1:1.
// Compare-and-set is done with conditional UPDATE ... RETURNING; dedupe with unique keys.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";
import type {
  CorrectionRow,
  CostRow,
  EventRow,
  EventStatus,
  GuestRow,
  GuestState,
  MessageRow,
  MessageStatus,
  ParseRow,
  StateEventRow,
  TurnoutRow,
  UploadRow,
} from "../types";
import type { MessageFilter, Store } from "./types";

function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(`supabase: ${r.error.message}`);
  return r.data;
}

export class SupabaseStore implements Store {
  readonly kind = "supabase" as const;
  private db: SupabaseClient;

  constructor() {
    this.db = createClient(config.supabaseUrl!, config.supabaseServiceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async createEvent(e: EventRow) {
    must(await this.db.from("events").insert(e));
  }
  async getEvent(id: string) {
    return must(await this.db.from("events").select("*").eq("id", id).maybeSingle()) as EventRow | null;
  }
  async updateEvent(id: string, patch: Partial<EventRow>) {
    must(await this.db.from("events").update(patch).eq("id", id));
  }
  async claimEventStatus(id: string, from: EventStatus[], to: EventStatus, patch: Partial<EventRow> = {}) {
    const rows = must(await this.db.from("events").update({ ...patch, status: to }).eq("id", id).in("status", from).select("id"));
    return (rows ?? []).length === 1;
  }
  async listEvents(f: { createdBy?: string; status?: EventStatus[]; mode?: "live" | "demo" } = {}) {
    let q = this.db.from("events").select("*").order("created_at", { ascending: false });
    if (f.createdBy) q = q.eq("created_by", f.createdBy);
    if (f.status) q = q.in("status", f.status);
    if (f.mode) q = q.eq("mode", f.mode);
    return must(await q) as EventRow[];
  }
  async findRunningByCode(code: string) {
    return must(
      await this.db.from("events").select("*").ilike("code", code).eq("mode", "live").in("status", ["running", "closing"]).maybeSingle(),
    ) as EventRow | null;
  }
  async deleteEvent(id: string) {
    must(await this.db.from("events").delete().eq("id", id)); // cascades
  }

  async insertGuests(rows: GuestRow[]) {
    if (rows.length) must(await this.db.from("guests").insert(rows));
  }
  async listGuests(eventId: string) {
    return must(await this.db.from("guests").select("*").eq("event_id", eventId).order("roster_order")) as GuestRow[];
  }
  async getGuest(eventId: string, guestId: string) {
    return must(await this.db.from("guests").select("*").eq("event_id", eventId).eq("guest_id", guestId).maybeSingle()) as GuestRow | null;
  }
  async updateGuest(eventId: string, guestId: string, patch: Partial<GuestRow>, expectedState?: GuestState) {
    let q = this.db.from("guests").update(patch).eq("event_id", eventId).eq("guest_id", guestId);
    if (expectedState) q = q.eq("state", expectedState);
    const rows = must(await q.select("guest_id"));
    return (rows ?? []).length === 1;
  }

  async insertMessage(m: MessageRow) {
    const rows = must(
      await this.db.from("messages").upsert(m, { onConflict: "idempotency_key", ignoreDuplicates: true }).select("*"),
    ) as MessageRow[];
    if (rows && rows.length) return { inserted: true, row: rows[0] };
    const existing = must(await this.db.from("messages").select("*").eq("idempotency_key", m.idempotency_key).single()) as MessageRow;
    return { inserted: false, row: existing };
  }
  async updateMessage(id: string, patch: Partial<MessageRow>) {
    must(await this.db.from("messages").update(patch).eq("id", id));
  }
  async claimMessage(id: string, from: MessageStatus[], to: MessageStatus) {
    const rows = must(await this.db.from("messages").update({ status: to }).eq("id", id).in("status", from).select("id"));
    return (rows ?? []).length === 1;
  }
  async getMessage(id: string) {
    return must(await this.db.from("messages").select("*").eq("id", id).maybeSingle()) as MessageRow | null;
  }
  async listMessages(f: MessageFilter) {
    let q = this.db.from("messages").select("*").order("created_at", { ascending: true });
    if (f.eventId !== undefined) q = f.eventId === null ? q.is("event_id", null) : q.eq("event_id", f.eventId);
    if (f.guestId !== undefined) q = f.guestId === null ? q.is("guest_id", null) : q.eq("guest_id", f.guestId);
    if (f.direction) q = q.eq("direction", f.direction);
    if (f.status) q = q.in("status", f.status);
    if (f.kind) q = q.in("kind", f.kind);
    if (f.limit) q = q.limit(f.limit);
    return must(await q) as MessageRow[];
  }
  async findMessageByRfcId(rfcId: string) {
    return must(await this.db.from("messages").select("*").eq("rfc_message_id", rfcId).maybeSingle()) as MessageRow | null;
  }
  async countOutbound(eventId: string) {
    const r = await this.db.from("messages").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("direction", "out").eq("status", "sent");
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }

  async insertParse(p: ParseRow) {
    must(await this.db.from("parses").insert(p));
  }
  async getParse(id: string) {
    return must(await this.db.from("parses").select("*").eq("id", id).maybeSingle()) as ParseRow | null;
  }
  async findParseByHash(hash: string, promptVersion: string) {
    return must(
      await this.db.from("parses").select("*").eq("text_hash", hash).eq("prompt_version", promptVersion).eq("outcome", "parsed").limit(1).maybeSingle(),
    ) as ParseRow | null;
  }
  async listParses(eventId: string) {
    return must(await this.db.from("parses").select("*").eq("event_id", eventId).order("created_at")) as ParseRow[];
  }
  async countParsesForGuest(eventId: string, guestId: string) {
    const r = await this.db.from("parses").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("guest_id", guestId);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }

  async insertStateEvent(s: StateEventRow) {
    must(await this.db.from("state_events").insert(s));
  }
  async listStateEvents(eventId: string) {
    return must(await this.db.from("state_events").select("*").eq("event_id", eventId).order("at")) as StateEventRow[];
  }
  async insertCorrection(c: CorrectionRow) {
    must(await this.db.from("corrections").insert(c));
  }
  async listCorrections(eventId?: string) {
    let q = this.db.from("corrections").select("*").order("at");
    if (eventId) q = q.eq("event_id", eventId);
    return must(await q) as CorrectionRow[];
  }

  async insertCost(c: CostRow) {
    must(await this.db.from("cost_log").insert(c));
  }
  async listCost(f: { since?: string; eventId?: string; kind?: "llm" | "email" }) {
    let q = this.db.from("cost_log").select("*");
    if (f.since) q = q.gte("at", f.since);
    if (f.eventId) q = q.eq("event_id", f.eventId);
    if (f.kind) q = q.eq("kind", f.kind);
    return must(await q) as CostRow[];
  }
  async upsertTurnout(t: TurnoutRow) {
    must(await this.db.from("turnout").upsert(t, { onConflict: "event_id" }));
  }
  async listTurnout() {
    return must(await this.db.from("turnout").select("*")) as TurnoutRow[];
  }
  async insertUpload(u: UploadRow) {
    must(await this.db.from("uploads").insert(u));
  }
  async getSetting<T>(key: string) {
    const row = must(await this.db.from("app_settings").select("value").eq("key", key).maybeSingle()) as { value: T } | null;
    return row ? row.value : null;
  }
  async setSetting(key: string, value: unknown) {
    must(await this.db.from("app_settings").upsert({ key, value }, { onConflict: "key" }));
  }
  async purgeInboundBodies(olderThanIso: string) {
    const rows = must(
      await this.db.from("messages").update({ body: null }).eq("direction", "in").not("body", "is", null).lt("created_at", olderThanIso).select("id"),
    );
    return (rows ?? []).length;
  }
  async ping() {
    const r = await this.db.from("app_settings").select("key").limit(1);
    return !r.error;
  }
}
