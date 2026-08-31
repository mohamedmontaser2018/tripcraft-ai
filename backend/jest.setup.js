// Runs once per test file, before that file's module scope executes, so
// NODE_ENV is forced to "test" (pool.js then reads TEST_DATABASE_URL, never
// the real DATABASE_URL) before any test file has a chance to require the
// db pool.
require("dotenv").config();
process.env.NODE_ENV = "test";
