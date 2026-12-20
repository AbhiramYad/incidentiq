const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');

// Fewer rounds in tests keeps the suite fast; otherwise BCRYPT_ROUNDS from the environment (default 12).
const BCRYPT_ROUNDS = env.NODE_ENV === 'test' ? 4 : env.BCRYPT_ROUNDS;

function signToken(user) {
  return jwt.sign({ sub: user._id.toString() }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
    algorithm: 'HS256',
  });
}

async function register({ name, email, password }) {
  if (await User.exists({ email })) {
    throw ApiError.conflict('An account with this email already exists', [
      { field: 'email', message: 'Email is already registered' },
    ]);
  }
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const user = await User.create({ name, email, passwordHash });
  return { user, token: signToken(user) };
}

async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
  // Same message for unknown email and wrong password, so accounts can't be enumerated.
  if (!ok) throw ApiError.unauthorized('Invalid email or password');
  return { user, token: signToken(user) };
}

module.exports = { register, login, signToken, BCRYPT_ROUNDS };
