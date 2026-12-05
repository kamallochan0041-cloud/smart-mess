class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Express 4 does not catch errors from async functions, so wrap them.
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function check(condition, message, status = 400) {
  if (!condition) throw new HttpError(status, message);
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

const validMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '');

function validId(value) {
  const id = Number(value);
  check(Number.isInteger(id) && id > 0 && id < 2147483647, 'Invalid id');
  return id;
}

// Money: positive, at most two decimal places, within a sensible limit.
function validAmount(value, max = 100000) {
  const text = String(value);
  check(/^\d+(\.\d{1,2})?$/.test(text) && Number(text) > 0 && Number(text) <= max,
    `Enter an amount between 0.01 and ${max}`);
  return text;
}

module.exports = { HttpError, handle, check, validDate, validMonth, validId, validAmount };
