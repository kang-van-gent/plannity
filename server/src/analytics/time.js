'use strict';

/**
 * Time helpers for analytics (spec §2: UTC instants, Asia/Bangkok display default, half-open
 * ranges [from, to)). Strapi stores datetimes as `timestamp without time zone` holding the Node
 * process's local wall time, so SQL converts columns with `at time zone PROC_TZ` first.
 */
const DEFAULT_TZ = 'Asia/Bangkok';
const PROC_TZ = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validTz(tz) {
  if (!tz || typeof tz !== 'string' || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** Offset (ms) of `tz` at instant `t`: local wall time minus UTC. */
function offsetAt(t, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(t)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** Instant of local midnight of `date` (YYYY-MM-DD) in `tz`. */
function midnight(date, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetAt(guess, tz);
  t = guess - offsetAt(t, tz); // DST edge
  return new Date(t);
}

/** Calendar date (YYYY-MM-DD) of an instant in `tz`. */
function dateIn(t, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
}

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

/** SQL text 'YYYY-MM-DD' of the reporting-zone calendar day of a stored column. Bind [PROC_TZ, tz]. */
const dayExpr = (col) => `to_char(((${col} at time zone ?) at time zone ?)::date, 'YYYY-MM-DD')`;

module.exports = { DEFAULT_TZ, PROC_TZ, DAY, DATE, validTz, midnight, dateIn, addDays, daysBetween, dayExpr };
