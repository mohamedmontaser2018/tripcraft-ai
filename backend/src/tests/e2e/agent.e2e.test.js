// REAL end-to-end tests: these make genuine OpenAI API calls (billed to the
// configured OPENAI_API_KEY) and genuine Nominatim/Overpass calls. Kept
// deliberately small - one real agent run is reused across the first two
// assertions, and a second real run proves the full HTTP stack. Run via
// `npm run test:e2e` (never part of the default `npm test`).
//
// The API key itself is read only from process.env.OPENAI_API_KEY and is
// never printed or asserted against in any test output below.
require("dotenv").config();
const request = require("supertest");
const OpenAI = require("openai");
const { runTripAgent } = require("../../agent/orchestrator");
const { createLiveDecisionProvider } = require("../../agent/decisionProvider");
const { buildDefaultToolRegistry } = require("../../agent/toolRegistry");
const { buildApp } = require("../../app");
const { setupTestDb, truncateAll, teardownTestDb, createTestUser } = require("../testDb");

const MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

let pool;
let client;
let sharedRunResult;

beforeAll(async () => {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY must be set in the environment to run e2e tests");
  }
  pool = await setupTestDb();
  await truncateAll(pool);
  client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const user = await createTestUser(pool, "e2e-user@example.com");
  // One real, modest agent run, reused by the next two tests to keep cost down.
  sharedRunResult = await runTripAgent({
    pool,
    userId: user.id,
    requestText: "1 day in Rome, Italy. I love ancient history and simple Italian food. Budget: moderate.",
    getNextMessage: createLiveDecisionProvider(client, MODEL),
    toolRegistry: buildDefaultToolRegistry(),
    model: MODEL,
    maxIterations: 8,
  });
}, 90000);

afterAll(async () => {
  await teardownTestDb();
});

describe("real OpenAI agent loop (genuine API calls - kept minimal)", () => {
  test(
    "the agent completes a real run and produces a grounded day-by-day itinerary",
    () => {
      const { run } = sharedRunResult;
      expect(run.status).toBe("completed");
      expect(run.result.destination).toBeTruthy();
      expect(Array.isArray(run.result.days)).toBe(true);
      expect(run.result.days.length).toBeGreaterThan(0);
      expect(run.result.days[0].items.length).toBeGreaterThan(0);

      // eslint-disable-next-line no-console
      console.log(
        "\n[e2e] Real agent itinerary:\n" +
          JSON.stringify({ destination: run.result.destination, meta: run.result.meta, days: run.result.days }, null, 2)
      );
    },
    60000
  );

  test(
    "the full step trace was persisted in order and shows a genuine multi-tool-call loop, not a single fixed call",
    () => {
      const { steps } = sharedRunResult;
      expect(steps.length).toBeGreaterThanOrEqual(3); // at least geocode + 1 search + final
      expect(steps.map((s) => s.step_number)).toEqual(
        Array.from({ length: steps.length }, (_, i) => i + 1)
      );
      expect(steps[0].tool_name).toBe("geocode_place");
      const toolNamesUsed = new Set(steps.map((s) => s.tool_name).filter(Boolean));
      expect(toolNamesUsed.has("search_nearby_places")).toBe(true);
      expect(steps[steps.length - 1].step_type).toBe("final");

      // eslint-disable-next-line no-console
      console.log(
        "\n[e2e] Real agent trace:\n" +
          steps.map((s) => `  #${s.step_number} ${s.step_type} ${s.tool_name || ""} (${s.status})`).join("\n")
      );
    },
    10000
  );

  test(
    "a real trip request through the actual HTTP API returns a completed run with its full trace",
    async () => {
      const app = buildApp({
        pool,
        getNextMessage: createLiveDecisionProvider(client, MODEL),
        toolRegistry: buildDefaultToolRegistry(),
        model: MODEL,
      });

      const reg = await request(app)
        .post("/api/auth/register")
        .send({ email: "e2e-http-user@example.com", password: "supersecret123" });
      expect(reg.status).toBe(201);
      const token = reg.body.token;

      const submit = await request(app)
        .post("/api/trips")
        .set("Authorization", `Bearer ${token}`)
        .send({ request_text: "Half a day in Paris, love art museums and coffee. Low budget." });
      expect(submit.status).toBe(201);
      expect(submit.body.run.status).toBe("completed");
      const tripId = submit.body.run.id;

      const stepsRes = await request(app)
        .get(`/api/trips/${tripId}/steps`)
        .set("Authorization", `Bearer ${token}`);
      expect(stepsRes.status).toBe(200);
      expect(stepsRes.body.steps.length).toBeGreaterThan(0);
      expect(stepsRes.body.run.status).toBe("completed");
    },
    60000
  );
});
