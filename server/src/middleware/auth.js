const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');

async function requireAuth(req, _res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw ApiError.unauthorized();

  let payload;
  try {
    // Pin the algorithm so a token signed with a different alg is rejected.
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    throw ApiError.unauthorized(
      err.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Invalid authentication token'
    );
  }

  // The user may have been deleted after the token was issued.
  const user = await User.findById(payload.sub);
  if (!user) throw ApiError.unauthorized('Invalid authentication token');

  req.user = user;
  next();
}

module.exports = { requireAuth };
