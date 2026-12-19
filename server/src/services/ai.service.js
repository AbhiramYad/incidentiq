const env = require('../config/env');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

class AiError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AiError';
  }
}

function isEnabled() {
  return Boolean(env.OPENROUTER_API_KEY);
}

function modelList() {
  const fallbacks = env.AI_FALLBACK_MODELS.split(',').map((m) => m.trim()).filter(Boolean);
  return [...new Set([env.AI_MODEL, ...fallbacks])];
}

/**
 * Models sometimes wrap JSON in ```json fences or add text around it.
 * Take the outermost {...} block and parse that.
 */
function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new AiError('Model did not return JSON');
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new AiError('Model returned malformed JSON');
  }
}

/**
 * Sends a chat request to OpenRouter and returns schema-validated JSON.
 * Never trusts model output: anything that doesn't match `schema` is rejected,
 * and callers fall back to rule-based results.
 */
async function chatJson({ system, user, schema, maxTokens = 900 }) {
  if (!isEnabled()) throw new AiError('AI is disabled (no OPENROUTER_API_KEY)');

  const started = Date.now();
  let response;
  try {
    response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
        'X-Title': 'IncidentIQ',
      },
      body: JSON.stringify({
        // OpenRouter tries these in order if one is unavailable or rate limited.
        models: modelList(),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: maxTokens,
      }),
    });
  } catch (err) {
    throw new AiError(err.name === 'TimeoutError' ? `AI request timed out after ${env.AI_TIMEOUT_MS} ms` : `AI request failed: ${err.message}`);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const hint = response.status === 429 ? ' (free-tier rate limit reached)' : '';
    throw new AiError(`OpenRouter returned ${response.status}${hint}: ${text.slice(0, 150)}`);
  }

  const body = await response.json();
  const content = body?.choices?.[0]?.message?.content;
  if (!content || typeof content !== 'string') throw new AiError('AI returned an empty response');

  const parsed = schema.safeParse(extractJson(content));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new AiError(`AI output failed validation (${first.path.join('.') || 'root'}: ${first.message})`);
  }

  return { data: parsed.data, model: body.model ?? env.AI_MODEL, latencyMs: Date.now() - started };
}

module.exports = { isEnabled, chatJson, extractJson, modelList, AiError };
