// Runs before any test file is loaded, so src/config/env.js sees these values.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://placeholder-replaced-by-memory-server';
process.env.JWT_SECRET = 'test-secret-that-is-definitely-at-least-32-characters';
process.env.WEBHOOK_SECRET = 'test-webhook-secret-123';
process.env.OPENROUTER_API_KEY = '';
process.env.AUTO_TRIAGE = 'false';
process.env.SIMULATOR_SPREAD_MS = '0';
