const crypto = require('crypto');
const { z } = require('./common');
const ApiError = require('../utils/ApiError');
const { SEVERITIES, normalizeSeverity } = require('../utils/severity');

const MAX_ALERTS_PER_REQUEST = 100;
const MAX_LABELS = 30;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Accepts both our simple format and the Prometheus Alertmanager / Grafana style
 * (labels.alertname, annotations.summary …) and maps them to one shape.
 */
function normalizeAlert(raw) {
  if (!isPlainObject(raw)) return raw; // let the schema report the type error
  const labels = isPlainObject(raw.labels) ? raw.labels : {};
  const annotations = isPlainObject(raw.annotations) ? raw.annotations : {};

  const stringLabels = {};
  for (const [key, value] of Object.entries(labels)) {
    if (['string', 'number', 'boolean'].includes(typeof value)) stringLabels[key] = String(value);
  }

  const rawStatus = String(raw.status ?? 'firing').trim().toLowerCase();

  return {
    alertname: raw.alertname ?? labels.alertname,
    service: raw.service ?? labels.service ?? labels.job ?? labels.app,
    severity: normalizeSeverity(raw.severity ?? labels.severity) ?? 'warning',
    status: ['resolved', 'ok', 'normal'].includes(rawStatus) ? 'resolved' : rawStatus,
    summary: raw.summary ?? annotations.summary,
    description: raw.description ?? annotations.description,
    group: raw.group ?? labels.group,
    fingerprint: raw.fingerprint,
    source: raw.source,
    labels: stringLabels,
  };
}

const optionalString = (max) => z.string().trim().max(max, `Must be at most ${max} characters`).optional();

const alertSchema = z.object({
  alertname: z.string({ error: 'alertname is required' }).trim().min(1, 'alertname is required').max(120),
  service: z.string({ error: 'service is required' }).trim().min(1, 'service is required').max(80),
  severity: z.enum(SEVERITIES),
  status: z.enum(['firing', 'resolved'], { error: 'status must be "firing" or "resolved"' }),
  summary: optionalString(500),
  description: optionalString(2000),
  group: optionalString(80),
  fingerprint: optionalString(200),
  source: optionalString(50),
  labels: z
    .record(z.string(), z.string().max(500))
    .refine((l) => Object.keys(l).length <= MAX_LABELS, `At most ${MAX_LABELS} labels allowed`),
});

/** Same service + alert name (+ instance) = same alert, unless the sender gives its own fingerprint. */
function computeFingerprint(alert) {
  if (alert.fingerprint) return alert.fingerprint;
  const basis = [alert.service, alert.alertname, alert.labels.instance ?? '']
    .map((s) => s.toLowerCase())
    .join('|');
  return crypto.createHash('sha1').update(basis).digest('hex').slice(0, 16);
}

/**
 * Validates a webhook body: either one alert object or { alerts: [...] }.
 * Returns normalised alerts (with fingerprint) or throws a 400 listing every problem.
 */
function parseWebhookBody(body) {
  if (!isPlainObject(body)) {
    throw ApiError.badRequest('Validation failed', [{ field: 'body', message: 'Expected a JSON object' }]);
  }
  const isBatch = Array.isArray(body.alerts);
  const items = isBatch ? body.alerts : [body];

  if (items.length === 0) {
    throw ApiError.badRequest('Validation failed', [{ field: 'alerts', message: 'alerts must not be empty' }]);
  }
  if (items.length > MAX_ALERTS_PER_REQUEST) {
    throw ApiError.badRequest('Validation failed', [
      { field: 'alerts', message: `At most ${MAX_ALERTS_PER_REQUEST} alerts per request` },
    ]);
  }

  const alerts = [];
  const errors = [];
  items.forEach((item, index) => {
    const result = alertSchema.safeParse(normalizeAlert(item));
    if (result.success) {
      alerts.push({ ...result.data, fingerprint: computeFingerprint(result.data) });
    } else {
      const prefix = isBatch ? `alerts.${index}.` : '';
      for (const issue of result.error.issues) {
        errors.push({ field: prefix + (issue.path.join('.') || 'alert'), message: issue.message });
      }
    }
  });

  if (errors.length > 0) throw ApiError.badRequest('Validation failed', errors);
  return alerts;
}

module.exports = { parseWebhookBody, normalizeAlert, computeFingerprint, MAX_ALERTS_PER_REQUEST };
