const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSeverity, maxSeverity } = require('../../src/utils/severity');
const { canPerform, assertCanPerform } = require('../../src/utils/incidentStatus');
const { minutesBetween, formatMinutes } = require('../../src/utils/duration');
const escapeRegex = require('../../src/utils/escapeRegex');
const { normalizeAlert, computeFingerprint } = require('../../src/validators/alert.validator');
const { ruleBasedTriage } = require('../../src/services/triageRules');

describe('severity', () => {
  test('maps common monitoring words to our three levels', () => {
    assert.equal(normalizeSeverity('P1'), 'critical');
    assert.equal(normalizeSeverity(' HIGH '), 'critical');
    assert.equal(normalizeSeverity('warn'), 'warning');
    assert.equal(normalizeSeverity('low'), 'info');
    assert.equal(normalizeSeverity('banana'), null);
    assert.equal(normalizeSeverity(undefined), null);
  });

  test('maxSeverity picks the more severe', () => {
    assert.equal(maxSeverity('warning', 'critical'), 'critical');
    assert.equal(maxSeverity('warning', 'info'), 'warning');
  });
});

describe('incident status rules', () => {
  test('allowed and blocked transitions', () => {
    assert.equal(canPerform('acknowledge', 'open'), true);
    assert.equal(canPerform('acknowledge', 'resolved'), false);
    assert.equal(canPerform('resolve', 'acknowledged'), true);
    assert.equal(canPerform('reopen', 'open'), false);
    assert.equal(assertCanPerform('resolve', 'open'), 'resolved');
    assert.throws(() => assertCanPerform('reopen', 'acknowledged'), { statusCode: 409 });
  });
});

describe('duration helpers', () => {
  test('minutesBetween and formatMinutes', () => {
    const start = new Date('2026-01-01T02:01:00Z');
    assert.equal(minutesBetween(start, new Date('2026-01-01T02:35:00Z')), 34);
    assert.equal(minutesBetween(start, null), null);
    assert.equal(formatMinutes(34), '34m');
    assert.equal(formatMinutes(95), '1h 35m');
    assert.equal(formatMinutes(120), '2h');
    assert.equal(formatMinutes(null), 'n/a');
    assert.equal(formatMinutes(0.4), '<1m');
    assert.equal(formatMinutes(59.6), '1h');
  });
});

describe('escapeRegex', () => {
  test('makes user input literal', () => {
    assert.ok(new RegExp(escapeRegex('a.b*(c')).test('xa.b*(cx'));
    assert.ok(!new RegExp(escapeRegex('a.b')).test('axb'));
  });
});

describe('alert normalisation', () => {
  test('defaults: status firing, unknown severity → warning, non-string labels stringified', () => {
    const a = normalizeAlert({ alertname: 'X', service: 'y', severity: '???', labels: { replicas: 3, nested: { no: 1 } } });
    assert.equal(a.status, 'firing');
    assert.equal(a.severity, 'warning');
    assert.deepEqual(a.labels, { replicas: '3' });
  });

  test('"ok" and "normal" mean resolved', () => {
    assert.equal(normalizeAlert({ status: 'OK' }).status, 'resolved');
    assert.equal(normalizeAlert({ status: 'normal' }).status, 'resolved');
  });

  test('fingerprint is stable, case-insensitive, and respects a sender-provided one', () => {
    const base = { alertname: 'HighCPU', service: 'db', labels: {} };
    assert.equal(computeFingerprint(base), computeFingerprint({ ...base, alertname: 'highcpu', service: 'DB' }));
    assert.notEqual(computeFingerprint(base), computeFingerprint({ ...base, labels: { instance: 'db-2' } }));
    assert.equal(computeFingerprint({ ...base, fingerprint: 'abc123' }), 'abc123');
  });
});

describe('rule-based triage', () => {
  const incident = { alertCount: 2, eventCount: 30, services: ['checkout-api', 'payments-db'], groupKey: 'checkout' };

  test('prefers a resource cause over a symptom', () => {
    const result = ruleBasedTriage(incident, [
      { alertname: 'HighErrorRate', service: 'checkout-api', severity: 'critical', count: 20 },
      { alertname: 'HighCPUUsage', service: 'payments-db', severity: 'critical', count: 10 },
    ]);
    assert.match(result.likelyCause, /CPU/);
    assert.match(result.likelyCause, /payments-db/);
    assert.equal(result.confidence, 'low');
    assert.ok(result.firstSteps.length <= 5);
    // Steps for the likely cause are listed first
    assert.match(result.firstSteps[0], /CPU/);
  });

  test('still answers when nothing matches', () => {
    const result = ruleBasedTriage(incident, [{ alertname: 'Weird', service: 'x', severity: 'info', count: 1 }]);
    assert.match(result.likelyCause, /No known pattern/);
    assert.ok(result.firstSteps.length > 0);
  });
});
