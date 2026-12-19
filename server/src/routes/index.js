const { Router } = require('express');
const mongoose = require('mongoose');
const authRoutes = require('./auth.routes');

const router = Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);

module.exports = router;
