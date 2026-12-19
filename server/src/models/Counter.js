const mongoose = require('mongoose');

/** Atomic sequence generator, used for human-friendly incident numbers (INC-001, INC-002 …). */
const counterSchema = new mongoose.Schema(
  { _id: { type: String, required: true }, seq: { type: Number, default: 0 } },
  { versionKey: false }
);

counterSchema.statics.next = async function next(name) {
  const doc = await this.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return doc.seq;
};

module.exports = mongoose.model('Counter', counterSchema);
