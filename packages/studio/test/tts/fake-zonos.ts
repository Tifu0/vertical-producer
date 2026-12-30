/** Imitates the ZONOS3-Mini server. The first argument says how it behaves; the rest are the real ones. */
import { createServer } from "node:http";

const [mode, ...args] = process.argv.slice(2);
const option = (name: string) => args[args.indexOf(name) + 1];

if (mode === "no-start") {
  console.error("missing backbone.gguf");
  process.exit(3);
}
if (option("--host") !== "127.0.0.1") throw new Error("may only listen on 127.0.0.1");

createServer((request, response) => {
  if (request.url === "/v2/speakers") return response.end("[]");
  const chunks: Buffer[] = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    if (mode === "cae") process.exit(9);
    if (mode === "no-wav") return response.end("<html>");
    response.end(Buffer.concat([Buffer.from("RIFF0000WAVE"), ...chunks]));
  });
}).listen(Number(option("--port")), "127.0.0.1");
