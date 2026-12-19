const ApiError = require('./ApiError');

const INCIDENT_STATUSES = ['open', 'acknowledged', 'resolved'];
const ACTIVE_STATUSES = ['open', 'acknowledged'];

/**
 * Which actions are allowed from which status. Keeping this in one table makes
 * the incident lifecycle easy to read, test and change.
 */
const ACTIONS = Object.freeze({
  acknowledge: { from: ['open'], to: 'acknowledged' },
  resolve: { from: ['open', 'acknowledged'], to: 'resolved' },
  reopen: { from: ['resolved'], to: 'open' },
});

function canPerform(action, currentStatus) {
  return ACTIONS[action]?.from.includes(currentStatus) ?? false;
}

function assertCanPerform(action, currentStatus) {
  if (!canPerform(action, currentStatus)) {
    throw ApiError.conflict(`Cannot ${action} an incident that is ${currentStatus}`, {
      action,
      currentStatus,
      allowedFrom: ACTIONS[action]?.from ?? [],
    });
  }
  return ACTIONS[action].to;
}

module.exports = { INCIDENT_STATUSES, ACTIVE_STATUSES, ACTIONS, canPerform, assertCanPerform };
