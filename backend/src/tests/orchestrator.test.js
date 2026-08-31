// Tests the actual agent orchestration loop (looping, persisting each step
// in Postgres in order, handling failures) against a SCRIPTED decision
// provider and a FAKE (network-free) tool registry. No OpenAI call, no
// Nominatim/Overpass call - this is where the bulk of the agent's control
// flow correctness is proven, deterministically and for free.

const { runTripAgent } = require("../agent/orchestrator");
const { setupTestDb, truncateAll, teardownTestDb, createTestUser } = require("./testDb");
const { buildFakeToolRegistry, toolCallMessage } = require("./fakeToolRegistry");
const { createScriptedDecisionProvider } = require("../agent/decisionProvider");

let pool;
let user;

beforeAll(async () => {
  pool = await setupTestDb();
});
afterAll(async () => {
  await teardownTestDb();
});
beforeEach(async () => {
  await truncateAll(pool);
  user = await createTestUser(pool);
});

describe("runTripAgent orchestration loop", () => {
  test("happy path: multi-step tool use persists to workflow_steps in order and completes the run", async () => {
    const script = [
      toolCallMessage([{ name: "geocode_place", args: { place_name: "Rome" } }]),
      toolCallMessage([
        { name: "search_nearby_places", args: { lat: 41.9, lon: 12.49, category: "historic" } },
        { name: "search_nearby_places", args: { lat: 41.9, lon: 12.49, category: "restaurant" } },
      ]),
      toolCallMessage([
        {
          name: "finalize_itinerary",
          args: {
            destination: "Rome",
            summary: "History and food",
            days: [
              {
                day: 1,
                items: [
                  { time_of_day: "morning", place: "Fake historic Spot A", activity: "Explore" },
                  { time_of_day: "evening", place: "Fake restaurant Spot B", activity: "Dinner" },
                ],
              },
            ],
          },
        },
      ]),
    ];

    const { run, steps } = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "3 days in Rome, love history and food",
      getNextMessage: createScriptedDecisionProvider(script),
      toolRegistry: buildFakeToolRegistry(),
      model: "test-model",
    });

    expect(run.status).toBe("completed");
    expect(run.result.destination).toBe("Rome");
    expect(run.result.days[0].items[0].verified).toBe(true);

    // 1 geocode + 2 search + 1 final = 4 steps, strictly increasing step_number
    expect(steps).toHaveLength(4);
    expect(steps.map((s) => s.step_number)).toEqual([1, 2, 3, 4]);
    expect(steps.map((s) => s.tool_name)).toEqual([
      "geocode_place",
      "search_nearby_places",
      "search_nearby_places",
      null,
    ]);
    expect(steps.every((s) => s.status === "success")).toBe(true);
    expect(steps[3].step_type).toBe("final");
    expect(steps[0].arguments).toEqual({ place_name: "Rome" });

    // Steps really were persisted to Postgres, not just returned in memory
    const { rows: persisted } = await pool.query(
      "SELECT * FROM workflow_steps WHERE run_id = $1 ORDER BY step_number",
      [run.id]
    );
    expect(persisted).toHaveLength(4);
  });

  test("a mid-run tool failure is recorded as an error step and the run is marked failed", async () => {
    const script = [
      toolCallMessage([{ name: "geocode_place", args: { place_name: "Atlantis" } }]),
    ];

    const { run, steps } = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "trip to Atlantis",
      getNextMessage: createScriptedDecisionProvider(script),
      toolRegistry: buildFakeToolRegistry({ failGeocode: true }),
    });

    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/simulated geocoding failure/);
    expect(steps).toHaveLength(1);
    expect(steps[0].status).toBe("error");
    expect(steps[0].tool_name).toBe("geocode_place");
    expect(steps[0].error).toMatch(/simulated geocoding failure/);

    // Failure state is durable, not just returned - a later read sees it too
    const reread = await pool.query("SELECT status, error FROM workflow_runs WHERE id = $1", [run.id]);
    expect(reread.rows[0].status).toBe("failed");
  });

  test("a later tool call failing after earlier successes still leaves the earlier steps intact", async () => {
    const script = [
      toolCallMessage([{ name: "geocode_place", args: { place_name: "Rome" } }]),
      toolCallMessage([{ name: "search_nearby_places", args: { lat: 41.9, lon: 12.49, category: "museum" } }]),
    ];

    const { run, steps } = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "trip to Rome",
      getNextMessage: createScriptedDecisionProvider(script),
      toolRegistry: buildFakeToolRegistry({ failSearch: true }),
    });

    expect(run.status).toBe("failed");
    expect(steps).toHaveLength(2);
    expect(steps[0].status).toBe("success");
    expect(steps[0].tool_name).toBe("geocode_place");
    expect(steps[1].status).toBe("error");
    expect(steps[1].tool_name).toBe("search_nearby_places");
  });

  test("model stopping without calling finalize_itinerary is treated as a failed run", async () => {
    const script = [{ role: "assistant", content: "I'm not sure what to do." }];

    const { run, steps } = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "trip somewhere",
      getNextMessage: createScriptedDecisionProvider(script),
      toolRegistry: buildFakeToolRegistry(),
    });

    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/without calling finalize_itinerary/);
    expect(steps).toHaveLength(1);
    expect(steps[0].step_type).toBe("error");
  });

  test("an unknown tool name requested by the model fails the run clearly", async () => {
    const script = [toolCallMessage([{ name: "delete_all_data", args: {} }])];

    const { run, steps } = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "trip somewhere",
      getNextMessage: createScriptedDecisionProvider(script),
      toolRegistry: buildFakeToolRegistry(),
    });

    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/Unknown tool/);
    expect(steps[0].tool_name).toBe("delete_all_data");
    expect(steps[0].status).toBe("error");
  });

  test("exceeding max iterations without finalizing fails the run instead of looping forever", async () => {
    // Script always asks for another geocode - never finalizes.
    const infiniteScript = Array.from({ length: 20 }, () =>
      toolCallMessage([{ name: "geocode_place", args: { place_name: "Rome" } }])
    );

    const { run, steps } = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "trip to Rome",
      getNextMessage: createScriptedDecisionProvider(infiniteScript),
      toolRegistry: buildFakeToolRegistry(),
      maxIterations: 3,
    });

    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/exceeded max iterations/i);
    // 3 iterations, 1 geocode step each = 3 tool steps + 1 final error step
    expect(steps).toHaveLength(4);
  });

  test("each run's steps are isolated from other runs (correct run_id scoping)", async () => {
    const script = () => [
      toolCallMessage([{ name: "geocode_place", args: { place_name: "Rome" } }]),
      toolCallMessage([
        { name: "finalize_itinerary", args: { destination: "Rome", days: [{ day: 1, items: [] }] } },
      ]),
    ];

    const runA = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "trip A",
      getNextMessage: createScriptedDecisionProvider(script()),
      toolRegistry: buildFakeToolRegistry(),
    });
    const runB = await runTripAgent({
      pool,
      userId: user.id,
      requestText: "trip B",
      getNextMessage: createScriptedDecisionProvider(script()),
      toolRegistry: buildFakeToolRegistry(),
    });

    expect(runA.run.id).not.toBe(runB.run.id);
    expect(runA.steps.every((s) => s.run_id === runA.run.id)).toBe(true);
    expect(runB.steps.every((s) => s.run_id === runB.run.id)).toBe(true);
  });
});
