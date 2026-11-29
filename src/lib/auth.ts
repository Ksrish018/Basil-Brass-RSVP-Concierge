// Auth: Supabase magic-link sessions. Routes receive "Authorization: Bearer <access token>".
// Without Supabase configured (local dev), a single dev user is used.
import { createClient } from "@supabase/supabase-js";
import { config, hasSupabase } from "./config";
import { HttpError } from "./engine/events";
import type { EventRow, User } from "./types";

export const DEV_USER: User = { id: "dev-user", email: "dev@localhost", isOwner: true };

export async function getUser(req: Request): Promise<User | null> {
  if (!hasSupabase()) return DEV_USER;
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || !config.supabaseAnonKey) return null;
  const client = createClient(config.supabaseUrl!, config.supabaseAnonKey, { auth: { persistSession: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user?.email) return null;
  const email = data.user.email.toLowerCase();
  return { id: data.user.id, email, isOwner: config.ownerEmails.includes(email) };
}

export async function requireUser(req: Request): Promise<User> {
  const u = await getUser(req);
  if (!u) throw new HttpError(401, "Please sign in.");
  return u;
}

export function requireOwner(u: User) {
  if (!u.isOwner) throw new HttpError(403, "Only the agency owner can do this.");
}

/** Hosts see only their own events; the owner sees all. Demo events are open by id. */
export async function canAccessEvent(req: Request, event: EventRow): Promise<boolean> {
  if (event.mode === "demo") return true;
  const u = await getUser(req);
  return !!u && (u.isOwner || u.id === event.created_by);
}
