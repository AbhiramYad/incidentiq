const { z, objectId, optionalText, blankToNull, nonEmpty } = require('./common');
const { numberParams } = require('./incident.validator');

const longText = (max) => z.string().trim().max(max, `Must be at most ${max} characters`);
const bulletList = z
  .array(z.string().trim().min(1, 'Bullet points cannot be empty').max(300))
  .max(15, 'At most 15 bullet points');

const updatePostMortemSchema = nonEmpty(
  z
    .strictObject({
      summary: longText(3000),
      impact: longText(2000),
      rootCause: longText(2000),
      whatWentWell: bulletList,
      whatWentWrong: bulletList,
      status: z.enum(['draft', 'published']),
    })
    .partial()
);

const todayUtc = () => new Date().toISOString().slice(0, 10);

/** YYYY-MM-DD, not in the past. '' or null clears the date. */
const dueDate = z.preprocess(
  blankToNull,
  z
    .iso.date({ error: 'Use a date like 2026-12-31' })
    .refine((d) => d >= todayUtc(), 'Due date cannot be in the past')
    .transform((d) => new Date(`${d}T00:00:00.000Z`))
    .nullable()
    .optional()
);

const actionItemFields = {
  title: z.string({ error: 'Title is required' }).trim().min(3, 'Title must be at least 3 characters').max(200),
  owner: optionalText(60),
  dueDate,
};

const createActionItemSchema = z.strictObject(actionItemFields);

const updateActionItemSchema = nonEmpty(
  z.strictObject({ ...actionItemFields, done: z.boolean({ error: 'done must be true or false' }) }).partial()
);

const generateSchema = z.strictObject({ regenerate: z.boolean().default(false) });

const actionItemParams = numberParams.extend({ itemId: objectId });

module.exports = {
  updatePostMortemSchema,
  createActionItemSchema,
  updateActionItemSchema,
  generateSchema,
  actionItemParams,
};
