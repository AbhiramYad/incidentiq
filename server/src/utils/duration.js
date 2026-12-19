/** Minutes between two dates (fractional), or null if either is missing. */
function minutesBetween(start, end) {
  if (!start || !end) return null;
  return Math.max(0, (new Date(end) - new Date(start)) / 60000);
}

/** 0.4 → "<1m", 95 → "1h 35m", 12 → "12m". Matches the client's formatting. */
function formatMinutes(value) {
  if (value === null || value === undefined) return 'n/a';
  if (value < 1) return '<1m';
  const minutes = Math.round(value);
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

module.exports = { minutesBetween, formatMinutes };
