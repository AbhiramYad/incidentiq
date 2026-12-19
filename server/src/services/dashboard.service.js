const Incident = require('../models/Incident');
const Alert = require('../models/Alert');
const PostMortem = require('../models/PostMortem');
const { SEVERITIES } = require('../utils/severity');

const DAY = 24 * 60 * 60 * 1000;
const toMinutes = (ms) => (ms === null || ms === undefined ? null : Math.round(ms / 60000));

/** Average of (end - start) in ms for incidents matching `match`. */
async function averageDuration(match, startField, endField) {
  const [row] = await Incident.aggregate([
    { $match: match },
    { $group: { _id: null, avg: { $avg: { $subtract: [`$${endField}`, `$${startField}`] } }, n: { $sum: 1 } } },
  ]);
  return { minutes: toMinutes(row?.avg), sample: row?.n ?? 0 };
}

function lastNDays(days, tz) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) out.push(fmt.format(new Date(Date.now() - i * DAY)));
  return out;
}

async function getDashboard({ days, tz }) {
  const now = new Date();
  const since = new Date(now.getTime() - days * DAY);
  const since30 = new Date(now.getTime() - 30 * DAY);

  const [statusRows, activeRows, perDayRows, mtta, mttr, noiseRows, noisyAlerts, actionItems, aiRows] = await Promise.all([
    Incident.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Incident.aggregate([{ $match: { active: true } }, { $group: { _id: '$severity', count: { $sum: 1 } } }]),
    Incident.aggregate([
      { $match: { triggeredAt: { $gte: since } } },
      {
        $group: {
          _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$triggeredAt', timezone: tz } }, severity: '$severity' },
          count: { $sum: 1 },
        },
      },
    ]),
    averageDuration({ acknowledgedAt: { $exists: true }, triggeredAt: { $gte: since30 } }, 'triggeredAt', 'acknowledgedAt'),
    averageDuration({ status: 'resolved', resolvedAt: { $exists: true }, triggeredAt: { $gte: since30 } }, 'triggeredAt', 'resolvedAt'),
    Incident.aggregate([
      { $match: { triggeredAt: { $gte: since } } },
      { $group: { _id: null, incidents: { $sum: 1 }, alerts: { $sum: '$alertCount' }, events: { $sum: '$eventCount' } } },
    ]),
    Alert.aggregate([
      { $match: { lastSeenAt: { $gte: since } } },
      { $group: { _id: { alertname: '$alertname', service: '$service' }, fired: { $sum: '$count' } } },
      { $sort: { fired: -1 } },
      { $limit: 5 },
      { $project: { _id: 0, alertname: '$_id.alertname', service: '$_id.service', fired: 1 } },
    ]),
    PostMortem.aggregate([
      { $unwind: '$actionItems' },
      { $match: { 'actionItems.done': false } },
      { $lookup: { from: 'incidents', localField: 'incident', foreignField: '_id', as: 'inc' } },
      { $unwind: '$inc' },
      // Items with a due date first (soonest first), undated ones last.
      { $addFields: { hasDue: { $cond: [{ $ifNull: ['$actionItems.dueDate', false] }, 0, 1] } } },
      { $sort: { hasDue: 1, 'actionItems.dueDate': 1, 'actionItems.createdAt': 1 } },
      {
        $facet: {
          items: [
            { $limit: 8 },
            {
              $project: {
                _id: '$actionItems._id',
                title: '$actionItems.title',
                owner: '$actionItems.owner',
                dueDate: '$actionItems.dueDate',
                incidentNumber: '$inc.number',
                incidentTitle: '$inc.title',
              },
            },
          ],
          total: [{ $count: 'n' }],
        },
      },
    ]),
    Incident.aggregate([
      { $match: { 'ai.status': 'ready', triggeredAt: { $gte: since30 } } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          byAi: { $sum: { $cond: [{ $eq: ['$ai.source', 'ai'] }, 1, 0] } },
          avgLatencyMs: { $avg: { $cond: [{ $eq: ['$ai.source', 'ai'] }, '$ai.latencyMs', null] } },
          helpful: { $sum: { $cond: [{ $eq: ['$ai.feedback', 'helpful'] }, 1, 0] } },
          notHelpful: { $sum: { $cond: [{ $eq: ['$ai.feedback', 'not_helpful'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const byStatus = { open: 0, acknowledged: 0, resolved: 0 };
  statusRows.forEach((r) => { byStatus[r._id] = r.count; });

  const activeBySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
  activeRows.forEach((r) => { activeBySeverity[r._id] = r.count; });

  const perDay = lastNDays(days, tz).map((day) => ({ day, info: 0, warning: 0, critical: 0, total: 0 }));
  const dayIndex = new Map(perDay.map((d, i) => [d.day, i]));
  perDayRows.forEach(({ _id, count }) => {
    const row = perDay[dayIndex.get(_id.day)];
    if (row) {
      row[_id.severity] += count;
      row.total += count;
    }
  });

  const noise = noiseRows[0] ?? { incidents: 0, alerts: 0, events: 0 };
  const ai = aiRows[0];
  const rated = ai ? ai.helpful + ai.notHelpful : 0;

  return {
    range: { days, tz },
    activeIncidents: byStatus.open + byStatus.acknowledged,
    byStatus,
    activeBySeverity,
    perDay,
    mttaMinutes: mtta.minutes,
    mttrMinutes: mttr.minutes,
    noise: {
      notifications: noise.events,
      uniqueAlerts: noise.alerts,
      incidents: noise.incidents,
      // Share of notifications that did NOT become their own incident.
      reductionPercent: noise.events > 0 ? Math.round((1 - noise.incidents / noise.events) * 100) : null,
    },
    noisyAlerts,
    actionItems: {
      open: actionItems[0]?.total[0]?.n ?? 0,
      items: actionItems[0]?.items ?? [],
    },
    ai: {
      triaged: ai?.total ?? 0,
      byAi: ai?.byAi ?? 0,
      byRules: ai ? ai.total - ai.byAi : 0,
      avgLatencyMs: ai?.avgLatencyMs ? Math.round(ai.avgLatencyMs) : null,
      helpfulPercent: rated > 0 ? Math.round((ai.helpful / rated) * 100) : null,
      ratings: rated,
    },
  };
}

module.exports = { getDashboard };
