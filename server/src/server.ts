// Local server: `npm run dev` -> http://localhost:3000/play
import { serve } from "@hono/node-server";
import { createApp } from "./api/app.js";
import { MemoryStore } from "./store/memory.js";

const port = Number(process.env.PORT ?? 3000);
const app = createApp({ store: new MemoryStore() });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`BREACH API on http://localhost:${info.port}`);
  console.log(`  play:  http://localhost:${info.port}/play`);
  console.log(`  watch: http://localhost:${info.port}/watch/<run_id>`);
  console.log("Store: in-memory (runs are lost when you stop the server).");
});
