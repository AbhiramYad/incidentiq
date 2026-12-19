const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { useTestDb } = require('../helpers/db');
const { sendAlerts, alert } = require('../helpers/api');
const { assertStatus } = require('../helpers/assertions');
const Incident = require('../../src/models/Incident');
const Alert = require('../../src/models/Alert');

useTestDb();

describe('Webhook: authentication and validation', () => {
  test('rejects calls without or with a wrong secret', async () => {
    assertStatus(await sendAlerts(alert(), null), 401);
    assertStatus(await sendAlerts(alert(), 'wrong-secret-value'), 401);
  });

  test('reports every invalid alert in a batch, with its index', async () => {
    const res = await sendAlerts({ alerts: [alert(), { service: 'x' }, alert({ status: 'exploded' })] });
    assertStatus(res, 400);
    const fields = res.body.error.details.map((d) => d.field);
    assert.ok(fields.includes('alerts.1.alertname'));
    assert.ok(fields.includes('alerts.2.status'));
    // Nothing from a rejected batch is stored
    assert.equal(await Alert.countDocuments(), 0);
  });

  test('rejects empty and oversized batches', async () => {
    assertStatus(await sendAlerts({ alerts: [] }), 400);
    assertStatus(await sendAlerts({ alerts: Array.from({ length: 101 }, () => alert()) }), 400);
  });
});

describe('Webhook: de-duplication and grouping', () => {
  test('repeats of the same alert are counted, not duplicated', async () => {
    const res = await sendAlerts({ alerts: [alert(), alert(), alert()] });
    assertStatus(res, 200);
    assert.deepEqual(
      res.body.data.results.map((r) => r.action),
      ['created', 'deduplicated', 'deduplicated']
    );
    const alerts = await Alert.find();
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].count, 3);
    const incident = await Incident.findOne();
    assert.equal(incident.alertCount, 1);
    assert.equal(incident.eventCount, 3);
  });

  test('different alerts in the same group join one incident; severity only goes up', async () => {
    await sendAlerts(alert({ alertname: 'HighLatency', service: 'checkout-api', severity: 'warning' }));
    await sendAlerts(alert({ alertname: 'HighCPU', service: 'payments-db', severity: 'critical' }));
    const incidents = await Incident.find();
    assert.equal(incidents.length, 1);
    assert.equal(incidents[0].severity, 'critical');
    assert.deepEqual([...incidents[0].services].sort(), ['checkout-api', 'payments-db']);
    assert.ok(incidents[0].timeline.some((t) => t.type === 'severity_changed'));
  });

  test('alerts from unrelated groups open separate incidents with sequential numbers', async () => {
    await sendAlerts(alert({ group: 'checkout' }));
    await sendAlerts(alert({ alertname: 'DiskFull', service: 'log-store', group: undefined }));
    const numbers = (await Incident.find().sort({ number: 1 })).map((i) => i.number);
    assert.deepEqual(numbers, [1, 2]);
  });

  test('accepts Prometheus Alertmanager / Grafana style payloads', async () => {
    const res = await sendAlerts({
      alerts: [
        {
          status: 'firing',
          labels: { alertname: 'KubePodCrashLooping', job: 'auth-service', severity: 'P1' },
          annotations: { summary: 'Pod restarting' },
        },
      ],
    });
    assertStatus(res, 200);
    const stored = await Alert.findOne();
    assert.equal(stored.service, 'auth-service');
    assert.equal(stored.severity, 'critical'); // "P1" normalised
    assert.equal(stored.summary, 'Pod restarting');
  });

  test('concurrent deliveries of the same alert never create duplicates', async () => {
    await Promise.all(Array.from({ length: 10 }, () => sendAlerts(alert())));
    assert.equal(await Alert.countDocuments(), 1);
    assert.equal(await Incident.countDocuments(), 1);
    assert.equal((await Alert.findOne()).count, 10);
    assert.equal((await Incident.findOne()).eventCount, 10);
  });

  test('concurrent different alerts for one group still produce a single incident', async () => {
    const names = ['HighCPU', 'HighMemory', 'HighLatency', 'HighErrorRate', 'DiskSlow'];
    await Promise.all(names.map((alertname) => sendAlerts(alert({ alertname }))));
    const incidents = await Incident.find();
    assert.equal(incidents.length, 1);
    assert.equal(incidents[0].alertCount, 5);
    assert.equal(await Alert.countDocuments({ incident: incidents[0]._id }), 5);
  });
});

describe('Webhook: recovery and reopen', () => {
  test('a resolved signal marks the alert resolved but keeps the incident open', async () => {
    await sendAlerts(alert());
    const res = await sendAlerts(alert({ status: 'resolved' }));
    assert.equal(res.body.data.results[0].action, 'resolved');
    assert.equal(res.body.data.results[0].stillFiring, 0);
    assert.equal((await Alert.findOne()).status, 'resolved');
    assert.equal((await Incident.findOne()).status, 'open');
  });

  test('a resolved signal for an unknown alert is ignored', async () => {
    const res = await sendAlerts(alert({ status: 'resolved' }));
    assert.equal(res.body.data.results[0].action, 'ignored');
  });

  test('an alert firing again soon after resolution reopens the incident', async () => {
    await sendAlerts(alert());
    await Incident.updateOne({}, { status: 'resolved', active: false, resolvedAt: new Date() });
    await Alert.updateOne({}, { status: 'resolved' });

    const res = await sendAlerts(alert());
    assert.equal(res.body.data.results[0].action, 'reopened');
    const incident = await Incident.findOne();
    assert.equal(incident.status, 'open');
    assert.equal(incident.reopenCount, 1);
    assert.equal(await Incident.countDocuments(), 1);
  });

  test('after the reopen window, the same alert opens a new incident', async () => {
    await sendAlerts(alert());
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await Incident.updateOne({}, { status: 'resolved', active: false, resolvedAt: twoHoursAgo });
    await Alert.updateOne({}, { status: 'resolved' });

    const res = await sendAlerts(alert());
    assert.equal(res.body.data.results[0].action, 'created');
    assert.equal(await Incident.countDocuments(), 2);
  });
});
