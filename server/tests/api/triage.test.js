const { describe, test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { useTestDb } = require('../helpers/db');
const { registerUser, client, sendAlerts, alert } = require('../helpers/api');
const { assertStatus } = require('../helpers/assertions');
const ai = require('../../src/services/ai.service');

useTestDb();

let api;
beforeEach(async () => {
  api = client((await registerUser()).token);
});
afterEach(() => mock.restoreAll());

async function openDbOverload() {
  await sendAlerts({
    alerts: [
      alert({ alertname: 'HighErrorRate', service: 'checkout-api', summary: '5xx rate 12%' }),
      alert({ alertname: 'HighCPUUsage', service: 'payments-db', summary: 'CPU at 98%' }),
    ],
  });
  return 1;
}

describe('AI triage', () => {
  test('without an AI key, rule-based triage blames the cause, not the symptom', async () => {
    const number = await openDbOverload();
    const res = await api.post(`/api/incidents/${number}/triage`);
    assertStatus(res, 200);
    const triage = res.body.data.ai;
    assert.equal(triage.status, 'ready');
    assert.equal(triage.source, 'rules');
    assert.equal(triage.confidence, 'low');
    assert.match(triage.likelyCause, /CPU/);
    assert.match(triage.likelyCause, /payments-db/);
    assert.ok(triage.firstSteps.length >= 1 && triage.firstSteps.length <= 5);
    assert.equal(triage.stale, false);
  });

  test('uses the AI result when the model answers correctly', async () => {
    mock.method(ai, 'isEnabled', () => true);
    const chat = mock.method(ai, 'chatJson', async () => ({
      data: {
        summary: 'Checkout failing because payments-db is saturated.',
        likelyCause: 'Expensive reporting query on payments-db.',
        firstSteps: ['Check slow query log', 'Kill the report job'],
        confidence: 'high',
      },
      model: 'test/model:free',
      latencyMs: 1234,
    }));

    const number = await openDbOverload();
    const res = await api.post(`/api/incidents/${number}/triage`);
    const triage = res.body.data.ai;
    assert.equal(triage.source, 'ai');
    assert.equal(triage.model, 'test/model:free');
    assert.equal(triage.confidence, 'high');
    assert.match(res.body.data.timeline.at(-1).message, /AI triage ready \(test\/model:free, 1\.2s\)/);

    // The alert text reaches the model inside a delimited data block.
    const { user } = chat.mock.calls[0].arguments[0];
    assert.match(user, /<incident_data>[\s\S]*HighCPUUsage[\s\S]*<\/incident_data>/);
  });

  test('falls back to rules and records why when the AI fails', async () => {
    mock.method(ai, 'isEnabled', () => true);
    mock.method(ai, 'chatJson', async () => {
      throw new ai.AiError('OpenRouter returned 429 (free-tier rate limit reached)');
    });

    const number = await openDbOverload();
    const res = await api.post(`/api/incidents/${number}/triage`);
    const triage = res.body.data.ai;
    assert.equal(triage.source, 'rules');
    assert.match(triage.error, /429/);
    assert.match(res.body.data.timeline.at(-1).message, /AI unavailable/);
  });

  test('new alerts after triage mark the result as stale', async () => {
    const number = await openDbOverload();
    await api.post(`/api/incidents/${number}/triage`);
    await sendAlerts(alert({ alertname: 'HighLatency', service: 'checkout-api', severity: 'warning' }));
    const res = await api.get(`/api/incidents/${number}`);
    assert.equal(res.body.data.incident.ai.stale, true);
  });

  test('feedback can only be given once a result exists', async () => {
    const number = await openDbOverload();
    assertStatus(await api.post(`/api/incidents/${number}/triage/feedback`, { helpful: true }), 409);
    await api.post(`/api/incidents/${number}/triage`);
    const res = await api.post(`/api/incidents/${number}/triage/feedback`, { helpful: false });
    assertStatus(res, 200);
    assert.equal(res.body.data.ai.feedback, 'not_helpful');
    assertStatus(await api.post(`/api/incidents/${number}/triage/feedback`, { helpful: 'yes' }), 400);
  });
});
