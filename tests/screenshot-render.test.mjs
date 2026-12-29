import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const moduleUrl = process.env.APPDRIFT_TEST_ENTRY ? pathToFileURL(path.join(path.dirname(await fs.realpath(process.env.APPDRIFT_TEST_ENTRY)), 'screenshots.js')) : new URL('../screenshots.js', import.meta.url);
const { callScreenshotTool, openRenderer } = await import(moduleUrl);
const capture = await fs.readFile(new URL('./fixtures/capture.png', import.meta.url));
const id = '11111111-1111-4111-8111-111111111111';
const assets = { 'screenshots/1/capture.png': `data:image/png;base64,${capture.toString('base64')}` };
function fixture(platform) {
  return JSON.parse(readFileSync(new URL('./fixtures/' + platform + '.json', import.meta.url), 'utf8'));
}
function png(bytes, width, height) {
  assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16), width); assert.equal(bytes.readUInt32BE(20), height);
  assert.equal(bytes[25], 2, 'Apple PNG contains RGB channels only, no alpha');
  assert.ok(bytes.length > 10000, 'render contains composed artwork');
}
test('real local browser renders all three store presets from saved designs and rejects unavailable artwork', { timeout: 120000 }, async t => {
  const renderer = await openRenderer(); t.after(() => renderer.close());
  for (const [platform, device, width, height] of [['ios', 'iphone_16_pro_max', 1320, 2868], ['ios', 'iphone_14_plus', 1284, 2778], ['android', 'google_play_phone', 1080, 1920]]) {
    const data = fixture(platform);
    const output = await renderer.render({ row: data.designs[0], device, language: 'en-US', assets });
    assert.equal(output.width, width); assert.equal(output.height, height);
    png(Buffer.from(output.base64, 'base64'), width, height);
  }
  await assert.rejects(renderer.render({ row: fixture('ios').designs[0], device: 'iphone_16_pro_max', language: 'en-US', assets: {} }), /unavailable/);
});
test('preview returns an MCP image; export preserves existing files and records only after every RGB PNG exists', { timeout: 120000 }, async t => {
  const data = fixture('ios');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'appdrift-render-test-'));
  t.after(() => fs.rm(directory, { force: true, recursive: true }));
  await fs.writeFile(path.join(directory, 'keep.txt'), 'existing user file');
  let receipts = 0;
  const api = async (url, init) => {
    if (url.endsWith('/exports')) {
      receipts++;
      const receipt = JSON.parse(init.body);
      const folders = (await fs.readdir(directory)).filter(name => name.startsWith('appdrift-'));
      assert.equal(folders.length, 1);
      const files = await fs.readdir(path.join(directory, folders[0]));
      assert.equal(files.filter(name => name.endsWith('.png')).length, data.designs.length);
      assert.equal(receipt.image_count, data.designs.length);
      return { recorded: true };
    }
    if (url.endsWith('/assets/0')) return { key: Object.keys(assets)[0], image_base64: capture.toString('base64') };
    return data;
  };
  const preview = await callScreenshotTool('preview_screenshot_project', { project_id: id }, api);
  assert.equal(preview.content[0].type, 'image'); png(Buffer.from(preview.content[0].data, 'base64'), 480, Math.round(2868 / 1320 * 480));
  assert.equal(receipts, 0);
  const exported = await callScreenshotTool('export_screenshot_project', { project_id: id, output_directory: directory }, api);
  assert.equal(exported.export_recorded, true); assert.equal(receipts, 1);
  assert.equal(await fs.readFile(path.join(directory, 'keep.txt'), 'utf8'), 'existing user file');
  for (const file of exported.files) png(await fs.readFile(file.path), 1320, 2868);
});
