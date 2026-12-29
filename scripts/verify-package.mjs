import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile, rm, stat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.resolve(process.argv[2] || path.join(root, ".package-output"));
await mkdir(output, { recursive: true });
const clean = await mkdtemp(path.join(tmpdir(), "appdrift-mcp-install-"));
function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, ...options, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", data => { stdout += data; });
    child.stderr.on("data", data => { stderr += data; });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`${command} exited ${code}\n${stdout}\n${stderr}`)));
  });
}

let http;
try {
  const packed = await run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", output]);
  const [manifest] = JSON.parse(packed.stdout);
  const runtimeFiles = (await readdir(path.join(root, "runtime"), { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => path.relative(root, path.join(entry.parentPath, entry.name)));
  const expectedFiles = ["LICENSE", "README.md", "api.js", "index.js", "npm-shrinkwrap.json", "package.json", "server.json", "tools.js", "screenshot-tools.js", "screenshots.js", ...runtimeFiles];
  assert.deepEqual(manifest.files.map(file => file.path).sort(), expectedFiles.sort(), "package contains only the reviewed wrapper and locked runtime dependencies");
  const archive = path.join(output, manifest.filename);
  const bytes = await readFile(archive);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const entries = (await run("tar", ["-tzf", archive])).stdout.trim().split("\n");
  for (const entry of entries) {
    assert.ok(entry.startsWith("package/") && !entry.includes(".."));
    if (!/\.(?:js|json|md|txt|html|css)$|LICENSE|CREDITS/.test(entry)) continue;
    const content = (await run("tar", ["-xOzf", archive, entry])).stdout;
    assert.doesNotMatch(content, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|ad_live_(?!your_key_here)[A-Za-z0-9]{12,}|\/Users\/|\/private\/tmp\//, `no credentials or private filesystem locations in ${entry}`);
  }
  const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  const registry = JSON.parse(await readFile(path.join(root, "server.json"), "utf8"));
  assert.equal(pkg.mcpName, registry.name);
  assert.equal(pkg.version, registry.version);
  assert.equal(registry.packages[0].identifier, pkg.name);
  assert.equal(registry.packages[0].version, pkg.version);
  assert.equal(registry.packages[0].environmentVariables[0].isSecret, true);
  let downloads = 0;
  let npxAuthenticatedRead = false;
  http = createServer((req, res) => {
    if (req.url === "/v1/me") {
      npxAuthenticatedRead = req.headers.authorization === "Bearer fixture-only-not-a-production-key";
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: { plan: "verification fixture", tokens_remaining: 0 } }));
      return;
    }
    if (req.url !== `/${manifest.filename}`) { res.writeHead(404); res.end(); return; }
    downloads++;
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": bytes.length });
    res.end(bytes);
  });
  await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${http.address().port}/${manifest.filename}`;
  const install = await run("npm", ["install", "--prefix", clean, "--ignore-scripts", "--no-audit", "--no-fund", url]);
  assert.ok(downloads > 0, "archive actually installed through the HTTP URL");
  const installedRoot = path.join(clean, "node_modules", pkg.name);
  for (const filename of expectedFiles) {
    assert.deepEqual(await readFile(path.join(installedRoot, filename)), await readFile(path.join(root, filename)), `installed ${filename} matches reviewed source`);
  }
  const executable = path.join(clean, "node_modules", ".bin", "appdrift-mcp");
  assert.ok((await stat(executable)).mode & 0o111, "installed binary is executable");
  const integration = await run(process.execPath, ["--test", "tests/integration.test.mjs", "tests/screenshot-render.test.mjs"], { env: { ...process.env, APPDRIFT_TEST_ENTRY: executable } });
  const npxClient = new Client({ name: "appdrift-npx-installer-verifier", version: "1.0.0" });
  const npxTransport = new StdioClientTransport({
    command: "npx", args: ["--cache", path.join(clean, "fresh-npx-cache"), "-y", url],
    env: { APPDRIFT_API_KEY: "fixture-only-not-a-production-key", APPDRIFT_API_BASE: `http://127.0.0.1:${http.address().port}` }, stderr: "pipe",
  });
  let npxStderr = "";
  npxTransport.stderr.on("data", chunk => { npxStderr += chunk; });
  try {
    await npxClient.connect(npxTransport, { timeout: 120000 });
    assert.equal((await npxClient.listTools()).tools.length, 21);
    const result = await npxClient.callTool({ name: "account_status" });
    assert.notEqual(result.isError, true);
    assert.equal(JSON.parse(result.content[0].text).plan, "verification fixture");
    assert.ok(npxAuthenticatedRead, "documented npx URL setup made an authenticated fixture read");
    assert.doesNotMatch(npxStderr, /fixture-only-not-a-production-key/);
  } finally {
    await npxClient.close();
  }
  await writeFile(path.join(output, "clean-install.log"), install.stdout + install.stderr);
  await writeFile(path.join(output, "installed-integration.log"), integration.stdout + integration.stderr);
  await writeFile(`${archive}.sha256`, `${sha256}  ${manifest.filename}\n`);
  const report = { verifiedAt: new Date().toISOString(), name: pkg.name, version: pkg.version, sha256, archiveBytes: bytes.length, unpackedSize: manifest.unpackedSize, files: expectedFiles, integrity: manifest.integrity, httpDownloads: downloads, cleanInstall: "passed", stdioIntegration: "passed", documentedNpxUrlInstall: "passed with fresh npm cache and authenticated fixture read", npmPublication: "not performed", officialRegistryPublication: "not performed" };
  await writeFile(path.join(output, "package-verification.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (http) { http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); }
  await rm(clean, { recursive: true, force: true });
}
