const mongoose = require('mongoose');
const { SEVERITIES } = require('../utils/severity');

const ALERT_STATUSES = ['firing', 'resolved'];

/**
 * One document per *unique* alert. Repeat notifications for the same fingerprint
 * increment `count` instead of creating new rows (de-duplication).
 */
const alertSchema = new mongoose.Schema(
  {
    fingerprint: { type: String, required: true },
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true },
    alertname: { type: String, required: true, maxlength: 120 },
    service: { type: String, required: true, maxlength: 80 },
    group: { type: String, maxlength: 80 },
    severity: { type: String, enum: SEVERITIES, required: true },
    status: { type: String, enum: ALERT_STATUSES, default: 'firing' },
    summary: { type: String, maxlength: 500 },
    description: { type: String, maxlength: 2000 },
    labels: { type: Map, of: String, default: undefined },
    source: { type: String, maxlength: 50, default: 'webhook' },
    count: { type: Number, default: 1 },
    firstSeenAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    resolvedAt: Date,
    // 'signal' = monitoring tool sent "resolved"; 'incident_resolved' = closed with its incident
    resolvedReason: { type: String, enum: ['signal', 'incident_resolved'] },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// At most one *firing* alert per fingerprint: a DB-level guard against duplicate
// rows when the same alert arrives in two concurrent webhook calls.
alertSchema.index({ fingerprint: 1 }, { unique: true, partialFilterExpression: { status: 'firing' } });
alertSchema.index({ incident: 1, lastSeenAt: -1 });

module.exports = mongoose.model('Alert', alertSchema);
module.exports.ALERT_STATUSES = ALERT_STATUSES;
