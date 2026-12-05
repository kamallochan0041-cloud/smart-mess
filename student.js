const router = require('express').Router();
const QRCode = require('qrcode');
const { pool, TIMEZONE } = require('../db');
const { sign, requireRole } = require('../auth');
const { handle, check, validId, validMonth } = require('../util');

const student = requireRole('student');
const QR_SECONDS = 60;

router.get('/students/profile', student, (req, res) => {
  const { name, email, wallet_balance: balance } = req.user;
  res.json({ name, email, balance });
});

// A QR code that works for one student, one meal, for 60 seconds.
router.get('/students/qr', student, handle(async (req, res) => {
  const mealId = validId(req.query.mealId);
  const { rows } = await pool.query(
    'SELECT 1 FROM meals WHERE id = $1 AND meal_date = (now() AT TIME ZONE $2)::date',
    [mealId, TIMEZONE]);
  check(rows.length, "QR codes are only available for today's meals");
  const token = sign({ studentId: req.user.id, mealId }, 'meal-qr', QR_SECONDS);
  res.json({ token, image: await QRCode.toDataURL(token, { width: 280 }), seconds: QR_SECONDS });
}));

router.get('/attendance/history', student, handle(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT to_char(m.meal_date, 'YYYY-MM-DD') AS date, m.meal_type, m.menu, t.amount
     FROM attendance a
     JOIN meals m ON m.id = a.meal_id
     JOIN transactions t ON t.attendance_id = a.id
     WHERE a.student_id = $1
     ORDER BY a.marked_at DESC LIMIT 100`,
    [req.user.id]);
  res.json(rows);
}));

// GET /api/billing/monthly?month=YYYY-MM
router.get('/billing/monthly', student, handle(async (req, res) => {
  const { month } = req.query;
  check(validMonth(month), 'Choose a month');
  const { rows } = await pool.query(
    `SELECT to_char(m.meal_date, 'YYYY-MM-DD') AS date, m.meal_type, t.amount
     FROM transactions t
     JOIN attendance a ON a.id = t.attendance_id
     JOIN meals m ON m.id = a.meal_id
     WHERE t.student_id = $1 AND to_char(m.meal_date, 'YYYY-MM') = $2
     ORDER BY m.meal_date, a.marked_at`,
    [req.user.id, month]);
  // Add in paise (whole numbers) to avoid floating point rounding errors.
  const total = rows.reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0) / 100;
  res.json({ month, meals: rows, total });
}));

module.exports = router;
