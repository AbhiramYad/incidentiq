const SEVERITIES = ['info', 'warning', 'critical'];
const SEVERITY_RANK = Object.freeze({ info: 1, warning: 2, critical: 3 });

// Monitoring tools use many different words for severity; map them to our three levels.
const ALIASES = {
  critical: ['critical', 'crit', 'high', 'page', 'p1', 'sev1', 'error', 'fatal', 'emergency', 'disaster'],
  warning: ['warning', 'warn', 'medium', 'average', 'p2', 'p3', 'sev2', 'sev3'],
  info: ['info', 'informational', 'low', 'notice', 'p4', 'p5', 'sev4', 'none'],
};

function normalizeSeverity(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return null;
  return SEVERITIES.find((level) => ALIASES[level].includes(value)) ?? null;
}

function maxSeverity(a, b) {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

module.exports = { SEVERITIES, SEVERITY_RANK, normalizeSeverity, maxSeverity };
