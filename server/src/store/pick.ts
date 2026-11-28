// Pick the store from environment variables:
//   SUPABASE_URL + SUPABASE_SERVICE_KEY set  -> Supabase Postgres (runs survive restarts/redeploys)
//   otherwise                                -> in-memory (local dev; runs are lost on restart)
// The service key is a server secret: set it in Render's Environment tab or a local .env, never in git.
import type { Store } from "./store.js";
import { MemoryStore } from "./memory.js";
import { SupabaseStore } from "./supabase.js";

export async function pickStore(env = process.env): Promise<{ store: Store; kind: "supabase" | "memory" }> {
  const url = env.SUPABASE_URL?.trim(), key = env.SUPABASE_SERVICE_KEY?.trim();
  if (url && key) {
    const store = new SupabaseStore(url, key);
    await store.ping(); // crash at boot with a clear message rather than fail on the first player
    return { store, kind: "supabase" };
  }
  return { store: new MemoryStore(), kind: "memory" };
}
