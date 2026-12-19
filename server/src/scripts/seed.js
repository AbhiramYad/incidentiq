/**
 * Seeds a demo account and a week of resolved incidents so the dashboard has
 * history to show. Safe by default: it refuses to add history if incidents
 * already exist, unless you pass --reset (which deletes incidents, alerts and
 * post-mortems, but never user accounts).
 *
 *   npm run seed            # demo user + history (only into an empty DB)
 *   npm run seed -- --reset # wipe incident data first, then seed
 */
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');
const Incident = require('../models/Incident');
const Alert = require('../models/Alert');
const PostMortem = require('../models/PostMortem');
const Counter = require('../models/Counter');
const { ingestAlerts } = require('../services/ingestion.service');
const { ruleBasedTriage } = require('../services/triageRules');
const { computeFacts, templatePostMortem } = require('../services/postmortem.service');
const { SCENARIOS, buildEvents } = require('../services/simulator.service');
const { parseWebhookBody } = require('../validators/alert.validator');
const { formatMinutes } = require('../utils/duration');

const DEMO = { name: 'Demo Engineer', email: 'demo@incidentiq.dev', password: 'DemoPass123' };
const MIN = 60 * 1000;

const single = (group, alert) => ({ group, alerts: [alert] });

const HISTORY = [
  { daysAgo: 6, hour: 2, source: SCENARIOS['db-overload'], ack: 4, resolve: 34, note: 'Killed the long-running sales report query and set a 30s statement timeout', pm: 'published',
    items: [['Add index on orders.created_at', 'Priya', 3], ['Move reporting queries to a read replica', 'Ravi', 10]] },
  { daysAgo: 5, hour: 14, source: SCENARIOS['bad-deploy'], ack: 2, resolve: 18, note: 'Rolled auth-service back to v2.13.4; missing JWT_PUBLIC_KEY in the new manifest', pm: 'draft',
    items: [['Validate required env vars at container start', 'Ananya', 2]] },
  { daysAgo: 4, hour: 9, source: SCENARIOS['disk-full'], ack: 11, resolve: 52, note: 'Turned off debug logging on ingest-worker and expanded the log volume by 100GB', pm: 'published',
    items: [['Add 7-day retention to log-store', 'Karan', -1]] },
  { daysAgo: 3, hour: 22, source: single('search', { alertname: 'HighMemoryUsage', service: 'search-api', severity: 'warning', summary: 'Heap at 92% on search-api-3', description: 'GC pauses above 2s', labels: { instance: 'search-api-3' }, repeats: 7 }),
    ack: 7, resolve: 25, note: 'Restarted search-api-3; heap dump shows an unbounded cache', pm: null },
  { daysAgo: 2, hour: 11, source: SCENARIOS['db-overload'], ack: 3, resolve: 21, note: 'Report job ran again before the index was added; paused the job', pm: null },
  { daysAgo: 1, hour: 16, source: single('edge', { alertname: 'CertificateExpiringSoon', service: 'api-gateway', severity: 'info', summary: 'TLS certificate for api.example.com expires in 6 days', repeats: 3 }),
    ack: 30, resolve: 90, note: 'Renewed the certificate and enabled auto-renewal', pm: null },
  { daysAgo: 1, hour: 3, source: single('notifications', { alertname: 'QueueBacklog', service: 'email-worker', severity: 'warning', summary: 'email queue backlog 48k messages', description: 'Consumer lag growing since 02:40', repeats: 9 }),
    ack: 6, resolve: 40, note: 'Scaled email-worker from 2 to 6 replicas; SMTP provider was throttling', pm: null },
];

function daysAgoAt(daysAgo, hour) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 7, 0, 0);
  return d;
}

async function seedUser() {
  const existing = await User.findOne({ email: DEMO.email });
  if (existing) return existing;
  const passwordHash = await bcrypt.hash(DEMO.password, 12);
  return User.create({ name: DEMO.name, email: DEMO.email, passwordHash });
}

async function seedIncident(spec, user) {
  const start = daysAgoAt(spec.daysAgo, spec.hour);
  const events = buildEvents(spec.source);
  const { summary } = await ingestAlerts(parseWebhookBody({ alerts: events }), start);
  const number = summary.incidents[0];

  const incident = await Incident.findOne({ number });
  const alerts = await Alert.find({ incident: incident._id });
  const ackAt = new Date(start.getTime() + spec.ack * MIN);
  const resolvedAt = new Date(start.getTime() + spec.resolve * MIN);

  incident.ai = { status: 'ready', source: 'rules', generatedAt: new Date(start.getTime() + 10 * 1000), stale: false, ...ruleBasedTriage(incident, alerts) };
  incident.timeline.push(
    { type: 'ai_triage', message: 'Rule-based triage used (AI not configured)', at: incident.ai.generatedAt },
    { type: 'acknowledged', message: `${user.name} acknowledged (time to acknowledge: ${formatMinutes(spec.ack)})`, at: ackAt, by: user._id, byName: user.name },
    { type: 'note', message: `Investigating: ${spec.note.split(';')[0]}`, at: new Date(ackAt.getTime() + 2 * MIN), by: user._id, byName: user.name },
    { type: 'resolved', message: `${user.name} resolved (time to resolve: ${formatMinutes(spec.resolve)}): ${spec.note}`, at: resolvedAt, by: user._id, byName: user.name }
  );
  Object.assign(incident, {
    status: 'resolved',
    acknowledgedAt: ackAt,
    acknowledgedBy: user._id,
    resolvedAt,
    resolvedBy: user._id,
    resolutionNote: spec.note,
  });
  await incident.save();
  await Alert.updateMany({ incident: incident._id }, { status: 'resolved', resolvedAt, resolvedReason: 'incident_resolved' });

  if (spec.pm) {
    const facts = computeFacts(incident);
    const draft = templatePostMortem(incident, alerts, facts);
    const dayMs = 24 * 60 * MIN;
    await PostMortem.create({
      incident: incident._id,
      status: spec.pm,
      ...draft,
      actionItems: [
        ...spec.items.map(([title, owner, dueInDays]) => ({ title, owner, dueDate: new Date(Date.now() + dueInDays * dayMs) })),
        ...draft.actionItems.slice(0, 1).map((title) => ({ title, done: true, doneAt: new Date(resolvedAt.getTime() + dayMs) })),
      ],
      facts,
      generatedBy: 'rules',
      createdBy: user._id,
      publishedAt: spec.pm === 'published' ? new Date(resolvedAt.getTime() + dayMs / 2) : undefined,
    });
  }
  return incident;
}

async function main() {
  const reset = process.argv.includes('--reset');
  await connectDB(env.MONGODB_URI);
  await Promise.all([User.init(), Incident.init(), Alert.init(), PostMortem.init()]);

  const user = await seedUser();
  console.log(`Demo user ready: ${DEMO.email} / ${DEMO.password}`);

  if (reset) {
    await Promise.all([Incident.deleteMany({}), Alert.deleteMany({}), PostMortem.deleteMany({}), Counter.deleteMany({})]);
    console.log('Removed existing incidents, alerts and post-mortems (--reset)');
  } else if (await Incident.exists({})) {
    console.log('Incidents already exist, so history was not added. Use "npm run seed -- --reset" to start fresh.');
    return;
  }

  for (const spec of HISTORY) {
    const incident = await seedIncident(spec, user);
    console.log(`  ${incident.key}  ${incident.title}`);
  }
  console.log(`Seeded ${HISTORY.length} resolved incidents from the last 7 days.`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => disconnectDB());
