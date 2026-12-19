const { Router } = require('express');
const mongoose = require('mongoose');
const env = require('../config/env');
const ai = require('../services/ai.service');
const authRoutes = require('./auth.routes');
const webhookRoutes = require('./webhook.routes');
const incidentRoutes = require('./incident.routes');
const dashboardRoutes = require('./dashboard.routes');
const simulatorRoutes = require('./simulator.routes');

const router = Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    ai: ai.isEnabled() ? { enabled: true, models: ai.modelList() } : { enabled: false },
    simulator: env.ENABLE_SIMULATOR,
    time: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);
router.use('/webhooks', webhookRoutes);
router.use('/incidents', incidentRoutes);
router.use('/dashboard', dashboardRoutes);
if (env.ENABLE_SIMULATOR) router.use('/simulator', simulatorRoutes);

module.exports = router;
