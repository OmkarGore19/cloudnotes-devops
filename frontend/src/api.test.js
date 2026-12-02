import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { apiRequest, clearTokens, saveTokens } from './api.js';

const originalFetch = globalThis.fetch;
const originalSessionStorage = globalThis.sessionStorage;
const originalWindow = globalThis.window;

function createStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

beforeEach(() => {
  globalThis.sessionStorage = createStorage();
  globalThis.window = { dispatchEvent() {} };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalSessionStorage === undefined) delete globalThis.sessionStorage;
  else globalThis.sessionStorage = originalSessionStorage;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

test('apiRequest sends JSON and the saved access token', async () => {
  saveTokens({ access: 'access-token', refresh: 'refresh-token' });
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ id: 1 }), { status: 201 });
  };

  const result = await apiRequest('/notes/', {
    method: 'POST',
    body: { title: 'A note' },
  });

  assert.deepEqual(result, { id: 1 });
  assert.equal(request.url, '/api/notes/');
  assert.equal(request.options.headers.Authorization, 'Bearer access-token');
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.equal(request.options.body, JSON.stringify({ title: 'A note' }));
});

test('apiRequest formats validation errors from the API', async () => {
  globalThis.fetch = async () => new Response(
    JSON.stringify({ title: ['This field is required.'] }),
    { status: 400 },
  );

  await assert.rejects(
    apiRequest('/notes/', { method: 'POST', body: {} }),
    { message: 'title: This field is required.' },
  );
});

test('apiRequest refreshes an expired access token and retries once', async () => {
  saveTokens({ access: 'expired-token', refresh: 'refresh-token' });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url === '/api/notes/' && requests.length === 1) {
      return new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 });
    }
    if (url === '/api/auth/token/refresh/') {
      return new Response(JSON.stringify({ access: 'new-access-token' }), { status: 200 });
    }
    return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
  };

  const result = await apiRequest('/notes/');

  assert.deepEqual(result, [{ id: 1 }]);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].options.headers.Authorization, 'Bearer expired-token');
  assert.equal(requests[1].url, '/api/auth/token/refresh/');
  assert.equal(requests[2].options.headers.Authorization, 'Bearer new-access-token');
  assert.equal(sessionStorage.getItem('cloudnotes_access'), 'new-access-token');
});

test('clearTokens removes access, refresh, and username values', () => {
  saveTokens({ access: 'access-token', refresh: 'refresh-token' });
  sessionStorage.setItem('cloudnotes_username', 'alice');

  clearTokens();

  assert.equal(sessionStorage.getItem('cloudnotes_access'), null);
  assert.equal(sessionStorage.getItem('cloudnotes_refresh'), null);
  assert.equal(sessionStorage.getItem('cloudnotes_username'), null);
});
