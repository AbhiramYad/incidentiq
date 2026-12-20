const express = require('express');
const { rateLimit } = require('express-rate-limit');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const env = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

/** Builds the Express app without starting a server, so tests can use it directly. */
function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN.split(',').map((o) => o.trim()) }));
  app.use(express.json({ limit: '200kb' }));
  if (env.NODE_ENV === 'development') app.use(morgan('dev'));

  // General limit for the API. Webhooks have their own, higher limit (webhook.routes.js). Skipped in tests.
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 1000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => env.NODE_ENV === 'test' || req.path.startsWith('/webhooks/'),
    message: { error: { message: 'Too many requests. Please slow down.' } },
  });
  app.use('/api', apiLimiter, routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
