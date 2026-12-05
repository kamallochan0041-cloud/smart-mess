const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

// Run several queries so that they all succeed or all fail.
async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, transaction, TIMEZONE };
