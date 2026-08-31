const express = require("express");
const bcrypt = require("bcryptjs");
const { signToken } = require("../middleware/auth");

function buildAuthRouter(pool) {
  const router = express.Router();

  router.post("/register", async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password || password.length < 8) {
      return res.status(400).json({ error: "email and password (min 8 chars) are required" });
    }
    try {
      const passwordHash = await bcrypt.hash(password, 10);
      const { rows } = await pool.query(
        `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at`,
        [email.toLowerCase().trim(), passwordHash]
      );
      const user = rows[0];
      return res.status(201).json({ user, token: signToken(user.id) });
    } catch (err) {
      if (err.code === "23505") {
        return res.status(409).json({ error: "An account with that email already exists" });
      }
      console.error("register error:", err);
      return res.status(500).json({ error: "Failed to register" });
    }
  });

  router.post("/login", async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "email and password are required" });
    }
    const { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [
      email.toLowerCase().trim(),
    ]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    return res.json({
      user: { id: user.id, email: user.email, created_at: user.created_at },
      token: signToken(user.id),
    });
  });

  return router;
}

module.exports = { buildAuthRouter };
