/** Whole minutes between two dates, or null if either is missing. */
function minutesBetween(start, end) {
  if (!start || !end) return null;
  return Math.max(0, Math.round((new Date(end) - new Date(start)) / 60000));
}

/** 95 → "1h 35m", 12 → "12m". */
function formatMinutes(minutes) {
  if (minutes === null || minutes === undefined) return 'n/a';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

module.exports = { minutesBetween, formatMinutes };
