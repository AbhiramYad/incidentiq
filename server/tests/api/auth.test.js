const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { useTestDb } = require('../helpers/db');
const { app, registerUser, client } = require('../helpers/api');
const { assertFieldErrors, assertStatus } = require('../helpers/assertions');

useTestDb();

describe('Auth API', () => {
  const api = client();

  test('registers a user and never returns the password hash', async () => {
    const res = await api.post('/api/auth/register', {
      name: '  Priya Shah ',
      email: 'Priya@Example.TEST',
      password: 'Secur3pass',
    });
    assertStatus(res, 201);
    assert.equal(typeof res.body.data.token, 'string');
    assert.equal(res.body.data.user.name, 'Priya Shah');
    assert.equal(res.body.data.user.email, 'priya@example.test');
    assert.equal(res.body.data.user.passwordHash, undefined);
  });

  test('rejects invalid registration with field-level errors', async () => {
    const res = await api.post('/api/auth/register', { name: 'P', email: 'nope', password: 'short' });
    assertFieldErrors(res, ['name', 'email', 'password']);
  });

  test('rejects a duplicate email with 409', async () => {
    await registerUser({ email: 'dup@example.test' });
    const res = await api.post('/api/auth/register', { name: 'Someone', email: 'DUP@example.test', password: 'Passw0rd1' });
    assertStatus(res, 409);
    assert.equal(res.body.error.details[0].field, 'email');
  });

  test('logs in with correct credentials (email is case-insensitive)', async () => {
    const { password } = await registerUser({ email: 'login@example.test' });
    const res = await api.post('/api/auth/login', { email: 'LOGIN@example.test', password });
    assertStatus(res, 200);
    assert.equal(typeof res.body.data.token, 'string');
  });

  test('uses the same error for unknown email and wrong password', async () => {
    await registerUser({ email: 'known@example.test' });
    const wrongPassword = await api.post('/api/auth/login', { email: 'known@example.test', password: 'WrongPass1' });
    const unknownEmail = await api.post('/api/auth/login', { email: 'ghost@example.test', password: 'WrongPass1' });
    assertStatus(wrongPassword, 401);
    assertStatus(unknownEmail, 401);
    assert.equal(wrongPassword.body.error.message, unknownEmail.body.error.message);
  });

  test('GET /me requires a valid token', async () => {
    const { token, user } = await registerUser();
    assertStatus(await client().get('/api/auth/me'), 401);
    assertStatus(await client('not-a-token').get('/api/auth/me'), 401);
    const ok = await client(token).get('/api/auth/me');
    assertStatus(ok, 200);
    assert.equal(ok.body.data.user.email, user.email);
  });

  test('returns 400 for malformed JSON', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{bad json');
    assertStatus(res, 400);
    assert.match(res.body.error.message, /not valid JSON/);
  });
});
