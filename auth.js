const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { sign } = require('../auth');
const { handle, check } = require('../util');

const session = (user) => ({
  token: sign({ userId: user.id }, 'session', '8h'),
  user: { name: user.name, role: user.role },
});

router.post('/register', handle(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  check(name.length >= 2 && name.length <= 80, 'Enter your name');
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email');
  check(password.length >= 8 && Buffer.byteLength(password) <= 72, 'Password needs 8 to 72 characters');

  // The role is never taken from the request, so nobody can register as admin.
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING id, name, role`,
    [name, email, await bcrypt.hash(password, 12)]);
  check(rows[0], 'That email is already registered', 409);
  res.status(201).json(session(rows[0]));
}));

router.post('/login', handle(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  const ok = user && await bcrypt.compare(String(req.body.password || ''), user.password_hash);
  check(ok && user.active, 'Wrong email or password', 401);
  res.json(session(user));
}));

module.exports = router;
