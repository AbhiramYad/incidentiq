const Incident = require('../models/Incident');
const Alert = require('../models/Alert');
const PostMortem = require('../models/PostMortem');
const ApiError = require('../utils/ApiError');
const escapeRegex = require('../utils/escapeRegex');
const { paginationMeta } = require('../utils/pagination');
const { assertCanPerform } = require('../utils/incidentStatus');
const { SEVERITY_RANK } = require('../utils/severity');
const { minutesBetween, formatMinutes } = require('../utils/duration');

const actor = (user) => ({ by: user._id, byName: user.name });

async function findByNumber(number) {
  const incident = await Incident.findOne({ number });
  if (!incident) throw ApiError.notFound(`Incident #${number} not found`);
  return incident;
}

function buildListFilter({ status, severity, search }) {
  const filter = {};
  if (status === 'active') filter.active = true;
  else if (status !== 'all') filter.status = status;
  if (severity) filter.severity = severity;

  if (search) {
    const number = /^(?:inc-?)?(\d+)$/i.exec(search);
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: rx }, { services: rx }, { groupKey: rx }];
    if (number) filter.$or.push({ number: Number(number[1]) });
  }
  return filter;
}

async function listIncidents({ page, limit, status, severity, search }) {
  const filter = buildListFilter({ status, severity, search });
  // Queue order: most severe first, then newest. Resolved list: most recently resolved first.
  const sort = status === 'resolved' ? { resolvedAt: -1, _id: -1 } : { active: -1, severityRank: -1, triggeredAt: -1, _id: -1 };

  const [items, total] = await Promise.all([
    Incident.find(filter).select('-timeline').sort(sort).skip((page - 1) * limit).limit(limit),
    Incident.countDocuments(filter),
  ]);

  // How many alerts are still firing per incident (one aggregate for the whole page).
  const firing = await Alert.aggregate([
    { $match: { incident: { $in: items.map((i) => i._id) }, status: 'firing' } },
    { $group: { _id: '$incident', count: { $sum: 1 } } },
  ]);
  const firingById = new Map(firing.map((f) => [f._id.toString(), f.count]));

  const data = items.map((incident) => ({
    ...incident.toJSON(),
    firingCount: firingById.get(incident._id.toString()) ?? 0,
  }));
  return { data, meta: paginationMeta(page, limit, total) };
}

async function getIncidentDetails(number) {
  const incident = await findByNumber(number);
  const [alerts, postMortem] = await Promise.all([
    Alert.find({ incident: incident._id }).sort({ status: 1, severity: 1, lastSeenAt: -1 }),
    PostMortem.findOne({ incident: incident._id }).select('_id status updatedAt'),
  ]);
  return {
    incident,
    alerts,
    firingCount: alerts.filter((a) => a.status === 'firing').length,
    postMortem: postMortem ? { id: postMortem._id, status: postMortem.status, updatedAt: postMortem.updatedAt } : null,
  };
}

/**
 * Applies a status change atomically: the update only matches if the incident is
 * still in the status we validated, so two engineers clicking at once can't both win.
 */
async function applyTransition(incident, update) {
  const updated = await Incident.findOneAndUpdate({ _id: incident._id, status: incident.status }, update, {
    returnDocument: 'after',
  });
  if (!updated) throw ApiError.conflict('This incident was just updated by someone else. Refresh and try again.');
  return updated;
}

async function acknowledge(number, user) {
  const incident = await findByNumber(number);
  const to = assertCanPerform('acknowledge', incident.status);
  const now = new Date();
  const tta = formatMinutes(minutesBetween(incident.triggeredAt, now));
  return applyTransition(incident, {
    $set: { status: to, active: true, acknowledgedAt: now, acknowledgedBy: user._id },
    $push: { timeline: { type: 'acknowledged', message: `${user.name} acknowledged (time to acknowledge: ${tta})`, at: now, ...actor(user) } },
  });
}

async function resolve(number, user, { resolutionNote }) {
  const incident = await findByNumber(number);
  const to = assertCanPerform('resolve', incident.status);
  const now = new Date();
  const ttr = formatMinutes(minutesBetween(incident.triggeredAt, now));

  const updated = await applyTransition(incident, {
    $set: { status: to, active: false, resolvedAt: now, resolvedBy: user._id, resolutionNote },
    $push: { timeline: { type: 'resolved', message: `${user.name} resolved (time to resolve: ${ttr}): ${resolutionNote}`, at: now, ...actor(user) } },
  });

  // Close any alerts still firing, so the next firing of the same alert is treated as new
  // (and can reopen this incident within the reopen window).
  await Alert.updateMany(
    { incident: incident._id, status: 'firing' },
    { $set: { status: 'resolved', resolvedAt: now, resolvedReason: 'incident_resolved' } }
  );
  return updated;
}

async function reopen(number, user) {
  const incident = await findByNumber(number);
  const to = assertCanPerform('reopen', incident.status);

  const activeTwin = await Incident.findOne({ groupKey: incident.groupKey, active: true }).select('number');
  if (activeTwin) {
    throw ApiError.conflict(`Incident #${activeTwin.number} is already active for this group; continue there instead`);
  }

  const now = new Date();
  return applyTransition(incident, {
    $set: { status: to, active: true },
    $unset: { resolvedAt: 1, resolvedBy: 1, acknowledgedAt: 1, acknowledgedBy: 1 },
    $inc: { reopenCount: 1 },
    $push: { timeline: { type: 'reopened', message: `${user.name} reopened the incident`, at: now, ...actor(user) } },
  });
}

async function addNote(number, user, { message }) {
  const incident = await Incident.findOneAndUpdate(
    { number },
    { $push: { timeline: { type: 'note', message, at: new Date(), ...actor(user) } } },
    { returnDocument: 'after' }
  );
  if (!incident) throw ApiError.notFound(`Incident #${number} not found`);
  return incident;
}

async function updateIncident(number, user, { title, severity }) {
  const incident = await findByNumber(number);
  const now = new Date();
  const $set = {};
  const $push = [];

  if (title !== undefined && title !== incident.title) {
    $set.title = title;
    $push.push({ type: 'note', message: `${user.name} renamed the incident to "${title}"`, at: now, ...actor(user) });
  }
  if (severity !== undefined && severity !== incident.severity) {
    $set.severity = severity;
    $set.severityRank = SEVERITY_RANK[severity];
    $push.push({
      type: 'severity_changed',
      message: `${user.name} changed severity from ${incident.severity} to ${severity}`,
      at: now,
      ...actor(user),
    });
  }
  if ($push.length === 0) return incident; // nothing actually changed

  return Incident.findOneAndUpdate(
    { _id: incident._id },
    { $set, $push: { timeline: { $each: $push } } },
    { returnDocument: 'after' }
  );
}

module.exports = {
  findByNumber,
  listIncidents,
  getIncidentDetails,
  acknowledge,
  resolve,
  reopen,
  addNote,
  updateIncident,
};
