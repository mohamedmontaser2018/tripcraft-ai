// All persistence for the auditable agent trace lives here: creating a run,
// appending steps to it in order, and reading a run back with its full
// trace. Kept separate from the orchestrator so the orchestrator's control
// flow can be unit tested against a lightweight in-memory fake of this same
// interface (see tests/orchestrator.test.js) without needing Postgres.

async function createRun(pool, { userId, requestText, model }) {
  const { rows } = await pool.query(
    `INSERT INTO workflow_runs (user_id, request_text, status, model)
     VALUES ($1, $2, 'running', $3)
     RETURNING *`,
    [userId, requestText, model]
  );
  return rows[0];
}

async function addStep(
  pool,
  { runId, stepNumber, stepType, toolName = null, arguments: args = null, result = null, status = "success", error = null }
) {
  const { rows } = await pool.query(
    `INSERT INTO workflow_steps
       (run_id, step_number, step_type, tool_name, arguments, result, status, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [runId, stepNumber, stepType, toolName, args, result, status, error]
  );
  return rows[0];
}

async function completeRun(pool, runId, result) {
  const { rows } = await pool.query(
    `UPDATE workflow_runs
       SET status = 'completed', result = $2, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [runId, result]
  );
  return rows[0];
}

async function failRun(pool, runId, errorMessage) {
  const { rows } = await pool.query(
    `UPDATE workflow_runs
       SET status = 'failed', error = $2, updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [runId, errorMessage]
  );
  return rows[0];
}

async function getRunForUser(pool, runId, userId) {
  const { rows } = await pool.query(
    `SELECT * FROM workflow_runs WHERE id = $1 AND user_id = $2`,
    [runId, userId]
  );
  return rows[0];
}

async function getStepsForRun(pool, runId) {
  const { rows } = await pool.query(
    `SELECT * FROM workflow_steps WHERE run_id = $1 ORDER BY step_number ASC`,
    [runId]
  );
  return rows;
}

async function listRunsForUser(pool, userId) {
  const { rows } = await pool.query(
    `SELECT id, request_text, status, created_at, updated_at
       FROM workflow_runs
      WHERE user_id = $1
      ORDER BY created_at DESC`,
    [userId]
  );
  return rows;
}

module.exports = {
  createRun,
  addStep,
  completeRun,
  failRun,
  getRunForUser,
  getStepsForRun,
  listRunsForUser,
};
