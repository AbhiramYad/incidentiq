const mongoose = require('mongoose');

const actionItemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 200 },
    owner: { type: String, trim: true, maxlength: 60 },
    dueDate: Date,
    done: { type: Boolean, default: false },
    doneAt: Date,
  },
  { timestamps: true }
);

const postMortemSchema = new mongoose.Schema(
  {
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true, unique: true },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    summary: { type: String, trim: true, maxlength: 3000 },
    impact: { type: String, trim: true, maxlength: 2000 },
    rootCause: { type: String, trim: true, maxlength: 2000 },
    whatWentWell: { type: [String], default: [] },
    whatWentWrong: { type: [String], default: [] },
    actionItems: { type: [actionItemSchema], default: [] },
    // Computed from the incident by code (never by the AI) so numbers are always correct.
    facts: {
      startedAt: Date,
      acknowledgedAt: Date,
      resolvedAt: Date,
      timeToAcknowledgeMin: Number,
      timeToResolveMin: Number,
      services: [String],
      alertCount: Number,
      eventCount: Number,
    },
    generatedBy: { type: String, enum: ['ai', 'rules'] },
    model: String,
    latencyMs: Number,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    publishedAt: Date,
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

postMortemSchema.index({ 'actionItems.done': 1, 'actionItems.dueDate': 1 });

module.exports = mongoose.model('PostMortem', postMortemSchema);
