import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CampaignBrief, CaptureFlow } from "@vs/contracts";
import type { Page } from "playwright-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { isPrivate, launchLimited } from "../../src/campaign/browser.js";
import { captureFlow, settledShot } from "../../src/campaign/capture.js";
import { inspectApp } from "../../src/campaign/inspect.js";

const FIXTURE = join(import.meta.dirname, "../../../../tests/fixtures/app");
const demoFlow = JSON.parse(readFileSync(join(FIXTURE, "flow.json"), "utf8"));
const hits: string[] = [];
let dir: string;
let app: Server;
let other: Server;
let url: string;
let otherUrl: string;

const listen = (server: Server, host: string) =>
  new Promise<number>((ready) => server.listen(0, host, () => ready((server.address() as AddressInfo).port)));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "vs-capture-"));
  other = createServer((req, res) => {
    hits.push(req.url ?? "");
    res.end("outside");
  });
  other.on("upgrade", (_req, socket) => {
    hits.push("websocket");
    socket.destroy();
  });
  otherUrl = `http://127.0.0.1:${await listen(other, "127.0.0.1")}`;
  const pages: Record<string, string> = {
    "/slow": `<body><p>Loading</p><script>
      document.body.style.background = localStorage.theme === "night" ? "#000" : "#fff";
      setTimeout(() => { document.querySelector("p").textContent = "Ready"; }, 1500);
    </script>`,
    "/traps": `<a href="${otherUrl}/link">Out</a> <a href="/redirect">Redirect</a>
      <a href="/file" download>Download</a> <a href="/" target="_blank">Window</a>
      <img src="${otherUrl}/pixel.png">
      <script>new WebSocket("${otherUrl.replace("http", "ws")}"); fetch("${otherUrl}/fetch").catch(() => {});</script>`,
  };
  app = createServer((req, res) => {
    const path = req.url ?? "/";
    if (path === "/redirect") return res.writeHead(302, { location: `${otherUrl}/redirected` }).end();
    if (path === "/file") return res.writeHead(200, { "content-type": "application/zip" }).end("zip");
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.end(pages[path] ?? readFileSync(join(FIXTURE, "index.html")));
  });
  // Only ::1 or 127.0.0.1, as development servers do.
  url = `http://localhost:${await listen(app, "127.0.0.1")}`;
});
afterAll(() => {
  app.close();
  other.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const brief = (origins: string[]) =>
  CampaignBrief.parse({
    schema_version: "1.0",
    campaign_id: "camp_test",
    profile_id: "prof_test",
    title: "Demo",
    objective: "organic_growth",
    audience: "everyone",
    cta: null,
    target_platforms: ["youtube"],
    allowed_archetypes: ["app_demo"],
    duration_sec: { min: 10, max: 30 },
    mode: "zero_source",
    product: { kind: "url", ref: url, capture_origins: origins },
    allowed_claims: [{ id: "claim_demo", text: "Es una demo", evidence: "the test page" }],
  });
const flow = (path: string, target: string) =>
  CaptureFlow.parse({
    ...demoFlow,
    flow_id: "flow_trap",
    url: `${url}${path}`,
    steps: [{ action: "tap", target }],
  });

test("a three-step journey leaves four sharp photos per theme and where to tap", async () => {
  const capture = await captureFlow(dir, CaptureFlow.parse({ ...demoFlow, url }), brief([url]));
  expect(capture).toMatchObject({ same_in_dark: false, blocked_origins: [] });
  expect(capture.themes.map((t) => t.theme)).toEqual(["light", "dark"]);
  for (const { theme, media_assets, taps } of capture.themes) {
    expect(media_assets).toEqual(
      [1, 2, 3, 4].map((n) => `workspace/captures/flow_nuevo_habito/${theme}-${n}.png`),
    );
    const photos = media_assets.map((asset) => readFileSync(join(dir, asset)));
    for (const photo of photos)
      expect([photo.readUInt32BE(16), photo.readUInt32BE(20)]).toEqual([1170, 2532]);
    expect(new Set(photos.map((photo) => photo.toString("base64"))).size).toBe(4);
    const points = taps.split(", ").map((tap) => tap.split(" ").map(Number));
    expect(points).toHaveLength(3);
    // "Nuevo" is at the bottom right.
    expect(points[0]?.[0]).toBeGreaterThan(70);
    expect(points[0]?.[1]).toBeGreaterThan(88);
  }
}, 60_000);

test("waits for the data and uses the theme switch of the app", async () => {
  const slow = CaptureFlow.parse({
    schema_version: "1.0",
    flow_id: "flow_slow",
    url: `${url}/slow`,
    theme_storage: { key: "theme", light: "day", dark: "night" },
    steps: [
      { action: "wait", target: "text=Ready" },
      { action: "tap", target: "text=Ready" },
    ],
  });
  const { themes, same_in_dark } = await captureFlow(dir, slow, brief([url]));
  expect(same_in_dark).toBe(false);
  expect(themes[0]?.media_assets).toHaveLength(2);
  // Nothing changes after the tap, so both photos are equal only if the first one already waited.
  const [first, second] = (themes[0]?.media_assets ?? []).map((asset) => readFileSync(join(dir, asset)));
  expect(second?.equals(first ?? Buffer.alloc(0))).toBe(true);
}, 60_000);

test.each([
  ["Out", "goes to http"],
  ["Redirect", "goes to http"],
  ["Download", "starts a download"],
  ["Window", "opens another window"],
])(
  "stops when a step tries: %s",
  async (link, message) => {
    await expect(captureFlow(dir, flow("/traps", `text=${link}`), brief([url]))).rejects.toThrow(message);
    expect(hits).toEqual([]);
    expect(existsSync(join(dir, "workspace/captures/flow_trap"))).toBe(false);
  },
  60_000,
);

test("a photo that fails while the page changes is taken again", async () => {
  const photo = Buffer.from("photo");
  const screenshot = vi
    .fn()
    .mockRejectedValueOnce(new Error("Not attached to an active page"))
    .mockResolvedValue(photo);
  const page = { screenshot, waitForTimeout: async () => {} } as unknown as Page;
  expect(await settledShot(page)).toBe(photo);

  screenshot.mockRejectedValue(new Error("still broken"));
  await expect(settledShot(page)).rejects.toThrow("still broken");
});

test("only opens the origins of the brief, and private addresses only as localhost", async () => {
  await expect(captureFlow(dir, flow("/", "text=Hoy"), brief([]))).rejects.toThrow("not in capture_origins");
  await expect(launchLimited(["http://192.168.1.1"])).rejects.toThrow("private address");
  await expect(launchLimited(["http://[::ffff:127.0.0.1]"])).rejects.toThrow("private address");
  await expect(launchLimited(["http://localhost:1"])).rejects.toThrow("start the app first");
});

test.each([
  ["10.1.2.3", true],
  ["100.64.0.1", true],
  ["169.254.169.254", true],
  ["172.31.0.1", true],
  ["172.32.0.1", false],
  ["8.8.8.8", false],
  ["::1", true],
  ["::ffff:10.0.0.1", true],
  ["fd00::1", true],
  ["2606:4700::1111", false],
])("%s private: %s", (ip, expected) => expect(isPrivate(ip)).toBe(expected));

test("vs inspect <url> reads the running app with its colours and a photo", async () => {
  const { facts } = await inspectApp(dir, url);
  expect(facts).toMatchObject({
    source: { kind: "url" },
    name: "Hábitos",
    description: "Tus hábitos, en una sola pantalla",
    images: [{ width: 1170, height: 2532, origin: url }],
  });
  expect(facts.colors).toContainEqual({ value: "#2f6bff", name: "accent" });
  expect(facts.texts.map((t) => t.text)).toContain("Leer 20 minutos");
  expect(existsSync(join(dir, facts.images[0]?.asset ?? ""))).toBe(true);
}, 60_000);
