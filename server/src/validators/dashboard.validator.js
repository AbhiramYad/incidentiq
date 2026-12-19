const { z, blankToUndefined } = require('./common');

const isValidTimeZone = (tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const dashboardQuery = z.object({
  days: blankToUndefined(z.coerce.number().int().min(1, 'days must be 1–90').max(90, 'days must be 1–90').default(7)),
  tz: blankToUndefined(z.string().max(64).refine(isValidTimeZone, 'Unknown time zone').default('UTC')),
});

module.exports = { dashboardQuery };
