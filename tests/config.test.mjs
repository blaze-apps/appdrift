import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../api.js';

test('no key means the keyless client; a malformed key fails without printing it', async () => {
  for (const key of ['', undefined, '   ']) assert.equal(createApiClient({ APPDRIFT_API_KEY: key }).keyless, true);
  assert.equal(createApiClient({ APPDRIFT_API_KEY: 'fixture' }).keyless, false);
  assert.throws(() => createApiClient({ APPDRIFT_API_KEY: 'secret\nheader' }), error => /single line/.test(error.message) && !/secret/.test(error.message));
  // A keyless client refuses an account path before any request leaves the machine.
  await assert.rejects(createApiClient({ APPDRIFT_API_BASE: 'http://127.0.0.1:9' })('/v1/me'), /needs an AppDrift account/);
});
test('the advertised version is the package version', async () => {
  const { readFile } = await import('node:fs/promises');
  const { VERSION } = await import('../api.js');
  assert.equal(VERSION, JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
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
