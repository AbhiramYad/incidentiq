const { Router } = require('express');
const mongoose = require('mongoose');
const ai = require('../services/ai.service');
const authRoutes = require('./auth.routes');
const webhookRoutes = require('./webhook.routes');
const incidentRoutes = require('./incident.routes');

const router = Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    ai: ai.isEnabled() ? { enabled: true, models: ai.modelList() } : { enabled: false },
    time: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);
router.use('/webhooks', webhookRoutes);
router.use('/incidents', incidentRoutes);

module.exports = router;
