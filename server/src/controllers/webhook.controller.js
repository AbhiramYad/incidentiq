const { parseWebhookBody } = require('../validators/alert.validator');
const ingestionService = require('../services/ingestion.service');

async function receiveAlerts(req, res) {
  const alerts = parseWebhookBody(req.body);
  const { results, summary } = await ingestionService.ingestAlerts(alerts);
  res.json({ data: { summary, results } });
}

module.exports = { receiveAlerts };
