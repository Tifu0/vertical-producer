import { lookup } from "node:dns/promises";
import { BlockList, connect, isIP } from "node:net";
import { type Browser, chromium } from "playwright-core";
import { chromePath } from "../render/hyperframes.js";

// Two lists, because a rule for IPv4 written as IPv6 would also match every IPv4.
const PRIVATE_V4 = new BlockList();
const PRIVATE_V6 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  PRIVATE_V4.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 96],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  PRIVATE_V6.addSubnet(network, prefix, "ipv6");

export const isPrivate = (ip: string): boolean =>
  isIP(ip) === 6 ? PRIVATE_V6.check(ip, "ipv6") : PRIVATE_V4.check(ip, "ipv4");

const answers = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port, timeout: 2000 });
    const end = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket
      .once("connect", () => end(true))
      .once("error", () => end(false))
      .once("timeout", () => end(false));
  });

/** Address of an allowed origin. This PC only counts if the origin says so by name. */
async function resolveOrigin(origin: string): Promise<string> {
  const { hostname, port, protocol } = new URL(origin);
  const host = hostname.replace(/^\[|\]$/g, "");
  const target = `${hostname}:${port || (protocol === "https:" ? 443 : 80)}`;
  const mapTo = (ip: string) =>
    `MAP ${target} ${isIP(ip) === 6 ? `[${ip}]` : ip}:${target.slice(target.lastIndexOf(":") + 1)}`;
  if (["localhost", "127.0.0.1", "::1"].includes(host)) {
    // Development servers listen on only one of the two.
    for (const ip of host === "localhost" ? ["127.0.0.1", "::1"] : [host])
      if (await answers(ip, Number(target.slice(target.lastIndexOf(":") + 1)))) return mapTo(ip);
    throw new Error(`nothing answers at ${origin}: start the app first`);
  }
  const ips = (await lookup(host, { all: true })).map(({ address }) => address);
  const bad = ips.find(isPrivate);
  if (bad || !ips[0]) throw new Error(`${origin} points to a private address (${bad})`);
  return mapTo(ips[0]);
}

/**
 * Chrome with an empty profile, without Germán's sessions, that can only reach these origins. The limit is in its name resolution, not in intercepting requests,
 * because that way it also covers redirects, WebSockets and written IPs, and DNS cannot change halfway.
 */
export async function launchLimited(origins: readonly string[]): Promise<Browser> {
  const rules = await Promise.all([...new Set(origins)].map(resolveOrigin));
  return chromium.launch({
    executablePath: await chromePath(),
    args: [
      "--no-proxy-server",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      `--host-resolver-rules=${[...rules, "MAP * ~NOTFOUND"].join(", ")}`,
    ],
    // Playwright turns it off by default, and these pages are not ours. The Linux of CI does not allow it.
    chromiumSandbox: process.platform === "win32",
  });
}

/** Same format as the app will be shown in: a tall phone, with triple density so that zooming in stays sharp. */
export const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  acceptDownloads: false,
  serviceWorkers: "block",
} as const;
