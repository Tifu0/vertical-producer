import { expect, test } from "vitest";
import { diagnose, type Facts, readFacts } from "../src/doctor.js";

const GB = 1024 ** 3;
const healthy: Facts = {
  node: "22.24.0",
  ffmpeg: "ffmpeg version 9.1\nconfiguration: --enable-gpl --enable-libx264",
  ffprobe: "ffprobe version 9.1",
  freeBytes: 60 * GB,
  workspaceBytes: 5 * GB,
  pendingMigrations: 0,
};
const statusOf = (facts: Partial<Facts>, id: string) =>
  diagnose({ ...healthy, ...facts }).checks.find((c) => c.id === id)?.status;

test("un equipo sano no da avisos", () => {
  const report = diagnose(healthy);
  expect(report.ok).toBe(true);
  expect(report.checks.every((c) => c.status === "ok")).toBe(true);
});

test.each<[string, Partial<Facts>, string, string]>([
  ["Node antiguo", { node: "22.18.0" }, "node", "fail"],
  ["Node 26", { node: "26.13.1" }, "node", "ok"],
  ["sin FFmpeg", { ffmpeg: null }, "ffmpeg", "fail"],
  ["FFmpeg sin libx264", { ffmpeg: "ffmpeg version 9.1" }, "ffmpeg", "fail"],
  ["sin ffprobe", { ffprobe: null }, "ffprobe", "fail"],
  ["disco casi lleno", { freeBytes: 9 * GB }, "disk", "fail"],
  ["espacio de trabajo a 33 GB", { workspaceBytes: 33 * GB }, "workspace", "warn"],
  ["espacio de trabajo a 41 GB", { workspaceBytes: 41 * GB }, "workspace", "fail"],
  ["base sin migrar", { pendingMigrations: 1 }, "database", "fail"],
])("%s", (_name, facts, id, expected) => {
  expect(statusOf(facts, id)).toBe(expected);
  expect(diagnose({ ...healthy, ...facts }).ok).toBe(expected !== "fail");
});

test("lee los datos del equipo real", () => {
  const facts = readFacts(process.cwd());
  expect(facts.freeBytes).toBeGreaterThan(0);
  expect(facts.node).toMatch(/^\d+\.\d+/);
});
