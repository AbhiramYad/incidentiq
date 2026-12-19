const { z, blankToUndefined, pageQuery, nonEmpty } = require('./common');
const { SEVERITIES } = require('../utils/severity');

const numberParams = z.object({
  number: z.coerce.number({ error: 'Invalid incident number' }).int('Invalid incident number').positive('Invalid incident number'),
});

const listIncidentsQuery = z.object({
  ...pageQuery,
  limit: pageQuery.limit.default(20),
  status: blankToUndefined(
    z
      .enum(['active', 'open', 'acknowledged', 'resolved', 'all'], {
        error: 'status must be one of: active, open, acknowledged, resolved, all',
      })
      .default('active')
  ),
  severity: blankToUndefined(z.enum(SEVERITIES).optional()),
  search: blankToUndefined(z.string().trim().max(100).optional()),
});

const resolveSchema = z.strictObject({
  resolutionNote: z
    .string({ error: 'A resolution note is required' })
    .trim()
    .min(5, 'Describe how it was resolved (at least 5 characters)')
    .max(1000),
});

const noteSchema = z.strictObject({
  message: z.string({ error: 'Note is required' }).trim().min(1, 'Note cannot be empty').max(1000),
});

const updateIncidentSchema = nonEmpty(
  z
    .strictObject({
      title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
      severity: z.enum(SEVERITIES),
    })
    .partial()
);

const feedbackSchema = z.strictObject({
  helpful: z.boolean({ error: 'helpful must be true or false' }),
});

module.exports = { numberParams, listIncidentsQuery, resolveSchema, noteSchema, updateIncidentSchema, feedbackSchema };
