const { describe, test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { useTestDb } = require('../helpers/db');
const { registerUser, client } = require('../helpers/api');
const { assertFieldErrors, assertStatus } = require('../helpers/assertions');
const Alert = require('../../src/models/Alert');
const Incident = require('../../src/models/Incident');

useTestDb();

let api;
beforeEach(async () => {
  api = client((await registerUser()).token);
});

describe('Outage simulator', () => {
  test('lists scenarios', async () => {
    const res = await api.get('/api/simulator/scenarios');
    assertStatus(res, 200);
    const keys = res.body.data.map((s) => s.key);
    assert.deepEqual(keys, ['db-overload', 'bad-deploy', 'disk-full']);
    assert.equal(res.body.data[0].notifications, 48);
  });

  test('firing a scenario goes through the real ingestion pipeline', async () => {
    const res = await api.post('/api/simulator/scenarios/db-overload/fire');
    assertStatus(res, 202);
    assert.equal(res.body.data.notifications, 48);
    // SIMULATOR_SPREAD_MS=0 in tests, so everything is delivered immediately.
    assert.equal(res.body.data.firstBatch.received, 48);
    assert.equal(res.body.data.firstBatch.created, 1);
    assert.equal(res.body.data.firstBatch.deduplicated, 45);
    assert.equal(await Incident.countDocuments(), 1);
    assert.equal(await Alert.countDocuments(), 3);
  });

  test('recover sends resolved signals for the scenario alerts', async () => {
    await api.post('/api/simulator/scenarios/bad-deploy/fire');
    const res = await api.post('/api/simulator/scenarios/bad-deploy/recover');
    assertStatus(res, 200);
    assert.equal(res.body.data.summary.resolved, 3);
    assert.equal(await Alert.countDocuments({ status: 'firing' }), 0);
  });

  test('unknown scenario → 404, and auth is required', async () => {
    assertStatus(await api.post('/api/simulator/scenarios/meteor-strike/fire'), 404);
    assertStatus(await client().post('/api/simulator/scenarios/db-overload/fire'), 401);
  });
});

describe('Dashboard', () => {
  test('computes noise reduction, MTTA/MTTR and open action items', async () => {
    await api.post('/api/simulator/scenarios/db-overload/fire');
    await api.post('/api/simulator/scenarios/disk-full/fire');

    // Make the timings deterministic: triggered 30 min ago, acked after 5, resolved after 30.
    const t0 = new Date(Date.now() - 30 * 60 * 1000);
    await Incident.updateOne({ number: 1 }, { triggeredAt: t0 });
    await api.post('/api/incidents/1/acknowledge');
    await Incident.updateOne({ number: 1 }, { acknowledgedAt: new Date(t0.getTime() + 5 * 60 * 1000) });
    await api.post('/api/incidents/1/resolve', { resolutionNote: 'Killed the slow query' });
    await api.post('/api/incidents/1/postmortem');

    const res = await api.get('/api/dashboard?days=7&tz=Asia/Kolkata');
    assertStatus(res, 200);
    const d = res.body.data;
    assert.equal(d.activeIncidents, 1);
    assert.deepEqual(d.byStatus, { open: 1, acknowledged: 0, resolved: 1 });
    assert.equal(d.mttaMinutes, 5);
    assert.equal(d.mttrMinutes, 30);
    assert.equal(d.noise.notifications, 48 + 19);
    assert.equal(d.noise.incidents, 2);
    assert.equal(d.noise.reductionPercent, Math.round((1 - 2 / 67) * 100));
    assert.equal(d.perDay.length, 7);
    assert.equal(d.perDay.reduce((sum, day) => sum + day.total, 0), 2);
    assert.equal(d.noisyAlerts[0].alertname, 'HighErrorRate');
    assert.ok(d.actionItems.open >= 2);
    assert.equal(d.actionItems.items[0].incidentNumber, 1);
  });

  test('works with an empty database', async () => {
    const res = await api.get('/api/dashboard');
    assertStatus(res, 200);
    assert.equal(res.body.data.mttaMinutes, null);
    assert.equal(res.body.data.noise.reductionPercent, null);
  });

  test('validates days and time zone', async () => {
    assertFieldErrors(await api.get('/api/dashboard?days=0&tz=Mars/Olympus'), ['days', 'tz']);
  });
});
