const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { runTripAgent } = require("../agent/orchestrator");
const workflowStore = require("../db/workflowStore");

// Trip requests run the agent synchronously and return the finished run
// (including its status) in the response. A run typically takes several
// seconds (a handful of real Nominatim/Overpass calls plus a couple of
// OpenAI round-trips), which is an acceptable request/response cycle for a
// portfolio-scale app; see README for the synchronous-vs-polling tradeoff.
function buildTripsRouter({ pool, getNextMessage, toolRegistry, model }) {
  const router = express.Router();
  router.use(requireAuth);

  router.post("/", async (req, res) => {
    const { request_text } = req.body || {};
    if (!request_text || typeof request_text !== "string" || !request_text.trim()) {
      return res.status(400).json({ error: "request_text is required" });
    }
    try {
      const { run, steps } = await runTripAgent({
        pool,
        userId: req.userId,
        requestText: request_text.trim(),
        getNextMessage,
        toolRegistry,
        model,
      });
      return res.status(201).json({ run, steps });
    } catch (err) {
      console.error("trip agent run crashed:", err);
      return res.status(500).json({ error: "Agent run failed unexpectedly" });
    }
  });

  router.get("/", async (req, res) => {
    const runs = await workflowStore.listRunsForUser(pool, req.userId);
    return res.json({ runs });
  });

  router.get("/:id", async (req, res) => {
    const run = await workflowStore.getRunForUser(pool, req.params.id, req.userId);
    if (!run) return res.status(404).json({ error: "Trip not found" });
    return res.json({ run });
  });

  router.get("/:id/steps", async (req, res) => {
    const run = await workflowStore.getRunForUser(pool, req.params.id, req.userId);
    if (!run) return res.status(404).json({ error: "Trip not found" });
    const steps = await workflowStore.getStepsForRun(pool, run.id);
    return res.json({ run, steps });
  });

  return router;
}

module.exports = { buildTripsRouter };
