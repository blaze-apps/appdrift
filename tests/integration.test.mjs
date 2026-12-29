const appUuid = '11111111-1111-4111-8111-111111111111';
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
    const call = { method: req.method, url: req.url, auth: req.headers.authorization, agent: req.headers['user-agent'], body: chunks.length ? JSON.parse(Buffer.concat(chunks)) : null };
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
  ['app_keywords', { app_id: appUuid }, 'GET', '/v1/apps/11111111-1111-4111-8111-111111111111/keywords'],
  ['app_opportunities', { app_id: appUuid }, 'GET', '/v1/apps/11111111-1111-4111-8111-111111111111/opportunities'],
  ['action_plan', {}, 'GET', '/v1/action-plan'],
  ['account_status', {}, 'GET', '/v1/me'],
  ['optimize_for_keyword', { app_id: appUuid, keyword: 'habit tracker', country: 'us' }, 'POST', '/v1/apps/11111111-1111-4111-8111-111111111111/optimize'],
  ['apply_optimization', { app_id: appUuid, fields: { subtitle: 'Build a daily habit' } }, 'POST', '/v1/apps/11111111-1111-4111-8111-111111111111/optimize/apply'],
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
  assert.equal(tools.length, 21);
  assert.equal(tools.find(x => x.name === 'account_status').annotations.readOnlyHint, true);
  assert.equal(tools.find(x => x.name === 'generate_metadata').annotations.readOnlyHint, false);
  assert.equal(tools.find(x => x.name === 'apply_optimization').annotations.destructiveHint, true);
  assert.match(tools.find(x => x.name === 'keyword_difficulty').description, /not measured search volume or ranking probability/);
});

test('bad inputs never reach the API or spend tokens', async t => {
  const { client, requests } = await fixture(t);
  const invalid = [
    ['app_keywords', { app_id: '../other' }], ['app_keywords', { app_id: -1 }],
    ['app_keywords', { app_id: 18 }], ['app_keywords', { app_id: '18' }],
    ['app_keywords', { app_id: '11111111-1111-1111-8111-111111111111' }],
    ['keyword_difficulty', { keyword: 'ab', platform: 'other' }],
    ['keyword_difficulty', { keyword: 'ab', country: 'usa' }],
    ['apply_optimization', { app_id: appUuid, fields: {} }], ['apply_optimization', { app_id: appUuid, fields: { rogue: 'value' } }],
    ['apply_optimization', { app_id: appUuid, fields: { title: 'x'.repeat(31) } }],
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
  const result = await client.callTool({ name: 'optimize_for_keyword', arguments: { app_id: appUuid, keyword: 'habit' } });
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
  const start = Date.now(); const result = await client.callTool({ name: 'optimize_for_keyword', arguments: { app_id: appUuid, keyword: 'habit' } });
  assert.equal(result.isError, true); assert.match(result.content[0].text, /timed out/); assert.match(result.content[0].text, /may have completed/); assert.equal(requests.length, 1); assert.ok(Date.now() - start < 5000);
});

test('oversized responses are rejected without unbounded buffering', async t => {
  const { client } = await fixture(t, (_req, res) => { res.end(JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) })); });
  const result = await client.callTool({ name: 'list_apps' }); assert.equal(result.isError, true); assert.match(result.content[0].text, /2 MB limit/);
});

test('missing draft returns an actionable message without raw backend content', async t => {
  const { client } = await fixture(t, (_req, res) => { res.writeHead(409); res.end(JSON.stringify({ error: 'NO_DRAFT_VERSION', message: secret })); });
  const result = await client.callTool({ name: 'apply_optimization', arguments: { app_id: appUuid, fields: { title: 'Habit' } } });
  assert.equal(result.isError, true); assert.match(result.content[0].text, /editable draft/); assert.doesNotMatch(result.content[0].text, /ad_live_/);
});

const freeCalls = [
  ['keyword_difficulty', { keyword: 'habit & focus', platform: 'android', country: 'de' }, '/public/keyword-difficulty/check?keyword=habit+%26+focus&platform=android&country=de'],
  ['find_app', { query: 'habit tracker', country: 'GB' }, '/public/aso-score/search?platform=ios&country=gb&q=habit+tracker'],
  ['listing_score', { store_id: '389801252' }, '/public/aso-score/389801252?platform=ios'],
  ['listing_score', { store_id: 'com.example.app' }, '/public/aso-score/com.example.app?platform=android'],
  ['check_keyword_rank', { keyword: 'habit tracker', store_id: '389801252', country: 'us' }, '/public/rank-check?platform=ios&country=us&keyword=habit+tracker&storeId=389801252'],
  ['keyword_suggestions', { seed: 'habit', platform: 'android' }, '/public/keyword-suggestions?platform=android&country=us&seed=habit'],
  ['check_app_name', { name: 'Folio Notes' }, '/public/name-check?platform=ios&country=us&name=Folio+Notes'],
  ['competitor_keywords', { store_id: 'com.example.app', platform: 'android' }, '/public/competitor-keywords?platform=android&country=us&storeId=com.example.app'],
];
for (const [name, args, url] of freeCalls) test(`keyless ${name} reads the public lookup without credentials`, async t => {
  const { client, requests } = await fixture(t, null, { APPDRIFT_API_KEY: '' });
  const result = await client.callTool({ name, arguments: args });
  assert.notEqual(result.isError, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'GET'); assert.equal(requests[0].url, url);
  assert.equal(requests[0].auth, undefined);
  assert.match(requests[0].agent, /^appdrift-mcp\/\d+\.\d+\.\d+$/);
});

test('without a key only the free read-only lookups are advertised, and account tools explain what is missing', async t => {
  const { client, requests, stderr } = await fixture(t, null, { APPDRIFT_API_KEY: '' });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['check_app_name', 'check_keyword_rank', 'competitor_keywords', 'find_app', 'keyword_difficulty', 'keyword_suggestions', 'listing_score', 'screenshot_options']);
  for (const tool of tools) { assert.equal(tool.annotations.readOnlyHint, true, tool.name); assert.equal(tool.annotations.destructiveHint, false, tool.name); }
  for (const name of ['account_status', 'list_apps', 'generate_metadata']) {
    const result = await client.callTool({ name, arguments: name === 'generate_metadata' ? { app_name: 'Habit', app_description: 'A daily habit tracker with reminders.' } : {} });
    assert.equal(result.isError, true); assert.match(result.content[0].text, /needs an AppDrift account/);
  }
  assert.equal((await client.callTool({ name: 'unknown_tool', arguments: {} })).isError, true);
  assert.equal(requests.length, 0);
  assert.match(stderr(), /free store lookups only/);
});

test('free lookups reject malformed input before any request and explain the public budget on 429', async t => {
  const { client, requests } = await fixture(t, (_req, res) => { res.writeHead(429, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'rate' })); }, { APPDRIFT_API_KEY: '' });
  const invalid = [
    ['listing_score', { store_id: '../v1/me' }], ['listing_score', { store_id: 'a b' }], ['listing_score', {}],
    ['check_keyword_rank', { keyword: 'x'.repeat(51), store_id: '1' }], ['check_keyword_rank', { keyword: 'habit' }],
    ['find_app', { query: 'a' }], ['keyword_suggestions', { seed: 'habit', country: 'usa' }], ['check_app_name', { name: 'x'.repeat(51) }],
    ['competitor_keywords', { store_id: '1', extra: true }],
  ];
  for (const [name, args] of invalid) assert.equal((await client.callTool({ name, arguments: args })).isError, true, `${name} ${JSON.stringify(args)}`);
  assert.equal(requests.length, 0);
  const limited = await client.callTool({ name: 'find_app', arguments: { query: 'habit' } });
  assert.equal(limited.isError, true); assert.match(limited.content[0].text, /free lookup budget/);
});

test('with a key the free lookups stay available and keyword_difficulty keeps the account route', async t => {
  const { client, requests } = await fixture(t);
  await client.callTool({ name: 'find_app', arguments: { query: 'habit' } });
  await client.callTool({ name: 'keyword_difficulty', arguments: { keyword: 'habit' } });
  assert.deepEqual(requests.map(call => call.url), ['/public/aso-score/search?platform=ios&country=us&q=habit', '/v1/keyword-difficulty?keyword=habit&platform=ios&country=us']);
});

test('screenshot options need no account or network request', async t => {
  const { client, requests } = await fixture(t, null, { APPDRIFT_API_KEY: '' });
  const result = await client.callTool({ name: 'screenshot_options', arguments: {} });
  assert.notEqual(result.isError, true);
  const data = JSON.parse(result.content[0].text);
  assert.deepEqual(data.devices.map(x => [x.width, x.height]), [[1320,2868],[1284,2778],[1080,1920]]);
  assert.match(data.setup, /0\.5\.0\.tgz --install-browser/); assert.equal(requests.length, 0);
});

test('screenshot create forwards validated capture bytes once and returns the saved editor link', async t => {
  const imagePath = fileURLToPath(new URL('./fixtures/capture.png', import.meta.url));
  const { client, requests } = await fixture(t, (_req, res, call) => {
    assert.equal(call.url, '/v1/screenshots/projects');
    assert.equal(call.body.request_id, appUuid);
    for (const slide of call.body.slides) {
      assert.equal(slide.image_path, undefined);
      assert.equal(Buffer.from(slide.image_base64, 'base64').toString('hex', 0, 8), '89504e470d0a1a0a');
    }
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: { project: { id: appUuid, name: 'Fixture' }, replayed: false } }));
  });
  const result = await client.callTool({ name: 'create_screenshot_project', arguments: { request_id: appUuid, name: 'Fixture', platform: 'ios', slides: ['One','Two','Three'].map(headline => ({ image_path: imagePath, headline })) } });
  assert.notEqual(result.isError, true); assert.equal(requests.length, 1);
  assert.equal(JSON.parse(result.content[0].text).editor_url, `https://appdrift.co/dashboard/screenshot-generator/editor?project=${appUuid}`);
});

test('screenshot create rejects invalid capture paths and bytes before upload', async t => {
  const { client, requests } = await fixture(t);
  for (const image_path of ['relative.png', fileURLToPath(new URL('../package.json', import.meta.url))]) {
    const result = await client.callTool({ name: 'create_screenshot_project', arguments: { request_id: appUuid, name: 'Fixture', platform: 'ios', slides: ['One','Two','Three'].map(headline => ({ image_path, headline })) } });
    assert.equal(result.isError, true);
  }
  assert.equal(requests.length, 0);
});
