const { describe, test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { useTestDb } = require('../helpers/db');
const { registerUser, client, sendAlerts, alert } = require('../helpers/api');
const { assertFieldErrors, assertStatus } = require('../helpers/assertions');
const Alert = require('../../src/models/Alert');

useTestDb();

let api;
let user;

beforeEach(async () => {
  ({ user, token: api } = await registerUser());
  api = client(api);
});

async function openIncident(overrides = {}) {
  const res = await sendAlerts(alert(overrides));
  return res.body.data.results[0].incidentNumber;
}

describe('Incident queue', () => {
  test('requires authentication', async () => {
    assertStatus(await client().get('/api/incidents'), 401);
  });

  test('lists active incidents, most severe first, with firing counts', async () => {
    await openIncident({ group: 'a', service: 'svc-a', severity: 'warning' });
    await openIncident({ group: 'b', service: 'svc-b', severity: 'critical' });
    await openIncident({ group: 'c', service: 'svc-c', severity: 'info' });

    const res = await api.get('/api/incidents');
    assertStatus(res, 200);
    assert.deepEqual(res.body.data.map((i) => i.severity), ['critical', 'warning', 'info']);
    assert.equal(res.body.data[0].firingCount, 1);
    assert.equal(res.body.data[0].key, 'INC-002');
    assert.equal(res.body.data[0].timeline, undefined); // heavy field excluded from the list
    assert.equal(res.body.meta.total, 3);
  });

  test('filters by status, severity and search (including "INC-2")', async () => {
    await openIncident({ group: 'a', service: 'billing-api', severity: 'warning' });
    await openIncident({ group: 'b', service: 'auth-service', severity: 'critical' });

    assert.equal((await api.get('/api/incidents?severity=warning')).body.data.length, 1);
    assert.equal((await api.get('/api/incidents?search=auth')).body.data[0].services[0], 'auth-service');
    assert.equal((await api.get('/api/incidents?search=INC-2')).body.data[0].number, 2);
    assert.equal((await api.get('/api/incidents?status=resolved')).body.data.length, 0);
  });

  test('treats regex characters in search as plain text', async () => {
    await openIncident();
    const res = await api.get(`/api/incidents?search=${encodeURIComponent('.*(')}`);
    assertStatus(res, 200);
    assert.equal(res.body.data.length, 0);
  });

  test('validates query parameters', async () => {
    const res = await api.get('/api/incidents?status=bogus&limit=1000&page=0');
    assertFieldErrors(res, ['status', 'limit', 'page']);
  });
});

describe('Incident details', () => {
  test('returns the incident with its alerts', async () => {
    const number = await openIncident();
    const res = await api.get(`/api/incidents/${number}`);
    assertStatus(res, 200);
    assert.equal(res.body.data.incident.number, number);
    assert.equal(res.body.data.alerts.length, 1);
    assert.equal(res.body.data.firingCount, 1);
    assert.equal(res.body.data.postMortem, null);
  });

  test('404 for unknown incidents, 400 for invalid numbers', async () => {
    assertStatus(await api.get('/api/incidents/999'), 404);
    assertFieldErrors(await api.get('/api/incidents/abc'), ['number']);
    assertFieldErrors(await api.get('/api/incidents/-1'), ['number']);
  });
});

describe('Incident lifecycle', () => {
  test('acknowledge → resolve records who did it in the timeline', async () => {
    const number = await openIncident();

    const ack = await api.post(`/api/incidents/${number}/acknowledge`);
    assertStatus(ack, 200);
    assert.equal(ack.body.data.status, 'acknowledged');
    assert.equal(ack.body.data.acknowledgedBy, user._id);
    assert.match(ack.body.data.timeline.at(-1).message, /acknowledged \(time to acknowledge/);

    const resolved = await api.post(`/api/incidents/${number}/resolve`, { resolutionNote: 'Rolled back v2.14.0' });
    assertStatus(resolved, 200);
    assert.equal(resolved.body.data.status, 'resolved');
    assert.equal(resolved.body.data.active, false);
    assert.equal(resolved.body.data.resolutionNote, 'Rolled back v2.14.0');
  });

  test('blocks invalid transitions with 409 and explains why', async () => {
    const number = await openIncident();
    await api.post(`/api/incidents/${number}/acknowledge`);

    const again = await api.post(`/api/incidents/${number}/acknowledge`);
    assertStatus(again, 409);
    assert.deepEqual(again.body.error.details.allowedFrom, ['open']);

    assertStatus(await api.post(`/api/incidents/${number}/reopen`), 409);
  });

  test('resolving requires a meaningful note', async () => {
    const number = await openIncident();
    assertFieldErrors(await api.post(`/api/incidents/${number}/resolve`, {}), ['resolutionNote']);
    assertFieldErrors(await api.post(`/api/incidents/${number}/resolve`, { resolutionNote: 'ok' }), ['resolutionNote']);
  });

  test('resolving closes alerts that are still firing', async () => {
    const number = await openIncident();
    await api.post(`/api/incidents/${number}/resolve`, { resolutionNote: 'Restarted the database' });
    const stored = await Alert.findOne();
    assert.equal(stored.status, 'resolved');
    assert.equal(stored.resolvedReason, 'incident_resolved');
  });

  test('a resolved incident can be reopened, unless the group already has an active one', async () => {
    const first = await openIncident();
    await api.post(`/api/incidents/${first}/resolve`, { resolutionNote: 'Fixed the config' });

    const reopened = await api.post(`/api/incidents/${first}/reopen`);
    assertStatus(reopened, 200);
    assert.equal(reopened.body.data.status, 'open');
    assert.equal(reopened.body.data.reopenCount, 1);

    await api.post(`/api/incidents/${first}/resolve`, { resolutionNote: 'Fixed the config again' });
    // Push the old one out of the reopen window, then a new alert opens a new incident.
    const Incident = require('../../src/models/Incident');
    await Incident.updateOne({ number: first }, { resolvedAt: new Date(Date.now() - 3 * 60 * 60 * 1000) });
    const second = await openIncident();
    assert.notEqual(second, first);

    const conflict = await api.post(`/api/incidents/${first}/reopen`);
    assertStatus(conflict, 409);
    assert.match(conflict.body.error.message, new RegExp(`#${second} is already active`));
  });

  test('two engineers acknowledging at once: exactly one wins', async () => {
    const number = await openIncident();
    const other = client((await registerUser()).token);
    const results = await Promise.all([api.post(`/api/incidents/${number}/acknowledge`), other.post(`/api/incidents/${number}/acknowledge`)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  });
});

describe('Notes and edits', () => {
  test('adds notes to the timeline', async () => {
    const number = await openIncident();
    const res = await api.post(`/api/incidents/${number}/notes`, { message: '  Checking slow query log  ' });
    assertStatus(res, 201);
    const note = res.body.data.timeline.at(-1);
    assert.equal(note.type, 'note');
    assert.equal(note.message, 'Checking slow query log');
    assert.equal(note.byName, 'Ravi Kumar');
  });

  test('rejects empty notes and unknown fields', async () => {
    const number = await openIncident();
    assertFieldErrors(await api.post(`/api/incidents/${number}/notes`, { message: '   ' }), ['message']);
    assertFieldErrors(await api.post(`/api/incidents/${number}/notes`, { message: 'hi', status: 'resolved' }), ['status']);
  });

  test('manual severity change is recorded', async () => {
    const number = await openIncident({ severity: 'warning' });
    const res = await api.patch(`/api/incidents/${number}`, { severity: 'critical' });
    assertStatus(res, 200);
    assert.equal(res.body.data.severity, 'critical');
    assert.equal(res.body.data.severityRank, 3);
    assert.match(res.body.data.timeline.at(-1).message, /from warning to critical/);
  });

  test('PATCH needs at least one field', async () => {
    const number = await openIncident();
    assertStatus(await api.patch(`/api/incidents/${number}`, {}), 400);
  });
});
