import { hasSupabase } from "../config";
import { MemoryStore } from "./memory";
import { SupabaseStore } from "./supabase";
import type { Store } from "./types";

// One instance per server process. The memory store survives hot reloads via globalThis.
const g = globalThis as unknown as { __bbStore?: Store };

export function getStore(): Store {
  if (!g.__bbStore) g.__bbStore = hasSupabase() ? new SupabaseStore() : new MemoryStore();
  return g.__bbStore;
}

/** Tests: start each case with a fresh store. */
export function setStore(s: Store) {
  g.__bbStore = s;
}

export type { Store } from "./types";
