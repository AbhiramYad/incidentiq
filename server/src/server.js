const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const createApp = require('./app');
const ai = require('./services/ai.service');
const { startTriageScheduler, recoverPendingTriage } = require('./services/triage.service');

async function start() {
  await connectDB(env.MONGODB_URI);
  console.log('MongoDB connected');

  if (env.AUTO_TRIAGE) {
    startTriageScheduler();
    const recovered = await recoverPendingTriage();
    if (recovered) console.log(`Re-queued triage for ${recovered} incident(s)`);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`IncidentIQ API listening on http://localhost:${env.PORT}`);
    console.log(
      ai.isEnabled()
        ? `AI triage: OpenRouter (${ai.modelList().join(' → ')})`
        : 'AI triage: disabled (no OPENROUTER_API_KEY), using rule-based fallback'
    );
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
