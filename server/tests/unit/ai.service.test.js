// Enable AI for this file only (each test file runs in its own process).
process.env.OPENROUTER_API_KEY = 'sk-or-test-key';
process.env.AI_TIMEOUT_MS = '1000';

const { describe, test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const ai = require('../../src/services/ai.service');
const { triageOutputSchema } = require('../../src/services/triage.service');

const schema = z.object({ answer: z.string() });

function fakeOpenRouter(content, { status = 200, model = 'google/gemma-4-31b-it:free' } = {}) {
  const body = status === 200 ? { model, choices: [{ message: { content } }] } : { error: { message: content } };
  return mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(body), { status }));
}

afterEach(() => mock.restoreAll());

describe('extractJson', () => {
  test('handles fenced and surrounded JSON', () => {
    assert.deepEqual(ai.extractJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(ai.extractJson('Sure! Here it is: {"a":{"b":2}} Hope that helps.'), { a: { b: 2 } });
  });

  test('throws AiError on missing or broken JSON', () => {
    assert.throws(() => ai.extractJson('no json here'), ai.AiError);
    assert.throws(() => ai.extractJson('{"a": 1,,}'), ai.AiError);
  });
});

describe('chatJson', () => {
  test('sends the configured models and returns validated data', async () => {
    const fetchMock = fakeOpenRouter('{"answer":"42"}');
    const result = await ai.chatJson({ system: 's', user: 'u', schema });
    assert.deepEqual(result.data, { answer: '42' });
    assert.equal(result.model, 'google/gemma-4-31b-it:free');

    const [url, init] = fetchMock.mock.calls[0].arguments;
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer sk-or-test-key');
    const sent = JSON.parse(init.body);
    assert.deepEqual(sent.models, ai.modelList());
    assert.equal(sent.response_format.type, 'json_object');
  });

  test('rejects output that does not match the schema', async () => {
    fakeOpenRouter('{"wrong":"shape"}');
    await assert.rejects(ai.chatJson({ system: 's', user: 'u', schema }), /failed validation/);
  });

  test('explains rate limits', async () => {
    fakeOpenRouter('Rate limit exceeded', { status: 429 });
    await assert.rejects(ai.chatJson({ system: 's', user: 'u', schema }), /429 \(free-tier rate limit reached\)/);
  });

  test('turns network errors and timeouts into AiError', async () => {
    mock.method(globalThis, 'fetch', async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    });
    await assert.rejects(ai.chatJson({ system: 's', user: 'u', schema }), /timed out after 1000 ms/);
  });

  test('empty model responses are errors', async () => {
    fakeOpenRouter('');
    await assert.rejects(ai.chatJson({ system: 's', user: 'u', schema }), /empty response/);
  });
});

describe('triage output schema', () => {
  test('clips long text, caps steps, and defaults an invalid confidence', () => {
    const out = triageOutputSchema.parse({
      summary: 'x'.repeat(2000),
      likelyCause: 'Database overloaded',
      firstSteps: Array.from({ length: 10 }, (_, i) => `Step number ${i}`),
      confidence: 'very sure',
    });
    assert.equal(out.summary.length, 600);
    assert.equal(out.firstSteps.length, 6);
    assert.equal(out.confidence, 'medium');
  });

  test('requires at least one step', () => {
    assert.throws(() => triageOutputSchema.parse({ summary: 'abc', likelyCause: 'abc', firstSteps: [] }));
  });
});
