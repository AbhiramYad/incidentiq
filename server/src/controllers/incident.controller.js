const incidentService = require('../services/incident.service');

async function list(req, res) {
  const { data, meta } = await incidentService.listIncidents(req.valid.query);
  res.json({ data, meta });
}

async function get(req, res) {
  res.json({ data: await incidentService.getIncidentDetails(req.valid.params.number) });
}

async function acknowledge(req, res) {
  res.json({ data: await incidentService.acknowledge(req.valid.params.number, req.user) });
}

async function resolve(req, res) {
  res.json({ data: await incidentService.resolve(req.valid.params.number, req.user, req.valid.body) });
}

async function reopen(req, res) {
  res.json({ data: await incidentService.reopen(req.valid.params.number, req.user) });
}

async function addNote(req, res) {
  res.status(201).json({ data: await incidentService.addNote(req.valid.params.number, req.user, req.valid.body) });
}

async function update(req, res) {
  res.json({ data: await incidentService.updateIncident(req.valid.params.number, req.user, req.valid.body) });
}

module.exports = { list, get, acknowledge, resolve, reopen, addNote, update };
