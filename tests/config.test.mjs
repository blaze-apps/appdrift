import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../api.js';

test('missing or malformed credentials fail without printing secrets', () => {
  for (const key of ['', undefined, 'secret\nheader']) assert.throws(() => createApiClient({ APPDRIFT_API_KEY: key }), /APPDRIFT_API_KEY is required/);
});
test('unsafe API origins are rejected but HTTPS and loopback development work', () => {
  for (const base of ['http://example.com', 'https://user:password@example.com', 'file:///tmp/api', 'https://api.example.com?q=secret', 'https://api.example.com#secret', 'not-a-url']) {
    assert.throws(() => createApiClient({ APPDRIFT_API_KEY: 'fixture', APPDRIFT_API_BASE: base }));
  }
  for (const base of ['https://api.example.com', 'http://127.0.0.1:9000', 'http://localhost:9000', 'http://[::1]:9000']) assert.equal(typeof createApiClient({ APPDRIFT_API_KEY: 'fixture', APPDRIFT_API_BASE: base }), 'function');
});
test('invalid timeout values fail before launching the MCP server', () => {
  for (const ms of ['0', '900000', '-1', 'NaN', '1.5']) assert.throws(() => createApiClient({ APPDRIFT_API_KEY: 'fixture', APPDRIFT_REQUEST_TIMEOUT_MS: ms }), /1000 to 120000/);
});
