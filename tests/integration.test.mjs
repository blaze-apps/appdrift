import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = process.env.APPDRIFT_TEST_ENTRY || fileURLToPath(new URL('../index.js', import.meta.url));
const secret = 'ad_live_test_fixture_never_a_real_key';
async function fixture(t, responder = null, extra = {}) {
  const requests = [];
  const http = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const call = { method: req.method, url: req.url, auth: req.headers.authorization, body: chunks.length ? JSON.parse(Buffer.concat(chunks)) : null };
    requests.push(call);
    if (responder) return responder(req, res, call);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: { method: call.method, url: call.url, body: call.body } }));
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  const client = new Client({ name: 'appdrift-package-verifier', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry], env: { APPDRIFT_API_KEY: secret, APPDRIFT_API_BASE: `http://127.0.0.1:${http.address().port}`, ...extra }, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk.toString(); });
  t.after(async () => { await client.close(); http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); assert.ok(!stderr.includes(secret), 'secret stays out of stderr'); });
  await client.connect(transport);
  return { client, requests, stderr: () => stderr };
}

const calls = [
  ['keyword_difficulty', { keyword: 'habit & focus', platform: 'android', country: 'de' }, 'GET', '/v1/keyword-difficulty?keyword=habit+%26+focus&platform=android&country=de'],
  ['list_apps', {}, 'GET', '/v1/apps'],
  ['app_keywords', { app_id: 12 }, 'GET', '/v1/apps/12/keywords'],
  ['app_opportunities', { app_id: 12 }, 'GET', '/v1/apps/12/opportunities'],
  ['action_plan', {}, 'GET', '/v1/action-plan'],
  ['account_status', {}, 'GET', '/v1/me'],
  ['optimize_for_keyword', { app_id: 12, keyword: 'habit tracker', country: 'us' }, 'POST', '/v1/apps/12/optimize'],
  ['apply_optimization', { app_id: 12, fields: { subtitle: 'Build a daily habit' } }, 'POST', '/v1/apps/12/optimize/apply'],
  ['generate_metadata', { app_name: 'Habit', app_description: 'A daily habit tracker with personal reminders.', fields: ['subtitle'] }, 'POST', '/v1/generate-metadata'],
  ['translate_metadata', { field: 'subtitle', text: 'Build a daily habit', target_languages: ['de-DE', 'ja'] }, 'POST', '/v1/translate'],
];
for (const [name, args, method, url] of calls) test(`real stdio ${name} forwards exact authenticated API request`, async t => {
  const { client, requests } = await fixture(t);
  const result = await client.callTool({ name, arguments: args });
  assert.notEqual(result.isError, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, method); assert.equal(requests[0].url, url); assert.equal(requests[0].auth, `Bearer ${secret}`);
  if (method === 'POST') { const { app_id, ...expected } = args; assert.deepEqual(requests[0].body, expected); }
  assert.equal(JSON.parse(result.content[0].text).url, url);
});

test('advertised tools distinguish reads, paid actions and draft overwrite', async t => {
  const { client } = await fixture(t); const { tools } = await client.listTools();
  assert.equal(tools.length, 10);
  assert.equal(tools.find(x => x.name === 'account_status').annotations.readOnlyHint, true);
  assert.equal(tools.find(x => x.name === 'generate_metadata').annotations.readOnlyHint, false);
  assert.equal(tools.find(x => x.name === 'apply_optimization').annotations.destructiveHint, true);
  assert.match(tools.find(x => x.name === 'keyword_difficulty').description, /not measured search volume or ranking probability/);
});

test('bad inputs never reach the API or spend tokens', async t => {
  const { client, requests } = await fixture(t);
  const invalid = [
    ['app_keywords', { app_id: '../other' }], ['app_keywords', { app_id: -1 }],
    ['keyword_difficulty', { keyword: 'ab', platform: 'other' }],
    ['keyword_difficulty', { keyword: 'ab', country: 'usa' }],
    ['apply_optimization', { app_id: 2, fields: {} }], ['apply_optimization', { app_id: 2, fields: { rogue: 'value' } }],
    ['apply_optimization', { app_id: 2, fields: { title: 'x'.repeat(31) } }],
    ['generate_metadata', { app_name: 'Habit', app_description: 'short' }],
    ['generate_metadata', { app_name: 'Habit', app_description: 'A daily habit tracker with reminders.', platform: 'android', fields: ['subtitle'] }],
    ['generate_metadata', { app_name: 'x'.repeat(31), app_description: 'A daily habit tracker with reminders.' }],
    ['translate_metadata', { field: 'unknown', text: 'hi', target_languages: ['de'] }],
    ['translate_metadata', { field: 'subtitle', text: 'hi', target_languages: ['de','de'] }],
    ['translate_metadata', { field: 'subtitle', text: 'hi', target_languages: ['../file'] }],
    ['translate_metadata', { field: 'subtitle', text: 'hi', target_languages: Array.from({ length: 16 }, (_, i) => `en-${String(i).padStart(2,'0')}`) }],
    ['list_apps', { key: secret }], ['unknown_tool', {}],
  ];
  for (const [name, args] of invalid) assert.equal((await client.callTool({ name, arguments: args })).isError, true, name);
  assert.equal(requests.length, 0);
});

test('provider error details and credentials never reach clients', async t => {
  const { client } = await fixture(t, (_req, res) => { res.writeHead(500); res.end(JSON.stringify({ error: secret, message: 'private prompt and provider detail' })); });
  const result = await client.callTool({ name: 'optimize_for_keyword', arguments: { app_id: 1, keyword: 'habit' } });
  assert.equal(result.isError, true); assert.match(result.content[0].text, /may have completed/); assert.doesNotMatch(result.content[0].text, /ad_live_|private prompt/);
});

test('invalid JSON is an error instead of a fake successful empty result', async t => {
  const { client } = await fixture(t, (_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>Unavailable</html>'); });
  const result = await client.callTool({ name: 'list_apps' }); assert.equal(result.isError, true); assert.match(result.content[0].text, /unreadable/);
});

test('remote redirects are not followed with account credentials', async t => {
  let leaked = 0; const target = createServer((_req, res) => { leaked++; res.end('{}'); });
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => target.close(resolve)));
  const { client, requests } = await fixture(t, (_req, res) => { res.writeHead(307, { Location: `http://127.0.0.1:${target.address().port}/leak` }); res.end(); });
  const result = await client.callTool({ name: 'list_apps' }); assert.equal(result.isError, true); assert.equal(requests.length, 1); assert.equal(leaked, 0);
});

test('timeout is bounded and a paid action is never retried automatically', async t => {
  const { client, requests } = await fixture(t, () => {}, { APPDRIFT_REQUEST_TIMEOUT_MS: '1000' });
  const start = Date.now(); const result = await client.callTool({ name: 'optimize_for_keyword', arguments: { app_id: 1, keyword: 'habit' } });
  assert.equal(result.isError, true); assert.match(result.content[0].text, /timed out/); assert.match(result.content[0].text, /may have completed/); assert.equal(requests.length, 1); assert.ok(Date.now() - start < 5000);
});

test('oversized responses are rejected without unbounded buffering', async t => {
  const { client } = await fixture(t, (_req, res) => { res.end(JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) })); });
  const result = await client.callTool({ name: 'list_apps' }); assert.equal(result.isError, true); assert.match(result.content[0].text, /2 MB limit/);
});

test('missing draft returns an actionable message without raw backend content', async t => {
  const { client } = await fixture(t, (_req, res) => { res.writeHead(409); res.end(JSON.stringify({ error: 'NO_DRAFT_VERSION', message: secret })); });
  const result = await client.callTool({ name: 'apply_optimization', arguments: { app_id: 1, fields: { title: 'Habit' } } });
  assert.equal(result.isError, true); assert.match(result.content[0].text, /editable draft/); assert.doesNotMatch(result.content[0].text, /ad_live_/);
});
