const { Router } = require('express');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { dashboardQuery } = require('../validators/dashboard.validator');
const { getDashboard } = require('../services/dashboard.service');

const router = Router();

router.get('/', requireAuth, validate({ query: dashboardQuery }), async (req, res) => {
  res.json({ data: await getDashboard(req.valid.query) });
});

module.exports = router;
