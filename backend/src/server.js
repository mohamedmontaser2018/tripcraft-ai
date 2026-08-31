require("dotenv").config();
const OpenAI = require("openai");
const { buildApp } = require("./app");
const { getPool } = require("./db/pool");
const { createLiveDecisionProvider } = require("./agent/decisionProvider");
const { buildDefaultToolRegistry } = require("./agent/toolRegistry");

if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is not set. Copy .env.example to .env and fill it in.");
  process.exit(1);
}
if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET is not set. Copy .env.example to .env and fill it in.");
  process.exit(1);
}

const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const pool = getPool();

const app = buildApp({
  pool,
  getNextMessage: createLiveDecisionProvider(client, model),
  toolRegistry: buildDefaultToolRegistry(),
  model,
});

const port = process.env.PORT || 4000;
app.listen(port, () => {
  console.log(`TripCraft AI backend listening on port ${port} (model: ${model})`);
});
