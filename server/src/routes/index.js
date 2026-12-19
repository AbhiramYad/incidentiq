const { Router } = require('express');
const mongoose = require('mongoose');
const authRoutes = require('./auth.routes');
const webhookRoutes = require('./webhook.routes');
const incidentRoutes = require('./incident.routes');

const router = Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);
router.use('/webhooks', webhookRoutes);
router.use('/incidents', incidentRoutes);

module.exports = router;
