import { providerFromEnv } from "../llm/anthropic.js";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const llm = providerFromEnv();
createApp({ dataDir: process.env.DATA_DIR ?? "data", llm }).listen(port, process.env.HOST ?? "127.0.0.1", () => {
  console.log(`SRS Creator on http://localhost:${port}  (Claude rewriting ${llm ? "enabled" : "off: set ANTHROPIC_API_KEY"})`);
});
