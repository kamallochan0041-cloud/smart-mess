const router = require('express').Router();
const { pool, TIMEZONE } = require('../db');
const { requireRole } = require('../auth');
const { handle, check, validDate, validId, validAmount } = require('../util');

const COLUMNS = `id, to_char(meal_date, 'YYYY-MM-DD') AS date, meal_type, menu, price`;
const TYPES = ['breakfast', 'lunch', 'dinner'];

function readMeal(body) {
  const menu = String(body.menu || '').trim();
  check(validDate(body.date), 'Choose a date');
  check(TYPES.includes(body.mealType), 'Choose breakfast, lunch or dinner');
  check(menu.length >= 2 && menu.length <= 300, 'Describe the menu (2 to 300 characters)');
  return [body.date, body.mealType, menu, validAmount(body.price, 5000)];
}

// GET /api/meals?date=YYYY-MM-DD   (defaults to today)
router.get('/', requireRole('student', 'admin'), handle(async (req, res) => {
  const date = req.query.date;
  check(!date || validDate(date), 'Invalid date');
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM meals
     WHERE meal_date = COALESCE($1::date, (now() AT TIME ZONE $2)::date)
     ORDER BY array_position(ARRAY['breakfast','lunch','dinner'], meal_type)`,
    [date || null, TIMEZONE]);
  res.json(rows);
}));

router.post('/', requireRole('admin'), handle(async (req, res) => {
  const { rows } = await pool.query(
    `INSERT INTO meals (meal_date, meal_type, menu, price) VALUES ($1, $2, $3, $4)
     ON CONFLICT (meal_date, meal_type) DO NOTHING RETURNING ${COLUMNS}`,
    readMeal(req.body));
  check(rows[0], 'That meal already exists for this date. Edit it instead.', 409);
  res.status(201).json(rows[0]);
}));

// Only the menu text and price change; past charges keep their old amount.
router.put('/:id', requireRole('admin'), handle(async (req, res) => {
  const menu = String(req.body.menu || '').trim();
  check(menu.length >= 2 && menu.length <= 300, 'Describe the menu (2 to 300 characters)');
  const { rows } = await pool.query(
    `UPDATE meals SET menu = $1, price = $2 WHERE id = $3 RETURNING ${COLUMNS}`,
    [menu, validAmount(req.body.price, 5000), validId(req.params.id)]);
  check(rows[0], 'Meal not found', 404);
  res.json(rows[0]);
}));

router.delete('/:id', requireRole('admin'), handle(async (req, res) => {
  const id = validId(req.params.id);
  const used = await pool.query('SELECT 1 FROM attendance WHERE meal_id = $1 LIMIT 1', [id]);
  check(!used.rows.length, 'Students were already charged for this meal, so it cannot be deleted', 409);
  const result = await pool.query('DELETE FROM meals WHERE id = $1', [id]);
  check(result.rowCount, 'Meal not found', 404);
  res.json({ deleted: true });
}));

module.exports = router;
