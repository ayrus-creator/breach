// API server. Local: `npm run dev` -> http://localhost:3000/play
// Production (Render): `npm run build && npm start`. Render sets PORT; we bind 0.0.0.0 so it can reach us.
import { serve } from "@hono/node-server";
import { createApp } from "./api/app.js";
import { MemoryStore } from "./store/memory.js";

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";
const app = createApp({ store: new MemoryStore() });

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`BREACH API listening on ${hostname}:${info.port}`);
  console.log(`  play:   http://localhost:${info.port}/play`);
  console.log(`  watch:  http://localhost:${info.port}/watch/<run_id>`);
  console.log(`  health: http://localhost:${info.port}/health`);
  console.log("Store: in-memory (runs are lost when the server restarts).");
});
