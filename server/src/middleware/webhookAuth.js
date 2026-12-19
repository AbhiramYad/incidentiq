const crypto = require('crypto');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

/** Monitoring tools authenticate with a shared secret in the X-Webhook-Secret header. */
function requireWebhookSecret(req, _res, next) {
  const provided = req.get('x-webhook-secret');
  if (!provided) throw ApiError.unauthorized('Missing X-Webhook-Secret header');
  // Compare fixed-length digests in constant time (avoids timing attacks and length leaks).
  if (!crypto.timingSafeEqual(digest(provided), digest(env.WEBHOOK_SECRET))) {
    throw ApiError.unauthorized('Invalid webhook secret');
  }
  next();
}

module.exports = { requireWebhookSecret };
