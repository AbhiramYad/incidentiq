const request = require('supertest');
const createApp = require('../../src/app');

const app = createApp();
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

let userCounter = 0;

async function registerUser(overrides = {}) {
  userCounter += 1;
  const body = {
    name: 'Ravi Kumar',
    email: `engineer${userCounter}@example.test`,
    password: 'Passw0rd1',
    ...overrides,
  };
  const res = await request(app).post('/api/auth/register').send(body);
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return { token: res.body.data.token, user: res.body.data.user, password: body.password };
}

/** Small wrapper so tests read like: api.get('/api/incidents') */
function client(token) {
  const withAuth = (req) => (token ? req.set('Authorization', `Bearer ${token}`) : req);
  return {
    get: (url) => withAuth(request(app).get(url)),
    post: (url, body) => withAuth(request(app).post(url)).send(body),
    patch: (url, body) => withAuth(request(app).patch(url)).send(body),
    delete: (url) => withAuth(request(app).delete(url)),
  };
}

function sendAlerts(body, secret = WEBHOOK_SECRET) {
  const req = request(app).post('/api/webhooks/alerts');
  if (secret) req.set('X-Webhook-Secret', secret);
  return req.send(body);
}

const alert = (overrides = {}) => ({
  alertname: 'HighCPU',
  service: 'payments-db',
  severity: 'critical',
  group: 'checkout',
  summary: 'CPU at 98%',
  ...overrides,
});

module.exports = { app, registerUser, client, sendAlerts, alert };
