const ApiError = require('../utils/ApiError');

function toFieldErrors(issues, part) {
  return issues.map((issue) => {
    let field = issue.path.join('.');
    if (issue.code === 'unrecognized_keys') field = issue.keys.join(', ');
    return { field: field || part, message: issue.message };
  });
}

/**
 * Validates req.params / req.query / req.body against Zod schemas.
 * Parsed (trimmed, coerced, defaulted) values are placed on `req.valid` —
 * handlers read from there, never from the raw request.
 */
function validate(schemas) {
  return (req, _res, next) => {
    const valid = {};
    const errors = [];

    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      // Express 5 leaves req.body undefined when no body/JSON content-type was sent.
      const result = schemas[part].safeParse(req[part] ?? {});
      if (result.success) valid[part] = result.data;
      else errors.push(...toFieldErrors(result.error.issues, part));
    }

    if (errors.length > 0) return next(ApiError.badRequest('Validation failed', errors));
    req.valid = valid;
    return next();
  };
}

module.exports = validate;
