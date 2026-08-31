const express = require("express");
const cors = require("cors");
const { buildAuthRouter } = require("./routes/auth");
const { buildTripsRouter } = require("./routes/trips");

/**
 * Builds the Express app with its dependencies injected, so tests can pass
 * a scripted decision provider / fake tool registry instead of the real
 * OpenAI client and real OSM tools.
 */
function buildApp({ pool, getNextMessage, toolRegistry, model }) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (req, res) => res.json({ ok: true }));
  app.use("/api/auth", buildAuthRouter(pool));
  app.use("/api/trips", buildTripsRouter({ pool, getNextMessage, toolRegistry, model }));

  app.use((req, res) => res.status(404).json({ error: "Not found" }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // body-parser (and similar middleware) throw "expose"-able errors with
    // a specific status (e.g. 400 for malformed JSON) - surface those
    // as-is instead of masking every 4xx as a 500.
    if (err.expose && err.statusCode && err.statusCode < 500) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error("Unhandled error:", err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

module.exports = { buildApp };
