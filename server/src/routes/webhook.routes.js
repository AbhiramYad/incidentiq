const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');
const { requireWebhookSecret } = require('../middleware/webhookAuth');
const controller = require('../controllers/webhook.controller');

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: { error: { message: 'Too many webhook calls, slow down.' } },
});

const router = Router();

// POST /api/webhooks/alerts — one alert object, or { alerts: [...] } (Alertmanager/Grafana style also accepted)
router.post('/alerts', webhookLimiter, requireWebhookSecret, controller.receiveAlerts);

module.exports = router;
