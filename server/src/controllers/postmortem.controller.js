const service = require('../services/postmortem.service');

async function generate(req, res) {
  const { postMortem, created, fallbackReason } = await service.generate(req.valid.params.number, req.user, req.valid.body);
  res.status(created ? 201 : 200).json({ data: postMortem, meta: { fallbackReason } });
}

async function get(req, res) {
  res.json({ data: await service.get(req.valid.params.number) });
}

async function update(req, res) {
  res.json({ data: await service.update(req.valid.params.number, req.user, req.valid.body) });
}

async function addActionItem(req, res) {
  res.status(201).json({ data: await service.addActionItem(req.valid.params.number, req.valid.body) });
}

async function updateActionItem(req, res) {
  const { number, itemId } = req.valid.params;
  res.json({ data: await service.updateActionItem(number, itemId, req.valid.body) });
}

async function removeActionItem(req, res) {
  const { number, itemId } = req.valid.params;
  res.json({ data: await service.removeActionItem(number, itemId) });
}

module.exports = { generate, get, update, addActionItem, updateActionItem, removeActionItem };
