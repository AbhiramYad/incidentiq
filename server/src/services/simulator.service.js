const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const { parseWebhookBody } = require('../validators/alert.validator');
const { ingestAlerts } = require('./ingestion.service');

/**
 * Demo outages. Each alert repeats `repeats` times, like a real monitoring tool
 * re-sending an alert every evaluation cycle, so the de-duplication is visible.
 */
const SCENARIOS = {
  'db-overload': {
    name: 'Database overload',
    description: 'A slow report query pins payments-db CPU and checkout starts failing.',
    group: 'checkout',
    alerts: [
      {
        alertname: 'HighCPUUsage',
        service: 'payments-db',
        severity: 'critical',
        summary: 'CPU at 98% on payments-db-primary',
        description: 'CPU above 95% for 5 minutes. Active connections 480/500. Slow query log shows a full scan on orders (reporting job).',
        labels: { instance: 'payments-db-primary', env: 'production', team: 'payments' },
        repeats: 16,
      },
      {
        alertname: 'HighErrorRate',
        service: 'checkout-api',
        severity: 'critical',
        summary: '5xx error rate 12% on POST /api/checkout',
        description: 'Error rate above 5% threshold. Top error: "database query timeout after 5000ms".',
        labels: { route: '/api/checkout', env: 'production', team: 'checkout' },
        repeats: 18,
      },
      {
        alertname: 'HighLatency',
        service: 'checkout-api',
        severity: 'warning',
        summary: 'p95 latency 2.4s (threshold 800ms)',
        description: 'Latency rising since 02:01, mostly time spent waiting on payments-db.',
        labels: { route: '/api/checkout', env: 'production', team: 'checkout' },
        repeats: 14,
      },
    ],
  },
  'bad-deploy': {
    name: 'Bad deploy',
    description: 'auth-service v2.14.0 ships with a missing config value and crash-loops.',
    group: 'auth',
    alerts: [
      {
        alertname: 'PodCrashLooping',
        service: 'auth-service',
        severity: 'critical',
        summary: 'auth-service pods in CrashLoopBackOff after rollout of v2.14.0',
        description: 'Container exits with code 1: "missing required env var JWT_PUBLIC_KEY". Rollout started 3 minutes before first crash.',
        labels: { version: 'v2.14.0', namespace: 'prod', team: 'identity' },
        repeats: 10,
      },
      {
        alertname: 'HighErrorRate',
        service: 'auth-service',
        severity: 'critical',
        summary: 'Login failures: 5xx rate 41%',
        description: 'POST /login returning 503 for most requests.',
        labels: { route: '/login', namespace: 'prod', team: 'identity' },
        repeats: 12,
      },
      {
        alertname: 'UpstreamErrors',
        service: 'api-gateway',
        severity: 'warning',
        summary: '502 Bad Gateway from auth upstream',
        description: 'Gateway cannot reach healthy auth-service instances.',
        labels: { upstream: 'auth-service', team: 'platform' },
        repeats: 9,
      },
    ],
  },
  'disk-full': {
    name: 'Disk filling up',
    description: 'Log storage runs out of disk and the ingest pipeline backs up.',
    group: 'logging',
    alerts: [
      {
        alertname: 'DiskSpaceLow',
        service: 'log-store',
        severity: 'warning',
        summary: 'Disk usage 91% on /var/lib/logs',
        description: 'Volume grew 40GB in 6 hours; debug logging was enabled on ingest-worker yesterday.',
        labels: { instance: 'log-store-2', mount: '/var/lib/logs', team: 'observability' },
        repeats: 6,
      },
      {
        alertname: 'DiskSpaceCritical',
        service: 'log-store',
        severity: 'critical',
        summary: 'Disk usage 97% on /var/lib/logs, writes may fail',
        description: 'Less than 3GB free. Write errors expected within the hour.',
        labels: { instance: 'log-store-2', mount: '/var/lib/logs', team: 'observability' },
        repeats: 5,
      },
      {
        alertname: 'ConsumerLag',
        service: 'ingest-worker',
        severity: 'warning',
        summary: 'Consumer lag 1.2M messages on topic app-logs',
        description: 'Consumers blocked on failed writes to log-store.',
        labels: { topic: 'app-logs', team: 'observability' },
        repeats: 8,
      },
    ],
  },
};

const BATCHES = 6;

function listScenarios() {
  return Object.entries(SCENARIOS).map(([key, s]) => ({
    key,
    name: s.name,
    description: s.description,
    uniqueAlerts: s.alerts.length,
    notifications: s.alerts.reduce((sum, a) => sum + a.repeats, 0),
  }));
}

function getScenario(key) {
  const scenario = SCENARIOS[key];
  if (!scenario) throw ApiError.notFound(`Unknown scenario "${key}"`);
  return scenario;
}

/** Round-robin the repeats so notifications arrive interleaved, like real traffic. */
function buildEvents(scenario) {
  const remaining = scenario.alerts.map((a) => a.repeats);
  const events = [];
  while (remaining.some((n) => n > 0)) {
    scenario.alerts.forEach((alert, i) => {
      if (remaining[i] > 0) {
        remaining[i] -= 1;
        const { repeats, ...payload } = alert;
        events.push({ ...payload, group: scenario.group, source: 'simulator', status: 'firing' });
      }
    });
  }
  return events;
}

function chunk(list, parts) {
  const size = Math.ceil(list.length / parts);
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * Fires a scenario through the SAME validation + ingestion code the webhook uses.
 * The first batch is processed before responding; the rest are spread over
 * SIMULATOR_SPREAD_MS in the background so the UI can watch them arrive.
 */
async function fire(key) {
  const scenario = getScenario(key);
  const events = buildEvents(scenario);
  const batches = env.SIMULATOR_SPREAD_MS > 0 ? chunk(events, BATCHES) : [events];

  const first = await ingestAlerts(parseWebhookBody({ alerts: batches[0] }));

  batches.slice(1).forEach((batch, i) => {
    const delay = Math.round(((i + 1) * env.SIMULATOR_SPREAD_MS) / (batches.length - 1 || 1));
    setTimeout(() => {
      ingestAlerts(parseWebhookBody({ alerts: batch })).catch((err) => console.error('Simulator batch failed:', err.message));
    }, delay).unref?.();
  });

  return {
    scenario: key,
    name: scenario.name,
    notifications: events.length,
    uniqueAlerts: scenario.alerts.length,
    deliveredNow: batches[0].length,
    spreadOverMs: batches.length > 1 ? env.SIMULATOR_SPREAD_MS : 0,
    firstBatch: first.summary,
  };
}

/** Sends "resolved" for every alert in the scenario, like monitoring seeing recovery. */
async function recover(key) {
  const scenario = getScenario(key);
  const payload = scenario.alerts.map(({ repeats, ...a }) => ({ ...a, group: scenario.group, source: 'simulator', status: 'resolved' }));
  const { summary } = await ingestAlerts(parseWebhookBody({ alerts: payload }));
  return { scenario: key, name: scenario.name, summary };
}

module.exports = { listScenarios, fire, recover, buildEvents, SCENARIOS };
