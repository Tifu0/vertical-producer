import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { workspaceDir } from "../../paths.js";
import type { TtsEngine } from "./engine.js";

/** Commits del código y de los pesos con los que se midió en S1-08. */
const MODEL = "zonos3_mini@9d9dfaa+8843977";
/** Chosen by German by ear, one per language: the defaults sounded flat. */
const DELIVERY = {
  es: { temperature: 1, top_p: 0.9, controls: { "expressive.expressive": 6 } },
  en: { speaker_mode: "embedding", controls: { "pitch.pitch_range": 2 } },
} as const;
const START_TIMEOUT_MS = 60_000;
const LINE_TIMEOUT_MS = 180_000;
const LANGUAGE = { es: "es", en: "en_us" } as const;

/** Orden que arranca el servidor instalado con tools/zonos3/README.md. */
export function zonosCommand(root: string): string[] {
  const home = join(workspaceDir(root), "models", "zonos3");
  return [
    join(home, "bin", process.platform === "win32" ? "zonos3-server.exe" : "zonos3-server"),
    join(home, "gguf", "backbone-ptq.gguf"),
    "--cpu",
    "--tts-default-voices-dir",
    join(home, "voices"),
  ];
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  probe.close();
  await once(probe, "close");
  if (!address || typeof address === "string") throw new Error("no hay ningún puerto libre");
  return address.port;
}

type Server = Pick<TtsEngine, "synthesize"> & { close: () => Promise<void> };

/** Carga el modelo con la primera frase y lo mantiene hasta `close()`. */
export function zonosEngine(command: readonly string[]): TtsEngine & Pick<Server, "close"> {
  let server: Promise<Server> | null = null;
  return {
    id: `${MODEL}+${JSON.stringify(DELIVERY)}`,
    synthesize: async (line) => {
      server ??= startServer(command);
      return (await server).synthesize(line);
    },
    close: async () => {
      // Si no llegó a arrancar, `synthesize` ya ha dado el error.
      await server?.then(
        (s) => s.close(),
        () => undefined,
      );
    },
  };
}

async function startServer(command: readonly string[]): Promise<Server> {
  const [program = "", ...args] = command;
  const port = await freePort();
  const server = spawn(program, [...args, "--host", "127.0.0.1", "--port", String(port)], {
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  });
  let log = "";
  server.stderr.on("data", (chunk) => {
    log = `${log}${chunk}`.slice(-2000);
  });
  let failure: Error | null = null;
  const closed = new Promise<void>((resolve) => {
    server.once("error", (error) => {
      failure = new Error(`no se puede abrir ZONOS3-Mini (${error.message}); sigue tools/zonos3/README.md`);
      resolve();
    });
    server.once("close", (code) => {
      failure ??= new Error(`el servidor de voz se ha cerrado (código ${code}): ${log.trim()}`);
      resolve();
    });
  });
  const close = async () => {
    server.kill();
    await closed;
  };
  const url = `http://127.0.0.1:${port}/v2`;

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (
    !(await fetch(`${url}/speakers`).then(
      (r) => r.ok,
      () => false,
    ))
  ) {
    if (failure) throw failure;
    if (Date.now() > deadline) {
      await close();
      throw new Error("el servidor de voz no ha arrancado en un minuto");
    }
    await sleep(100);
  }

  return {
    close,
    synthesize: async ({ text, voiceId, locale, seed }) => {
      const body = {
        text,
        language: LANGUAGE[locale],
        speaker_embedding_id: voiceId,
        stream: false,
        format: "wav",
        seed,
        ...DELIVERY[locale],
      };
      let wav: Buffer;
      try {
        const response = await fetch(`${url}/generate`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(LINE_TIMEOUT_MS),
        });
        wav = Buffer.from(await response.arrayBuffer());
        if (!response.ok)
          throw new Error(`el servidor de voz responde ${response.status}: ${wav.toString("utf8", 0, 300)}`);
      } catch (error) {
        // Si el proceso ha muerto, fetch solo dice «fetch failed»: el motivo está en su cierre.
        await Promise.race([closed, sleep(500)]);
        throw failure ?? error;
      }
      if (wav.toString("latin1", 0, 4) !== "RIFF")
        throw new Error("el servidor de voz no ha devuelto un WAV");
      return wav;
    },
  };
}
