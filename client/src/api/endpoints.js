import { download, request } from './client';

const inc = (number) => `/incidents/${number}`;

export const authApi = {
  login: (body) => request('/auth/login', { method: 'POST', body }).then((r) => r.data),
  register: (body) => request('/auth/register', { method: 'POST', body }).then((r) => r.data),
  me: () => request('/auth/me').then((r) => r.data.user),
};

export const incidentApi = {
  list: (query) => request('/incidents', { query }),
  get: (number) => request(inc(number)).then((r) => r.data),
  acknowledge: (number) => request(`${inc(number)}/acknowledge`, { method: 'POST' }).then((r) => r.data),
  resolve: (number, resolutionNote) => request(`${inc(number)}/resolve`, { method: 'POST', body: { resolutionNote } }).then((r) => r.data),
  reopen: (number) => request(`${inc(number)}/reopen`, { method: 'POST' }).then((r) => r.data),
  addNote: (number, message) => request(`${inc(number)}/notes`, { method: 'POST', body: { message } }).then((r) => r.data),
  update: (number, body) => request(inc(number), { method: 'PATCH', body }).then((r) => r.data),
  triage: (number) => request(`${inc(number)}/triage`, { method: 'POST' }).then((r) => r.data),
  feedback: (number, helpful) => request(`${inc(number)}/triage/feedback`, { method: 'POST', body: { helpful } }).then((r) => r.data),
};

export const postMortemApi = {
  get: (number) => request(`${inc(number)}/postmortem`).then((r) => r.data),
  generate: (number, regenerate = false) => request(`${inc(number)}/postmortem`, { method: 'POST', body: { regenerate } }),
  update: (number, body) => request(`${inc(number)}/postmortem`, { method: 'PATCH', body }).then((r) => r.data),
  addItem: (number, body) => request(`${inc(number)}/postmortem/action-items`, { method: 'POST', body }).then((r) => r.data),
  updateItem: (number, id, body) => request(`${inc(number)}/postmortem/action-items/${id}`, { method: 'PATCH', body }).then((r) => r.data),
  removeItem: (number, id) => request(`${inc(number)}/postmortem/action-items/${id}`, { method: 'DELETE' }).then((r) => r.data),
  exportMarkdown: (number) => download(`${inc(number)}/postmortem/export`),
};

export const dashboardApi = {
  get: (query) => request('/dashboard', { query }).then((r) => r.data),
};

export const simulatorApi = {
  scenarios: () => request('/simulator/scenarios').then((r) => r.data),
  fire: (key) => request(`/simulator/scenarios/${key}/fire`, { method: 'POST' }).then((r) => r.data),
  recover: (key) => request(`/simulator/scenarios/${key}/recover`, { method: 'POST' }).then((r) => r.data),
};

export const systemApi = {
  health: () => request('/health'),
};
