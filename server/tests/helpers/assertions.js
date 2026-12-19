const assert = require('node:assert/strict');

/** Asserts an error response lists the given fields in error.details. */
function assertFieldErrors(res, fields) {
  assert.equal(res.status, 400, `expected 400, got ${res.status}: ${JSON.stringify(res.body)}`);
  const got = res.body.error.details.map((d) => d.field);
  for (const field of fields) assert.ok(got.includes(field), `expected an error for "${field}", got ${JSON.stringify(got)}`);
}

function assertStatus(res, status) {
  assert.equal(res.status, status, `expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
}

module.exports = { assertFieldErrors, assertStatus };
