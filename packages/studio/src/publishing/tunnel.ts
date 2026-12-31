import { spawn } from "node:child_process";
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const START_MS = 30_000;
const PUBLIC_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

function rangeOf(
  header: string | null,
  size: number,
): { start: number; end: number; partial: boolean } | null {
  const whole = { start: 0, end: size - 1, partial: false };
  const [, first, last] = header?.match(/^bytes=(\d*)-(\d*)$/) ?? [];
  if (!first && !last) return whole;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  if (start > end) return null;
  return { start, end, partial: true };
}

/** Serves the videos that it is told to, each under its own unguessable name, and nothing else of the PC. */
export async function serveVideos() {
  const files = new Map<string, string>();
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname.slice(1);
    const file = files.get(pathname);
    if (!file || !["GET", "HEAD"].includes(request.method ?? "")) {
      response.writeHead(404).end();
      return;
    }
    const { size } = statSync(file);
    const range = rangeOf(request.headers.range ?? null, size);
    if (!range) {
      response.writeHead(416, { "content-range": `bytes */${size}` }).end();
      return;
    }
    const { start, end, partial } = range;
    response.writeHead(partial ? 206 : 200, {
      ...{ "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": end - start + 1 },
      ...{ "x-robots-tag": "noindex", "cache-control": "private, max-age=3600" },
      ...(partial && { "content-range": `bytes ${start}-${end}/${size}` }),
    });
    if (request.method === "HEAD") response.end();
    else createReadStream(file, { start, end }).pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    add: (key: string, file: string) => files.set(key, file),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** A temporary public address for this PC, without an account. `cloudflared` is installed separately. */
export async function openTunnel(port: number): Promise<{ url: string; close: () => void }> {
  const args = ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`];
  const process = spawn("cloudflared", args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  const close = () => {
    process.kill();
  };
  return new Promise((resolve, reject) => {
    let said = "";
    const fail = (message: string) => {
      close();
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail("cloudflared gave no address in 30 s"), START_MS);
    process.once("error", () => {
      clearTimeout(timer);
      reject(new Error("cloudflared is not installed: winget install Cloudflare.cloudflared"));
    });
    process.stderr.on("data", (chunk) => {
      if (said.length > 100_000) return;
      said += String(chunk);
      const url = said.match(PUBLIC_URL)?.[0];
      // The address comes out before the connection is ready.
      if (!url || !said.includes("Registered tunnel connection")) return;
      clearTimeout(timer);
      resolve({ url, close });
    });
  });
}
