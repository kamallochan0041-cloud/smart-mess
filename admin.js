const router = require('express').Router();
const { pool, transaction, TIMEZONE } = require('../db');
const { verify, requireRole } = require('../auth');
const { handle, check, validDate, validMonth, validId, validAmount } = require('../util');

const admin = requireRole('admin');

// Staff scan a student's QR code. Attendance and payment happen together.
router.post('/attendance/mark', admin, handle(async (req, res) => {
  const { studentId, mealId } = verify(String(req.body.token || ''), 'meal-qr',
    'This QR code is invalid or expired. Ask the student to refresh it.');

  const result = await transaction(async (db) => {
    // FOR UPDATE locks the wallet so two scans cannot spend the same money.
    const student = (await db.query(
      `SELECT name, active, wallet_balance FROM users
       WHERE id = $1 AND role = 'student' FOR UPDATE`, [studentId])).rows[0];
    check(student?.active, 'This student account is not active', 403);

    const meal = (await db.query(
      `SELECT meal_type, price FROM meals
       WHERE id = $1 AND meal_date = (now() AT TIME ZONE $2)::date`, [mealId, TIMEZONE])).rows[0];
    check(meal, "This code is not for one of today's meals");

    const marked = (await db.query(
      `INSERT INTO attendance (student_id, meal_id) VALUES ($1, $2)
       ON CONFLICT (student_id, meal_id) DO NOTHING RETURNING id`, [studentId, mealId])).rows[0];
    check(marked, `${student.name} was already marked for this meal`, 409);

    const paid = (await db.query(
      `UPDATE users SET wallet_balance = wallet_balance - $1
       WHERE id = $2 AND wallet_balance >= $1 RETURNING wallet_balance`,
      [meal.price, studentId])).rows[0];
    check(paid, `${student.name} does not have enough balance`, 402);   // rolls back attendance

    await db.query(
      `INSERT INTO transactions (student_id, type, amount, attendance_id)
       VALUES ($1, 'meal', $2, $3)`, [studentId, meal.price, marked.id]);
    return { name: student.name, mealType: meal.meal_type, charged: meal.price, balance: paid.wallet_balance };
  });
  res.status(201).json(result);
}));

router.get('/admin/students', admin, handle(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, name, email, active, wallet_balance FROM users
     WHERE role = 'student' ORDER BY name, id`);
  res.json(rows);
}));

router.patch('/admin/students/:id', admin, handle(async (req, res) => {
  check(typeof req.body.active === 'boolean', 'active must be true or false');
  const result = await pool.query(
    `UPDATE users SET active = $1 WHERE id = $2 AND role = 'student'`,
    [req.body.active, validId(req.params.id)]);
  check(result.rowCount, 'Student not found', 404);
  res.json({ updated: true });
}));

// Records cash or UPI received at the mess office. No payment gateway.
router.post('/admin/students/:id/topup', admin, handle(async (req, res) => {
  const id = validId(req.params.id);
  const amount = validAmount(req.body.amount, 20000);
  const balance = await transaction(async (db) => {
    const updated = (await db.query(
      `UPDATE users SET wallet_balance = wallet_balance + $1
       WHERE id = $2 AND role = 'student' RETURNING wallet_balance`, [amount, id])).rows[0];
    check(updated, 'Student not found', 404);
    await db.query(
      `INSERT INTO transactions (student_id, type, amount) VALUES ($1, 'topup', $2)`, [id, amount]);
    return updated.wallet_balance;
  });
  res.status(201).json({ balance });
}));

// Meal counts and attendance for one day.
router.get('/admin/dashboard', admin, handle(async (req, res) => {
  const date = req.query.date;
  check(!date || validDate(date), 'Invalid date');
  const params = [date || null, TIMEZONE];
  const day = 'COALESCE($1::date, (now() AT TIME ZONE $2)::date)';
  const counts = await pool.query(
    `SELECT m.meal_type, COUNT(t.id)::int AS students, COALESCE(SUM(t.amount), 0) AS revenue
     FROM meals m
     LEFT JOIN attendance a ON a.meal_id = m.id
     LEFT JOIN transactions t ON t.attendance_id = a.id
     WHERE m.meal_date = ${day}
     GROUP BY m.meal_type
     ORDER BY array_position(ARRAY['breakfast','lunch','dinner'], m.meal_type)`, params);
  const attendance = await pool.query(
    `SELECT u.name, u.email, m.meal_type FROM attendance a
     JOIN users u ON u.id = a.student_id
     JOIN meals m ON m.id = a.meal_id
     WHERE m.meal_date = ${day}
     ORDER BY a.marked_at DESC`, params);
  res.json({ counts: counts.rows, attendance: attendance.rows });
}));

// Revenue for each day of a month.
router.get('/admin/report', admin, handle(async (req, res) => {
  const { month } = req.query;
  check(validMonth(month), 'Choose a month');
  const { rows } = await pool.query(
    `SELECT to_char(m.meal_date, 'YYYY-MM-DD') AS date, COUNT(*)::int AS meals, SUM(t.amount) AS revenue
     FROM transactions t
     JOIN attendance a ON a.id = t.attendance_id
     JOIN meals m ON m.id = a.meal_id
     WHERE to_char(m.meal_date, 'YYYY-MM') = $1
     GROUP BY m.meal_date ORDER BY m.meal_date`, [month]);
  res.json(rows);
}));

module.exports = router;
