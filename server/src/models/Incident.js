const mongoose = require('mongoose');
const { SEVERITIES, SEVERITY_RANK } = require('../utils/severity');
const { INCIDENT_STATUSES } = require('../utils/incidentStatus');

const TIMELINE_TYPES = [
  'created',
  'alert',
  'alert_resolved',
  'acknowledged',
  'resolved',
  'reopened',
  'note',
  'severity_changed',
  'ai_triage',
  'postmortem',
];

const timelineEntrySchema = new mongoose.Schema({
  type: { type: String, enum: TIMELINE_TYPES, required: true },
  message: { type: String, required: true, maxlength: 1000 },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: { type: String }, // denormalised so the timeline renders without extra lookups
  at: { type: Date, default: Date.now },
});

const aiTriageSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ['pending', 'ready', 'failed'], default: 'pending' },
    source: { type: String, enum: ['ai', 'rules'] },
    model: String,
    summary: { type: String, maxlength: 1000 },
    likelyCause: { type: String, maxlength: 1000 },
    firstSteps: { type: [String], default: undefined },
    confidence: { type: String, enum: ['low', 'medium', 'high'] },
    latencyMs: Number,
    error: { type: String, maxlength: 300 },
    generatedAt: Date,
    // Set when new alerts join after the analysis ran, so the UI can offer a re-run.
    stale: { type: Boolean, default: false },
    feedback: { type: String, enum: ['helpful', 'not_helpful'] },
  },
  { _id: false }
);

const incidentSchema = new mongoose.Schema(
  {
    number: { type: Number, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    severity: { type: String, enum: SEVERITIES, required: true },
    severityRank: { type: Number, required: true },
    status: { type: String, enum: INCIDENT_STATUSES, default: 'open' },
    // Mirrors status !== 'resolved'. Exists so a partial unique index can guarantee
    // at most ONE active incident per groupKey, even under concurrent webhooks.
    active: { type: Boolean, default: true },
    groupKey: { type: String, required: true },
    services: { type: [String], default: [] },
    alertCount: { type: Number, default: 0 }, // unique alerts (after de-duplication)
    eventCount: { type: Number, default: 0 }, // raw notifications received
    triggeredAt: { type: Date, required: true },
    lastAlertAt: Date,
    acknowledgedAt: Date,
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: Date,
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolutionNote: { type: String, maxlength: 1000 },
    reopenCount: { type: Number, default: 0 },
    ai: { type: aiTriageSchema, default: () => ({}) },
    timeline: { type: [timelineEntrySchema], default: [] },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        delete ret.__v;
        delete ret.id;
        return ret;
      },
    },
  }
);

incidentSchema.virtual('key').get(function key() {
  return `INC-${String(this.number).padStart(3, '0')}`;
});

incidentSchema.pre('validate', function syncDerivedFields() {
  this.active = this.status !== 'resolved';
  this.severityRank = SEVERITY_RANK[this.severity];
});

incidentSchema.index({ groupKey: 1 }, { unique: true, partialFilterExpression: { active: true } });
incidentSchema.index({ active: -1, severityRank: -1, triggeredAt: -1 });
incidentSchema.index({ triggeredAt: -1 });

incidentSchema.methods.addTimeline = function addTimeline(type, message, user) {
  this.timeline.push({ type, message, by: user?._id, byName: user?.name, at: new Date() });
};

const Incident = mongoose.model('Incident', incidentSchema);

module.exports = Incident;
module.exports.TIMELINE_TYPES = TIMELINE_TYPES;
