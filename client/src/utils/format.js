export function formatMinutes(minutes) {
  if (minutes === null || minutes === undefined) return '—';
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function minutesSince(date, now = Date.now()) {
  return Math.max(0, (now - new Date(date).getTime()) / 60000);
}

/** "just now", "5m ago", "3h ago", "2d ago" */
export function timeAgo(date, now = Date.now()) {
  if (!date) return '';
  const mins = minutesSince(date, now);
  if (mins < 1) return 'just now';
  return `${formatMinutes(mins)} ago`;
}

export function formatDateTime(date) {
  if (!date) return '—';
  return new Date(date).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTime(date) {
  if (!date) return '';
  return new Date(date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Date → "YYYY-MM-DD" for <input type="date"> */
export function toDateInput(date) {
  if (!date) return '';
  return new Date(date).toISOString().slice(0, 10);
}

export const labelize = (value) => (value ? value.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '');
