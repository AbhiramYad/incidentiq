const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const idParams = z.object({ id: objectId });

/** Treat '' / whitespace-only as "not provided" (null) so forms can clear a field. */
const blankToNull = (value) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** Optional text field: trimmed, length-limited, '' → null (null means "clear it"). */
const optionalText = (max) =>
  z.preprocess(blankToNull, z.string().trim().max(max, `Must be at most ${max} characters`).nullable().optional());

/** For query strings: '' → undefined so `?status=` behaves like no filter. */
const blankToUndefined = (schema) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema);

const pageQuery = {
  page: z.coerce.number({ error: 'page must be a number' }).int().min(1, 'page must be 1 or more').default(1),
  limit: z.coerce
    .number({ error: 'limit must be a number' })
    .int()
    .min(1, 'limit must be 1 or more')
    .max(100, 'limit must be at most 100')
    .default(10),
};

/** Require at least one key in a PATCH body. */
const nonEmpty = (schema) =>
  schema.refine((obj) => Object.keys(obj).length > 0, { message: 'Provide at least one field to update' });

module.exports = { z, objectId, idParams, optionalText, blankToNull, blankToUndefined, pageQuery, nonEmpty };
