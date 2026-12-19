const { EventEmitter } = require('events');

/**
 * In-process event bus. Alert ingestion emits events; the AI triage scheduler
 * listens. This keeps ingestion fast and unaware of AI concerns.
 *
 * Events:
 *  - incident:created        { incidentId }
 *  - incident:reopened       { incidentId }
 *  - incident:alerts-changed { incidentId }
 */
const incidentEvents = new EventEmitter();

module.exports = incidentEvents;
