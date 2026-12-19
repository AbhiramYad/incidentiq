const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { formatPostMortemMarkdown } = require('../../src/services/postmortem.service');

const incident = { key: 'INC-007', title: 'QueueBacklog on email-worker', severity: 'warning' };
const basePm = {
  status: 'published',
  publishedAt: new Date('2026-12-18T10:30:00Z'),
  facts: {
    startedAt: new Date('2026-12-18T03:07:00Z'),
    timeToAcknowledgeMin: null,
    timeToResolveMin: 95,
    services: ['email-worker'],
    alertCount: 1,
    eventCount: 9,
  },
  summary: 'Email backlog grew to 48k messages.',
  impact: '',
  rootCause: 'SMTP provider throttling.',
  whatWentWell: [],
  whatWentWrong: ['No alert on consumer lag'],
  actionItems: [{ title: 'Alert on consumer lag', done: true }],
};

describe('formatPostMortemMarkdown', () => {
  test('renders facts, sections and a checklist', () => {
    const md = formatPostMortemMarkdown(incident, basePm);
    assert.match(md, /^# Post-mortem: INC-007 QueueBacklog on email-worker\n/);
    assert.match(md, /\*\*Status:\*\* Published 2026-12-18 10:30 UTC · \*\*Severity:\*\* warning/);
    assert.match(md, /\| Started \| 2026-12-18 03:07 UTC \|/);
    assert.match(md, /\| Time to acknowledge \| Not acknowledged \|/);
    assert.match(md, /\| Time to resolve \| 1h 35m \|/);
    assert.match(md, /\| Alerts \| 1 unique, 9 notifications \|/);
    assert.match(md, /- \[x\] Alert on consumer lag\n/);
  });

  test('marks empty sections instead of leaving them blank', () => {
    const md = formatPostMortemMarkdown(incident, { ...basePm, actionItems: [] });
    assert.match(md, /## Impact\n\n_Not written yet._/);
    assert.match(md, /## What went well\n\n_None recorded._/);
    assert.match(md, /## Action items\n\n_None._/);
  });
});
