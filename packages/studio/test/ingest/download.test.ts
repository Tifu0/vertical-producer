import { expect, test } from "vitest";
import { downloadArgs, newestYtDlp } from "../../src/ingest/download.js";

test("of several copies of yt-dlp the most recent one is used", () => {
  const old = { path: "/a/yt-dlp", version: "2026.02.21" };
  const recent = { path: "/b/yt-dlp", version: "2026.12.08" };
  expect(newestYtDlp([old, recent])).toBe(recent);
  expect(newestYtDlp([])).toBeUndefined();
});

test("the URL can never be read as an option, and the user's configuration is ignored", () => {
  const args = downloadArgs("https://example.com/v?a=1&b=2", "/tmp/x");
  expect(args.slice(-2)).toEqual(["--", "https://example.com/v?a=1&b=2"]);
  expect(args).toContain("--ignore-config");
  expect(args).toContain("--no-playlist");
});

test.each([
  "http://example.com/v",
  "file:///etc/passwd",
  "--exec=calc",
  "https://127.0.0.1/v",
  "https://localhost/v",
])("does not download %s", (url) => {
  expect(() => downloadArgs(url, "/tmp/x")).toThrow("not allowed");
});
