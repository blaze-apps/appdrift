import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { imageSize } from "image-size";
import { PublicError } from "./api.js";

const runtime = fileURLToPath(new URL("./runtime/", import.meta.url));
const MAX_BYTES = 3 * 1024 * 1024;
const post = (api, route, data) => api(route, { method: "POST", body: JSON.stringify(data) });
const options = async () => JSON.parse(await fs.readFile(path.join(runtime, "options.json"), "utf8"));
function imageData(buffer) {
  const png = buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (!buffer.length || buffer.length > MAX_BYTES || (!png && !jpeg)) throw new PublicError("Use PNG/JPEG captures of at most 3 MiB each.");
  let dimensions;
  try { dimensions = imageSize(buffer); } catch { throw new PublicError("A screenshot could not be read as a PNG/JPEG image."); }
  if (!dimensions.width || !dimensions.height || dimensions.width < 200 || dimensions.height < dimensions.width || Math.max(dimensions.width, dimensions.height) > 4096 || dimensions.width * dimensions.height > 12_000_000) throw new PublicError("Use portrait captures between 200 and 4096 pixels per side, at most 12 megapixels.");
  return { pixels: dimensions.width * dimensions.height, mime: png ? "image/png" : "image/jpeg", base64: buffer.toString("base64") };
}

export async function openRenderer() {
  const { chromium } = await import("playwright");
  let browser;
  try { browser = await chromium.launch({ headless: true, chromiumSandbox: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }); }
  catch { throw new PublicError("The local screenshot renderer could not start. Run npx -y https://appdrift.co/downloads/appdrift-mcp-0.5.0.tgz --install-browser once, then retry. On Linux, install Chromium system dependencies too."); }
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    // No live webpage, API key, cookies, or third-party network access enters Chromium.
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://appdrift-render.invalid") return route.abort();
      const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!/^(?:index\.html|renderer\.js|fonts\.css|fonts\/[a-z0-9-]+\.woff2|models\/iphone-16-pro\.glb)$/.test(relative)) return route.abort();
      const contentType = relative.endsWith(".html") ? "text/html" : relative.endsWith(".js") ? "text/javascript" : relative.endsWith(".css") ? "text/css" : relative.endsWith(".woff2") ? "font/woff2" : "model/gltf-binary";
      try { await route.fulfill({ status: 200, contentType, body: await fs.readFile(path.join(runtime, relative)) }); } catch { await route.abort(); }
    });
    await page.goto("http://appdrift-render.invalid/");
    return { close: () => browser.close(), render: payload => page.evaluate(async value => {
      const timeout = new Promise((_, reject) => setTimeout(() => reject(Error("Rendering timed out")), 60000));
      return Promise.race([globalThis.AppDriftScreenshot.render(value), timeout]);
    }, payload) };
  } catch (error) { await browser.close(); throw error; }
}

async function projectData(api, id) {
  const data = await api(`/v1/screenshots/projects/${encodeURIComponent(id)}`);
  if (!data?.project || !Array.isArray(data.designs) || !data.designs.length || data.designs.length > 8 || !Array.isArray(data.assetKeys) || data.assetKeys.length > 24) throw new PublicError("The saved screenshot project is incomplete.");
  const assets = {};
  let pixels = 0;
  for (let index = 0; index < data.assetKeys.length; index++) {
    const result = await api(`/v1/screenshots/projects/${encodeURIComponent(id)}/assets/${index}`);
    if (result.key !== data.assetKeys[index] || typeof result.image_base64 !== "string") throw new PublicError("A saved screenshot changed while loading. Retry the export.");
    const image = imageData(Buffer.from(result.image_base64, "base64"));
    pixels += image.pixels;
    if (pixels > 48_000_000) throw new PublicError("This project exceeds the local renderer limit of 48 megapixels across uploaded images.");
    assets[result.key] = `data:${image.mime};base64,${image.base64}`;
  }
  return { ...data, assets };
}
function editorUrl(project) { return `https://appdrift.co/dashboard/screenshot-generator/editor?project=${encodeURIComponent(project.id)}`; }
export async function callScreenshotTool(name, args, api) {
  if (name === "screenshot_options") return { ...(await options()), setup: "npx -y https://appdrift.co/downloads/appdrift-mcp-0.5.0.tgz --install-browser", account: "AppDrift API key on an eligible paid plan", token_cost: 0, limits: "3–8 portrait PNG/JPEG captures, up to 3 MiB each. Agent supplies captions. Source-language export only. Simulator capture and store publishing are separate." };
  if (name === "create_screenshot_project") {
    const slides = [];
    let pixels = 0;
    for (const slide of args.slides) {
      if (!path.isAbsolute(slide.image_path)) throw new PublicError("image_path must be an absolute path to a local PNG/JPEG capture.");
      const handle = await fs.open(slide.image_path, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => { throw new PublicError("A capture file could not be opened."); });
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > MAX_BYTES) throw new PublicError("Use PNG/JPEG files of at most 3 MiB each.");
        const image = imageData(await handle.readFile());
        pixels += image.pixels;
        if (pixels > 48_000_000) throw new PublicError("Use at most 48 megapixels across all captures.");
        const { image_path, ...copy } = slide;
        slides.push({ ...copy, image_base64: image.base64 });
      } finally { await handle.close(); }
    }
    const data = await post(api, "/v1/screenshots/projects", { ...args, slides });
    return { project_id: data.project.id, name: data.project.name, editor_url: editorUrl(data.project), replayed: data.replayed, token_cost: 0 };
  }
  if (name === "list_screenshot_projects") return api("/v1/screenshots/projects");
  const data = await projectData(api, args.project_id);
  const defaultDevice = data.project.platform === "ios" ? "iphone_16_pro_max" : "google_play_phone";
  const devices = name === "preview_screenshot_project" ? [args.device || defaultDevice] : args.devices || [defaultDevice];
  const supported = (await options()).devices.filter(device => device.platform === data.project.platform).map(device => device.id);
  if (devices.some(device => !supported.includes(device))) throw new PublicError("Choose devices for this project's platform from screenshot_options.");
  const renderer = await openRenderer();
  let directory;
  try {
    const language = data.project.settings.defaultLanguage || "en-US";
    if (name === "preview_screenshot_project") {
      const row = data.designs[(args.slide || 1) - 1];
      if (!row) throw new PublicError("This project does not contain that slide.");
      const result = await renderer.render({ row, device: devices[0], language, assets: data.assets, preview: true });
      return { content: [{ type: "image", mimeType: "image/png", data: result.base64 }, { type: "text", text: `${data.project.name}, screen ${args.slide || 1}. ${editorUrl(data.project)}` }] };
    }
    if (!path.isAbsolute(args.output_directory)) throw new PublicError("output_directory must be an absolute local path.");
    await fs.mkdir(args.output_directory, { recursive: true });
    directory = await fs.mkdtemp(path.join(args.output_directory, "appdrift-"));
    const files = [];
    for (const device of devices) for (const [index, row] of data.designs.entries()) {
      const image = await renderer.render({ row, device, language, assets: data.assets });
      const file = path.join(directory, `${device}-${String(index + 1).padStart(2, "0")}.png`);
      await fs.writeFile(file, Buffer.from(image.base64, "base64"), { flag: "wx" });
      files.push({ path: file, width: image.width, height: image.height });
    }
    const receipt = { request_id: randomUUID(), image_count: files.length, devices, languages: [language] };
    await fs.writeFile(path.join(directory, "export.json"), JSON.stringify({ project_id: args.project_id, files, receipt }, null, 2), { flag: "wx" });
    let recorded = true;
    try { await post(api, `/v1/screenshots/projects/${args.project_id}/exports`, receipt); } catch { recorded = false; }
    return { project_id: args.project_id, directory, files, export_recorded: recorded, ...(recorded ? {} : { warning: "Files are saved, but AppDrift could not confirm the export receipt. Do not rerender to recover these files." }), editor_url: editorUrl(data.project), token_cost: 0 };
  } catch (error) {
    if (error instanceof PublicError) throw error;
    throw new PublicError(`Screenshot rendering failed. Confirm the project contains uploaded PNG/JPEG images and supported native layers. No completed export was recorded.${directory ? ` Partial files may remain in ${directory}.` : ""}`);
  } finally { await renderer.close(); }
}
