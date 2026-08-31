const { Pool } = require("pg");

// Which connection string to use is decided purely by NODE_ENV so tests
// never accidentally touch the dev database and vice versa.
function connectionStringFor(env) {
  if (env === "test") {
    if (!process.env.TEST_DATABASE_URL) {
      throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
    }
    return process.env.TEST_DATABASE_URL;
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set (see .env.example)");
  }
  return process.env.DATABASE_URL;
}

let pool;
function getPool() {
  if (!pool) {
    pool = new Pool({ connectionString: connectionStringFor(process.env.NODE_ENV) });
  }
  return pool;
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

module.exports = { getPool, closePool, connectionStringFor };
