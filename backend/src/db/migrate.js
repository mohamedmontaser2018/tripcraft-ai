// Tiny hand-rolled migration runner: just runs every .sql file in
// db/migrations in filename order, idempotently (statements use IF NOT
// EXISTS). Good enough for a project this size without pulling in a
// migration framework dependency.
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { getPool, closePool } = require("./pool");

async function migrate() {
  const dir = path.join(__dirname, "migrations");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const pool = getPool();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    console.log(`Running migration: ${file}`);
    await pool.query(sql);
  }
  console.log(`Applied ${files.length} migration file(s).`);
}

if (require.main === module) {
  migrate()
    .then(() => closePool())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Migration failed:", err);
      process.exit(1);
    });
}

module.exports = { migrate };
