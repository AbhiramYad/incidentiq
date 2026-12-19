const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');

function notFound(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

/**
 * Single place that turns errors into HTTP responses.
 * Shape is always: { error: { message, details? } }
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  let status = 500;
  let message = 'Something went wrong. Please try again.';
  let details;

  if (err instanceof ApiError) {
    ({ statusCode: status, message, details } = err);
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = `Invalid value for ${err.path}`;
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = 'Validation failed';
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  } else if (err && err.code === 11000) {
    // Unique index violation (can still happen under concurrent requests despite service-level checks)
    status = 409;
    const fields = Object.keys(err.keyValue || {}).filter((f) => f !== 'owner');
    message = `A record with this ${fields.join(', ') || 'value'} already exists`;
    details = fields.map((field) => ({ field, message: 'Already in use' }));
  } else if (err && err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Request body is not valid JSON';
  } else if (err && err.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large';
  }

  if (status >= 500 && env.NODE_ENV !== 'test') {
    console.error(err);
  }

  res.status(status).json({ error: { message, ...(details !== undefined && { details }) } });
}

module.exports = { notFound, errorHandler };
