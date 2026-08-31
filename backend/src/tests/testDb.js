// Shared helper for tests that need a real Postgres connection
// (NODE_ENV=test is forced by jest.setup.js, so this always points at
// TEST_DATABASE_URL, never the dev database).
const { getPool, closePool } = require("../db/pool");
const { migrate } = require("../db/migrate");

async function setupTestDb() {
  const pool = getPool();
  await migrate();
  return pool;
}

async function truncateAll(pool) {
  await pool.query("TRUNCATE TABLE workflow_steps, workflow_runs, users RESTART IDENTITY CASCADE");
}

async function teardownTestDb() {
  await closePool();
}

async function createTestUser(pool, email = "test@example.com") {
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id, email`,
    [email]
  );
  return rows[0];
}

module.exports = { setupTestDb, truncateAll, teardownTestDb, createTestUser };
