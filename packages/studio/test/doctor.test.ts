import { expect, test } from "vitest";
import { diagnose, type Facts, readFacts } from "../src/doctor.js";

const GB = 1024 ** 3;
const healthy: Facts = {
  node: "22.24.0",
  ffmpeg: "ffmpeg version 9.1\nconfiguration: --enable-gpl --enable-libx264",
  ffprobe: "ffprobe version 9.1",
  ytDlp: [{ path: "/a/yt-dlp", version: "2026.12.08" }],
  freeBytes: 60 * GB,
  workspaceBytes: 5 * GB,
  freeMemoryBytes: 8 * GB,
  lockHeld: false,
  useG1Credits: false,
  pendingMigrations: 0,
};
const statusOf = (facts: Partial<Facts>, id: string) =>
  diagnose({ ...healthy, ...facts }).checks.find((c) => c.id === id)?.status;

test("a healthy machine gives no warnings", () => {
  const report = diagnose(healthy);
  expect(report.ok).toBe(true);
  expect(report.checks.every((c) => c.status === "ok")).toBe(true);
});

test.each<[string, Partial<Facts>, string, string]>([
  ["old Node", { node: "22.18.0" }, "node", "fail"],
  ["Node 26", { node: "26.13.1" }, "node", "ok"],
  ["no FFmpeg", { ffmpeg: null }, "ffmpeg", "fail"],
  ["FFmpeg without libx264", { ffmpeg: "ffmpeg version 9.1" }, "ffmpeg", "fail"],
  ["no ffprobe", { ffprobe: null }, "ffprobe", "fail"],
  ["no yt-dlp", { ytDlp: [] }, "yt-dlp", "warn"],
  ["disk almost full", { freeBytes: 9 * GB }, "disk", "fail"],
  ["workspace at 33 GB", { workspaceBytes: 33 * GB }, "workspace", "warn"],
  ["workspace at 41 GB", { workspaceBytes: 41 * GB }, "workspace", "fail"],
  ["low free memory", { freeMemoryBytes: 3 * GB }, "memory", "warn"],
  ["heavy lock held", { lockHeld: true }, "lock", "warn"],
  ["useG1Credits enabled", { useG1Credits: true }, "g1-credits", "fail"],
  ["useG1Credits unverifiable", { useG1Credits: null }, "g1-credits", "warn"],
  ["unmigrated database", { pendingMigrations: 1 }, "database", "fail"],
])("%s", (_name, facts, id, expected) => {
  expect(statusOf(facts, id)).toBe(expected);
  expect(diagnose({ ...healthy, ...facts }).ok).toBe(expected !== "fail");
});

test("with two copies of yt-dlp it warns and names the most recent one", () => {
  const ytDlp = [
    { path: "/new/yt-dlp", version: "2026.12.08" },
    { path: "/old/yt-dlp", version: "2026.02.21" },
  ];
  const check = diagnose({ ...healthy, ytDlp }).checks.find((c) => c.id === "yt-dlp");
  expect(check).toMatchObject({ status: "warn", detail: expect.stringContaining("/new/yt-dlp") });
});

test("reads the facts of the real machine", () => {
  const facts = readFacts(process.cwd());
  expect(facts.freeBytes).toBeGreaterThan(0);
  expect(facts.node).toMatch(/^\d+\.\d+/);
});
