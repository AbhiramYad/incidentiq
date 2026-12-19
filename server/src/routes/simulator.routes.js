const { Router } = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const simulator = require('../services/simulator.service');

const router = Router();
router.use(requireAuth);

const keyParams = z.object({ key: z.string().trim().min(1).max(50) });

router.get('/scenarios', (_req, res) => {
  res.json({ data: simulator.listScenarios() });
});

router.post('/scenarios/:key/fire', validate({ params: keyParams }), async (req, res) => {
  res.status(202).json({ data: await simulator.fire(req.valid.params.key) });
});

router.post('/scenarios/:key/recover', validate({ params: keyParams }), async (req, res) => {
  res.json({ data: await simulator.recover(req.valid.params.key) });
});

module.exports = router;
