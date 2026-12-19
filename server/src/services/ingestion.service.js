const env = require('../config/env');
const Alert = require('../models/Alert');
const Incident = require('../models/Incident');
const Counter = require('../models/Counter');
const { SEVERITIES, SEVERITY_RANK } = require('../utils/severity');
const incidentEvents = require('../utils/events');

const MAX_RETRIES = 2;
const isDuplicateKey = (err) => err?.code === 11000;

/**
 * Pipeline for every alert received from a monitoring tool:
 *
 *   firing   → same fingerprint already firing?  → de-duplicate (count++)
 *            → active incident for the group?    → group into it
 *            → resolved recently (reopen window)? → reopen it
 *            → otherwise                         → open a new incident
 *   resolved → mark the firing alert as resolved (the incident stays open until a human resolves it)
 *
 * Correctness under concurrent webhooks is protected by two partial unique indexes:
 * one firing alert per fingerprint, and one active incident per groupKey.
 * On a duplicate-key error we simply retry and take the "existing" path.
 */
async function ingestAlerts(alerts, at = new Date()) {
  const results = [];
  // Sequential on purpose: alerts in one batch often belong to the same incident.
  for (const alert of alerts) {
    results.push(alert.status === 'resolved' ? await resolveAlert(alert, at) : await fireAlert(alert, at));
  }
  return { results, summary: summarize(results) };
}

async function fireAlert(alert, at, attempt = 0) {
  // 1. De-duplicate: the same alert is already firing → just count it.
  const existing = await Alert.findOneAndUpdate(
    { fingerprint: alert.fingerprint, status: 'firing' },
    { $inc: { count: 1 }, $set: { lastSeenAt: at } },
    { returnDocument: 'after' }
  );

  if (existing) {
    const escalated = SEVERITY_RANK[alert.severity] > SEVERITY_RANK[existing.severity];
    if (escalated) await Alert.updateOne({ _id: existing._id }, { $set: { severity: alert.severity } });
    const incident = await bumpIncident(existing.incident, at, { severity: alert.severity });
    // Lets a pending AI triage wait for the storm to settle (debounced, capped).
    incidentEvents.emit('incident:alerts-changed', { incidentId: incident._id });
    return {
      action: 'deduplicated',
      fingerprint: alert.fingerprint,
      incidentNumber: incident.number,
      count: existing.count,
    };
  }

  // 2. New alert → attach it to an incident (existing, reopened or new).
  const { incident, action } = await findOrOpenIncident(alert, at);

  try {
    await Alert.create({
      fingerprint: alert.fingerprint,
      incident: incident._id,
      alertname: alert.alertname,
      service: alert.service,
      group: alert.group,
      severity: alert.severity,
      status: 'firing',
      summary: alert.summary,
      description: alert.description,
      labels: Object.keys(alert.labels).length ? alert.labels : undefined,
      source: alert.source || 'webhook',
      firstSeenAt: at,
      lastSeenAt: at,
    });
  } catch (err) {
    // Another request created the same firing alert a moment ago → de-duplicate instead.
    if (isDuplicateKey(err) && attempt < MAX_RETRIES) return fireAlert(alert, at, attempt + 1);
    throw err;
  }

  const updated = await bumpIncident(incident._id, at, { newAlert: alert });
  incidentEvents.emit('incident:alerts-changed', { incidentId: updated._id });
  return { action, fingerprint: alert.fingerprint, incidentNumber: updated.number };
}

function groupKeyFor(alert) {
  return (alert.group || alert.service).trim().toLowerCase();
}

async function findOrOpenIncident(alert, at, attempt = 0) {
  const groupKey = groupKeyFor(alert);

  const active = await Incident.findOne({ groupKey, active: true });
  if (active) return { incident: active, action: 'grouped' };

  try {
    const reopenAfter = new Date(at.getTime() - env.REOPEN_WINDOW_MINUTES * 60 * 1000);
    const recent = await Incident.findOne({ groupKey, active: false, resolvedAt: { $gte: reopenAfter } }).sort({
      resolvedAt: -1,
    });

    if (recent) {
      recent.status = 'open';
      recent.reopenCount += 1;
      recent.resolvedAt = undefined;
      recent.resolvedBy = undefined;
      recent.acknowledgedAt = undefined;
      recent.acknowledgedBy = undefined;
      recent.addTimeline(
        'reopened',
        `Reopened: ${alert.alertname} on ${alert.service} fired again within ${env.REOPEN_WINDOW_MINUTES} min of resolution`
      );
      await recent.save();
      incidentEvents.emit('incident:reopened', { incidentId: recent._id });
      return { incident: recent, action: 'reopened' };
    }

    const incident = new Incident({
      number: await Counter.next('incident'),
      title: `${alert.alertname} on ${alert.service}`,
      severity: alert.severity,
      groupKey,
      triggeredAt: at,
      lastAlertAt: at,
      ai: { status: 'pending' },
    });
    incident.addTimeline('created', `Incident opened by ${alert.alertname} on ${alert.service}`);
    await incident.save();
    incidentEvents.emit('incident:created', { incidentId: incident._id });
    return { incident, action: 'created' };
  } catch (err) {
    // A concurrent request opened an incident for this group first → join that one.
    if (isDuplicateKey(err) && attempt < MAX_RETRIES) return findOrOpenIncident(alert, at, attempt + 1);
    throw err;
  }
}

/**
 * Atomically updates incident counters, so concurrent webhooks never lose counts.
 * Severity only ever goes up automatically ($max on severityRank).
 */
async function bumpIncident(incidentId, at, { newAlert, severity } = {}) {
  const sev = newAlert?.severity ?? severity;
  const update = {
    $inc: { eventCount: 1 },
    $set: { lastAlertAt: at },
    $max: { severityRank: SEVERITY_RANK[sev] },
  };

  if (newAlert) {
    update.$inc.alertCount = 1;
    update.$addToSet = { services: newAlert.service };
    update.$set['ai.stale'] = true;
    update.$push = {
      timeline: { type: 'alert', message: `New alert: ${newAlert.alertname} on ${newAlert.service} (${newAlert.severity})`, at },
    };
  }

  const incident = await Incident.findOneAndUpdate({ _id: incidentId }, update, { returnDocument: 'after' });

  // Keep the severity label in sync if $max raised the rank.
  const expected = SEVERITIES[incident.severityRank - 1];
  if (incident.severity !== expected) {
    await Incident.updateOne(
      { _id: incidentId },
      {
        $set: { severity: expected },
        $push: { timeline: { type: 'severity_changed', message: `Severity raised to ${expected} by a new alert`, at } },
      }
    );
    incident.severity = expected;
  }
  return incident;
}

async function resolveAlert(alert, at) {
  const existing = await Alert.findOneAndUpdate(
    { fingerprint: alert.fingerprint, status: 'firing' },
    { $set: { status: 'resolved', resolvedAt: at, resolvedReason: 'signal', lastSeenAt: at } },
    { returnDocument: 'after' }
  );
  if (!existing) {
    return { action: 'ignored', fingerprint: alert.fingerprint, reason: 'No firing alert with this fingerprint' };
  }

  const stillFiring = await Alert.countDocuments({ incident: existing.incident, status: 'firing' });
  const message =
    stillFiring === 0
      ? `${existing.alertname} on ${existing.service} recovered — all alerts cleared`
      : `${existing.alertname} on ${existing.service} recovered (${stillFiring} still firing)`;

  const incident = await Incident.findOneAndUpdate(
    { _id: existing.incident },
    { $push: { timeline: { type: 'alert_resolved', message, at } } },
    { returnDocument: 'after' }
  );
  incidentEvents.emit('incident:alerts-changed', { incidentId: existing.incident });
  return { action: 'resolved', fingerprint: alert.fingerprint, incidentNumber: incident.number, stillFiring };
}

function summarize(results) {
  const summary = { received: results.length, created: 0, grouped: 0, reopened: 0, deduplicated: 0, resolved: 0, ignored: 0 };
  const incidents = new Set();
  for (const r of results) {
    summary[r.action] += 1;
    if (r.incidentNumber) incidents.add(r.incidentNumber);
  }
  summary.incidents = [...incidents].sort((a, b) => a - b);
  return summary;
}

module.exports = { ingestAlerts, groupKeyFor };
