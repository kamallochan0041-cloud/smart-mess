CREATE TABLE IF NOT EXISTS users (
  id             SERIAL PRIMARY KEY,
  name           TEXT NOT NULL,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  wallet_balance NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (wallet_balance >= 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meals (
  id        SERIAL PRIMARY KEY,
  meal_date DATE NOT NULL,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner')),
  menu      TEXT NOT NULL,
  price     NUMERIC(10,2) NOT NULL CHECK (price > 0),
  UNIQUE (meal_date, meal_type)
);

CREATE TABLE IF NOT EXISTS attendance (
  id         SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id),
  meal_id    INTEGER NOT NULL REFERENCES meals(id),
  marked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, meal_id)          -- one charge per student per meal
);

-- A ledger: money in (topup) and money out (meal).
CREATE TABLE IF NOT EXISTS transactions (
  id            SERIAL PRIMARY KEY,
  student_id    INTEGER NOT NULL REFERENCES users(id),
  type          TEXT NOT NULL CHECK (type IN ('topup', 'meal')),
  amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  attendance_id INTEGER UNIQUE REFERENCES attendance(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
