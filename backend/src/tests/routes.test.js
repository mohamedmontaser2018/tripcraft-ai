// Exercises the REST layer end-to-end (HTTP -> auth -> orchestrator -> real
// Postgres) with a scripted decision provider and fake tool registry, so it
// stays deterministic and free while still proving the wiring (JWT auth,
// route handlers, response shapes) is correct.

const request = require("supertest");
const { buildApp } = require("../app");
const { setupTestDb, truncateAll, teardownTestDb } = require("./testDb");
const { buildFakeToolRegistry, toolCallMessage } = require("./fakeToolRegistry");
const { createScriptedDecisionProvider } = require("../agent/decisionProvider");

let pool;
let app;

beforeAll(async () => {
  pool = await setupTestDb();
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-for-jwt-signing";
});
afterAll(async () => {
  await teardownTestDb();
});
beforeEach(async () => {
  await truncateAll(pool);
});

function happyPathScript() {
  return [
    toolCallMessage([{ name: "geocode_place", args: { place_name: "Rome" } }]),
    toolCallMessage([{ name: "search_nearby_places", args: { lat: 41.9, lon: 12.49, category: "historic" } }]),
    toolCallMessage([
      {
        name: "finalize_itinerary",
        args: {
          destination: "Rome",
          days: [{ day: 1, items: [{ time_of_day: "morning", place: "Fake historic Spot A", activity: "Explore" }] }],
        },
      },
    ]),
  ];
}

function buildTestApp(script) {
  return buildApp({
    pool,
    getNextMessage: createScriptedDecisionProvider(script),
    toolRegistry: buildFakeToolRegistry(),
    model: "test-model",
  });
}

describe("REST API", () => {
  test("register -> login -> submit trip -> get trip -> get steps -> list trips", async () => {
    app = buildTestApp(happyPathScript());

    const register = await request(app)
      .post("/api/auth/register")
      .send({ email: "alice@example.com", password: "supersecret123" });
    expect(register.status).toBe(201);
    const token = register.body.token;
    expect(typeof token).toBe("string");

    const submit = await request(app)
      .post("/api/trips")
      .set("Authorization", `Bearer ${token}`)
      .send({ request_text: "3 days in Rome, love history" });
    expect(submit.status).toBe(201);
    expect(submit.body.run.status).toBe("completed");
    const tripId = submit.body.run.id;
    expect(submit.body.steps.length).toBeGreaterThan(0);

    const getTrip = await request(app).get(`/api/trips/${tripId}`).set("Authorization", `Bearer ${token}`);
    expect(getTrip.status).toBe(200);
    expect(getTrip.body.run.id).toBe(tripId);

    const getSteps = await request(app)
      .get(`/api/trips/${tripId}/steps`)
      .set("Authorization", `Bearer ${token}`);
    expect(getSteps.status).toBe(200);
    expect(getSteps.body.steps.map((s) => s.step_number)).toEqual([1, 2, 3]);

    const list = await request(app).get("/api/trips").set("Authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.runs).toHaveLength(1);
  });

  test("rejects requests with no token, and a trip can't be fetched by a different user", async () => {
    app = buildTestApp(happyPathScript());

    const noToken = await request(app).get("/api/trips");
    expect(noToken.status).toBe(401);

    const aliceReg = await request(app)
      .post("/api/auth/register")
      .send({ email: "alice2@example.com", password: "supersecret123" });
    const aliceToken = aliceReg.body.token;
    const submit = await request(app)
      .post("/api/trips")
      .set("Authorization", `Bearer ${aliceToken}`)
      .send({ request_text: "trip" });
    const tripId = submit.body.run.id;

    const bobReg = await request(app)
      .post("/api/auth/register")
      .send({ email: "bob2@example.com", password: "supersecret123" });
    const bobToken = bobReg.body.token;
    const bobGet = await request(app).get(`/api/trips/${tripId}`).set("Authorization", `Bearer ${bobToken}`);
    expect(bobGet.status).toBe(404);
  });

  test("duplicate registration and bad login are rejected", async () => {
    app = buildTestApp(happyPathScript());
    await request(app).post("/api/auth/register").send({ email: "dup@example.com", password: "supersecret123" });
    const dup = await request(app)
      .post("/api/auth/register")
      .send({ email: "dup@example.com", password: "supersecret123" });
    expect(dup.status).toBe(409);

    const badLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "dup@example.com", password: "wrongpassword" });
    expect(badLogin.status).toBe(401);
  });

  test("a failed agent run is still returned to the client with its failure recorded", async () => {
    const failingScript = [{ role: "assistant", content: "giving up" }];
    app = buildTestApp(failingScript);

    const reg = await request(app)
      .post("/api/auth/register")
      .send({ email: "carol@example.com", password: "supersecret123" });
    const token = reg.body.token;

    const submit = await request(app)
      .post("/api/trips")
      .set("Authorization", `Bearer ${token}`)
      .send({ request_text: "trip" });
    expect(submit.status).toBe(201);
    expect(submit.body.run.status).toBe("failed");
    expect(submit.body.run.error).toBeTruthy();
  });
});
