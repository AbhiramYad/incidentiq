const { describe, test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { useTestDb } = require('../helpers/db');
const request = require('supertest');
const { app, registerUser, client, sendAlerts, alert } = require('../helpers/api');
const { assertFieldErrors, assertStatus } = require('../helpers/assertions');
const ai = require('../../src/services/ai.service');

useTestDb();

let api;
beforeEach(async () => {
  api = client((await registerUser()).token);
});
afterEach(() => mock.restoreAll());

async function resolvedIncident() {
  await sendAlerts({ alerts: [alert(), alert(), alert({ alertname: 'HighErrorRate', service: 'checkout-api' })] });
  await api.post('/api/incidents/1/acknowledge');
  await api.post('/api/incidents/1/notes', { message: 'Nightly report query doing a full scan on orders' });
  await api.post('/api/incidents/1/resolve', { resolutionNote: 'Killed the report query, added statement timeout' });
  return 1;
}

const url = (n) => `/api/incidents/${n}/postmortem`;

describe('Post-mortem generation', () => {
  test('is only possible once the incident is resolved', async () => {
    await sendAlerts(alert());
    const res = await api.post(url(1));
    assertStatus(res, 409);
    assert.match(res.body.error.message, /after the incident is resolved/);
  });

  test('template draft (no AI) uses computed facts and suggests action items', async () => {
    const n = await resolvedIncident();
    const res = await api.post(url(n));
    assertStatus(res, 201);
    const pm = res.body.data;
    assert.equal(pm.status, 'draft');
    assert.equal(pm.generatedBy, 'rules');
    assert.equal(pm.facts.alertCount, 2);
    assert.equal(pm.facts.eventCount, 3);
    assert.equal(typeof pm.facts.timeToResolveMin, 'number');
    assert.match(pm.summary, /Killed the report query/);
    assert.ok(pm.actionItems.length >= 2);
    assert.ok(pm.actionItems.every((i) => i.done === false));
  });

  test('AI draft is used when available, but facts still come from code', async () => {
    mock.method(ai, 'isEnabled', () => true);
    mock.method(ai, 'chatJson', async () => ({
      data: {
        summary: 'Checkout degraded due to a reporting query.',
        impact: 'About 12% of checkouts failed.',
        rootCause: 'Unindexed query from the nightly sales report.',
        whatWentWell: ['Fast acknowledgement'],
        whatWentWrong: ['No query timeout'],
        actionItems: ['Add index on orders.created_at', 'Add statement timeout'],
      },
      model: 'test/model:free',
      latencyMs: 2000,
    }));
    const n = await resolvedIncident();
    const pm = (await api.post(url(n))).body.data;
    assert.equal(pm.generatedBy, 'ai');
    assert.equal(pm.rootCause, 'Unindexed query from the nightly sales report.');
    assert.deepEqual(pm.actionItems.map((i) => i.title), ['Add index on orders.created_at', 'Add statement timeout']);
    assert.equal(pm.facts.eventCount, 3);
  });

  test('cannot generate twice; regenerate keeps completed action items', async () => {
    const n = await resolvedIncident();
    const first = (await api.post(url(n))).body.data;
    assertStatus(await api.post(url(n)), 409);

    await api.patch(`${url(n)}/action-items/${first.actionItems[0]._id}`, { done: true });
    const again = await api.post(url(n), { regenerate: true });
    assertStatus(again, 200);
    const done = again.body.data.actionItems.filter((i) => i.done);
    assert.equal(done.length, 1);
    assert.equal(done[0].title, first.actionItems[0].title);
  });

  test('GET returns 404 until a post-mortem exists', async () => {
    const n = await resolvedIncident();
    assertStatus(await api.get(url(n)), 404);
    await api.post(url(n));
    const res = await api.get(url(n));
    assertStatus(res, 200);
    assert.equal(res.body.data.incident.key, 'INC-001');
  });
});

describe('Editing and publishing', () => {
  test('publishing requires summary, impact and root cause', async () => {
    const n = await resolvedIncident();
    await api.post(url(n));
    const res = await api.patch(url(n), { impact: '', rootCause: '   ', status: 'published' });
    assertFieldErrors(res, ['impact', 'rootCause']);

    // The rejected request saved nothing, so the original sections are intact and publishing now works.
    const ok = await api.patch(url(n), { status: 'published' });
    assertStatus(ok, 200);
    assert.notEqual(ok.body.data.impact, '');
    assert.equal(ok.body.data.status, 'published');
  });

  test('publish and unpublish are recorded; published drafts cannot be regenerated', async () => {
    const n = await resolvedIncident();
    await api.post(url(n));
    const pub = await api.patch(url(n), { status: 'published' });
    assertStatus(pub, 200);
    assert.ok(pub.body.data.publishedAt);
    assertStatus(await api.post(url(n), { regenerate: true }), 409);

    const draft = await api.patch(url(n), { status: 'draft' });
    assert.equal(draft.body.data.publishedAt, undefined);

    const incident = (await api.get('/api/incidents/1')).body.data.incident;
    assert.ok(incident.timeline.some((t) => /published the post-mortem/.test(t.message)));
  });

  test('validates list fields and unknown keys', async () => {
    const n = await resolvedIncident();
    await api.post(url(n));
    assertFieldErrors(await api.patch(url(n), { whatWentWell: [''] }), ['whatWentWell.0']);
    assertFieldErrors(await api.patch(url(n), { facts: {} }), ['facts']);
  });
});

describe('Action items', () => {
  test('add, complete, reopen and delete', async () => {
    const n = await resolvedIncident();
    await api.post(url(n));

    const added = await api.post(`${url(n)}/action-items`, { title: 'Add index on orders', owner: 'Priya', dueDate: '2099-01-31' });
    assertStatus(added, 201);
    const item = added.body.data.actionItems.at(-1);
    assert.equal(item.owner, 'Priya');
    assert.equal(item.dueDate, '2099-01-31T00:00:00.000Z');

    const done = await api.patch(`${url(n)}/action-items/${item._id}`, { done: true });
    const doneItem = done.body.data.actionItems.find((i) => i._id === item._id);
    assert.equal(doneItem.done, true);
    assert.ok(doneItem.doneAt);

    const undone = await api.patch(`${url(n)}/action-items/${item._id}`, { done: false, owner: null });
    const undoneItem = undone.body.data.actionItems.find((i) => i._id === item._id);
    assert.equal(undoneItem.doneAt, undefined);
    assert.equal(undoneItem.owner, undefined);

    const removed = await api.delete(`${url(n)}/action-items/${item._id}`);
    assertStatus(removed, 200);
    assert.ok(!removed.body.data.actionItems.some((i) => i._id === item._id));
  });

  test('rejects past due dates, bad dates and short titles', async () => {
    const n = await resolvedIncident();
    await api.post(url(n));
    assertFieldErrors(await api.post(`${url(n)}/action-items`, { title: 'Add index', dueDate: '2020-01-01' }), ['dueDate']);
    assertFieldErrors(await api.post(`${url(n)}/action-items`, { title: 'Add index', dueDate: '31/12/2099' }), ['dueDate']);
    assertFieldErrors(await api.post(`${url(n)}/action-items`, { title: 'x' }), ['title']);
  });

  test('404 for an unknown action item, 400 for a malformed id', async () => {
    const n = await resolvedIncident();
    await api.post(url(n));
    assertStatus(await api.patch(`${url(n)}/action-items/64b7f0c2a1b2c3d4e5f60718`, { done: true }), 404);
    assertFieldErrors(await api.patch(`${url(n)}/action-items/nope`, { done: true }), ['itemId']);
  });
});

describe('Markdown export', () => {
  const exportUrl = (n) => `${url(n)}/export`;

  test('requires login', async () => {
    assertStatus(await request(app).get(exportUrl(1)), 401);
  });

  test('404 for an unknown incident, and before a post-mortem is written', async () => {
    assertStatus(await api.get(exportUrl(99)), 404);
    const n = await resolvedIncident();
    const res = await api.get(exportUrl(n));
    assertStatus(res, 404);
    assert.match(res.body.error.message, /No post-mortem yet/);
  });

  test('downloads the post-mortem as a Markdown file', async () => {
    const n = await resolvedIncident();
    const pm = (await api.post(url(n))).body.data;
    await api.patch(`${url(n)}/action-items/${pm.actionItems[0]._id}`, { done: true });
    await api.post(`${url(n)}/action-items`, { title: 'Move reports to a read replica', owner: 'Ravi', dueDate: '2099-01-31' });

    const res = await api.get(exportUrl(n));
    assertStatus(res, 200);
    assert.match(res.headers['content-type'], /^text\/markdown; charset=utf-8/);
    assert.equal(res.headers['content-disposition'], 'attachment; filename="INC-001-postmortem.md"');

    const md = res.text;
    assert.match(md, /^# Post-mortem: INC-001 /);
    assert.match(md, /\*\*Status:\*\* Draft/);
    assert.ok(md.includes(pm.summary), 'contains the summary');
    assert.match(md, /\| Time to resolve \| \S+/);
    assert.match(md, /## What went well\n\n- /);
    assert.match(md, /## What went wrong\n\n- /);
    assert.match(md, /- \[x\] /);
    assert.match(md, /- \[ \] Move reports to a read replica \(owner: Ravi, due 2099-01-31\)/);
  });
});
