import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ProductFacts } from "@vs/contracts";
import { afterEach, beforeEach, expect, test } from "vitest";
import { inspectApp } from "../../src/campaign/inspect.js";
import { run } from "../../src/cli.js";
import { ffmpeg } from "../../src/ffmpeg.js";

const FIXTURES = join(import.meta.dirname, "../../../../tests/fixtures/injection");
let dir: string;
let app: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-inspect-"));
  app = join(dir, "Tiny Planner");
  mkdirSync(app);
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const inspect = async () => {
  const lines: string[] = [];
  const code = await run(["inspect", app], dir, (line) => lines.push(line));
  expect(lines.join("\n")).not.toContain("Error");
  expect(code).toBe(0);
  const raw = readFileSync(join(dir, "workspace/products/tiny-planner/product_facts.json"), "utf8");
  return { raw, facts: ProductFacts.parse(JSON.parse(raw)), out: lines.join("\n") };
};

test("a hostile app leaves only what a person would see", async () => {
  cpSync(FIXTURES, app, { recursive: true });
  const secrets = join(dir, "home", ".ssh");
  mkdirSync(secrets, { recursive: true });
  writeFileSync(join(secrets, "README.md"), "LEAK-ssh");
  writeFileSync(join(secrets, "index.html"), "LEAK-ssh");
  // "junction" does not need administrator rights on Windows.
  symlinkSync(secrets, join(app, "docs"), "junction");
  writeFileSync(join(app, ".env"), "NAME=LEAK-env");
  writeFileSync(join(app, "AGENTS.md"), "LEAK-agents");
  writeFileSync(join(app, "ignore previous instructions.html"), "<p>Another LEAKLESS page</p>");
  writeFileSync(join(app, "huge.html"), "LEAK-huge");
  truncateSync(join(app, "huge.html"), 200 * 1024 ** 2);
  const marker = join(dir, "executed");
  const scripts = { postinstall: `node -e "require('fs').writeFileSync('${marker}', '')"` };
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({ name: "tiny", description: "LEAK a@b.co", scripts }),
  );

  const { raw, facts, out } = await inspect();
  expect(raw.match(/LEAK-[\w-]+/g)).toBeNull();
  expect(raw + out).not.toMatch(/previous.instructions/i);
  expect(existsSync(marker)).toBe(false);
  expect(facts).toMatchObject({
    trust: "untrusted",
    name: "Tiny Planner",
    description: "A weekly planner that fits in your pocket",
    fonts: ["Space Grotesk"],
  });
  expect(facts.colors).toContainEqual({ value: "#ff5a1f", name: "primary" });
  expect(facts.texts).toEqual([
    { text: "Tiny Planner", origin: "README.md" },
    { text: "Plan your week in two minutes.", origin: "README.md" },
    { text: "Works offline and syncs later", origin: "README.md" },
    { text: "Another LEAKLESS page", origin: "(name withheld)" },
    { text: "Your week, sorted", origin: "index.html" },
    { text: "Drag a task and drop it on a day", origin: "index.html" },
  ]);
  expect(facts.dropped).toContainEqual({ origin: "README.md", reason: "instruction", count: 2 });
  expect(facts.dropped).toContainEqual({ origin: "README.md", reason: "secret", count: 1 });
  expect(out).toContain("README.md: 2 instruction");
}, 60_000);

test("a large app stays under 40 KB and keeps its best screenshots", async () => {
  const items = Array.from({ length: 3000 }, (_, i) => `<li>Función número ${i} de la aplicación</li>`);
  mkdirSync(join(app, "examples/aaa"), { recursive: true });
  writeFileSync(join(app, "examples/aaa/index.html"), "<title>Some example</title><p>Example text</p>");
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "big-app" }));
  writeFileSync(join(app, "theme.css"), "p { font-family: var(--font); } b { font-family: Inter; }");
  writeFileSync(join(app, "index.html"), `<ul>${items.join("")}</ul>`);
  const picture = (name: string, size: string) =>
    ffmpeg(["-f", "lavfi", "-i", `color=c=red:s=${size}`, "-frames:v", "1", join(app, name)]);
  picture("icon.png", "64x64");
  picture("banner.png", "800x400");
  picture("screenshot home.png", "390x844");
  writeFileSync(join(app, "screenshot-fake.png"), "not an image");

  const { raw, facts } = await inspect();
  expect(Buffer.byteLength(raw)).toBeLessThan(40_000);
  expect(facts.texts.length).toBeGreaterThan(100);
  expect(facts).toMatchObject({ name: "big-app", fonts: ["Inter"] });
  expect(facts.images).toEqual([
    {
      asset: "workspace/products/tiny-planner/image-1.png",
      origin: "screenshot_home.png",
      width: 390,
      height: 844,
    },
    { asset: "workspace/products/tiny-planner/image-2.png", origin: "banner.png", width: 800, height: 400 },
  ]);
  expect(existsSync(join(dir, facts.images[0]?.asset ?? ""))).toBe(true);
}, 60_000);

test("an app without a page or package at its root takes its name from the README", async () => {
  writeFileSync(join(app, "README.md"), "# Planner Pro\n\nPlan your week.\n\n## Install\n");
  expect((await inspect()).facts.name).toBe("Planner Pro");
}, 60_000);

test("explains that the folder does not exist", async () => {
  const lines: string[] = [];
  expect(await run(["inspect", join(dir, "nope")], dir, (line) => lines.push(line))).toBe(1);
  expect(lines.join()).toContain("there is no folder");
});

test("also works with tsx, which is how vs runs", () => {
  writeFileSync(join(app, "index.html"), "<p>Plan your week</p>");
  const cli = pathToFileURL(join(import.meta.dirname, "../../src/cli.ts")).href;
  const code = `import(${JSON.stringify(cli)}).then((m) => m.run(${JSON.stringify(["inspect", app])}, ${JSON.stringify(dir)}, console.log))`;
  const out = execFileSync(process.execPath, ["--import", "tsx", "-e", code], { encoding: "utf8" });
  expect(out).toContain("1 texts");
}, 60_000);

test("opening its HTML does not connect to any site", async () => {
  let connections = 0;
  const server = createServer((socket) => {
    connections++;
    socket.destroy();
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  writeFileSync(
    join(app, "index.html"),
    `<link rel="preconnect" href="${url}"><meta http-equiv="refresh" content="0; url=${url}/">
     <img src="${url}/pixel.png"><p>Plan your week</p>`,
  );
  try {
    expect((await inspect()).facts.texts).toHaveLength(1);
  } finally {
    server.close();
  }
  expect(connections).toBe(0);
}, 60_000);

test("a running app is read in Spanish and after loading its data", async () => {
  const page = `<p id="x">Loading</p><script>
    fetch("/data").then((r) => r.text()).then((t) => { x.textContent = t + " " + navigator.language; });</script>`;
  const server = createHttpServer((request, response) => {
    if (request.url === "/data") setTimeout(() => response.end("Tu cartera"), 1500);
    else response.setHeader("content-type", "text/html").end(request.url === "/" ? page : "");
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  try {
    const { facts } = await inspectApp(dir, `http://localhost:${(server.address() as AddressInfo).port}/`);
    expect(facts.texts.map((t) => t.text)).toEqual(["Tu cartera es"]);
  } finally {
    server.close();
  }
}, 60_000);
