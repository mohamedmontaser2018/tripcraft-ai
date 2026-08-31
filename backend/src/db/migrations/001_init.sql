-- TripCraft AI schema
-- Users, and the auditable agent workflow run/step trace.

CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per agent invocation ("give me a trip plan for X").
CREATE TABLE IF NOT EXISTS workflow_runs (
    id           SERIAL PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_text TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'running'
                 CHECK (status IN ('running', 'completed', 'failed')),
    result       JSONB,
    error        TEXT,
    model        TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per step the agent took while producing that run: every tool
-- call (with its arguments and result), and the final answer. This is what
-- makes the run auditable rather than a black-box chatbot reply.
CREATE TABLE IF NOT EXISTS workflow_steps (
    id          SERIAL PRIMARY KEY,
    run_id      INTEGER NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
    step_number INTEGER NOT NULL,
    step_type   TEXT NOT NULL CHECK (step_type IN ('tool_call', 'final', 'error')),
    tool_name   TEXT,
    arguments   JSONB,
    result      JSONB,
    status      TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'error')),
    error       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (run_id, step_number)
);

CREATE INDEX IF NOT EXISTS idx_workflow_runs_user_id ON workflow_runs(user_id);
CREATE INDEX IF NOT EXISTS idx_workflow_steps_run_id ON workflow_steps(run_id);
