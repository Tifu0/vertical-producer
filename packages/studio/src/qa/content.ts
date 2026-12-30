import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type CampaignBrief, VariantManifest } from "@vs/contracts";
import { z } from "zod";
import { type Asset, checkLicenses, policy } from "../../../../scripts/license-rules.js";
import { BANK, readBank } from "../audio/vault.js";
import { safePath } from "../paths.js";
import { type Check, check } from "./check.js";

// Los mismos campos sin las reglas cruzadas: así un fallo de coherencia da un informe, no un error de lectura.
const Shape = z.strictObject(VariantManifest.shape);

export function readManifest(raw: unknown): VariantManifest {
  const parsed = Shape.safeParse(raw);
  if (!parsed.success) throw new Error(`manifiesto ilegible\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Reparte los fallos del contrato entre los tres controles que los representan. */
function contractChecks(manifest: VariantManifest): Check[] {
  const issues = VariantManifest.safeParse(manifest).error?.issues ?? [];
  const owner = (path: PropertyKey[]): Check["id"] => {
    if (path[0] === "platform_copy" && path[1] === "x") return "no_url_in_x";
    return path[0] === "compliance" && path[1] === "disclosure" ? "disclosure" : "manifest_valid";
  };
  const expected = {
    manifest_valid: "cumple el contrato",
    no_url_in_x: "sin enlaces en X",
    disclosure: "etiqueta coherente con ai_facts",
  };
  return (["manifest_valid", "no_url_in_x", "disclosure"] as const).map((id) => {
    const own = issues.filter((issue) => owner(issue.path) === id);
    const detail = own.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    return check(id, own.length === 0, { measured: detail || true, expected: expected[id] });
  });
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function bannedWords(manifest: VariantManifest, banned: readonly string[]): string[] {
  const copy = manifest.platform_copy;
  const texts = [
    ...manifest.scenes.flatMap((s) => [
      s.caption_text,
      s.tts_spoken_text ?? "",
      ...(s.renderer === "hyperframes" ? Object.values(s.template_vars).map(String) : []),
    ]),
    ...[
      copy.youtube.title,
      copy.youtube.description,
      copy.instagram.caption,
      copy.tiktok.caption,
      copy.x.text,
    ],
  ];
  // Por palabras completas: «ano» no debe saltar con «verano».
  const words = ` ${plain(texts.join(" | ")).replace(/[^\p{L}\p{N}|]+/gu, " ")} `;
  return banned.filter((word) =>
    words.includes(
      ` ${plain(word)
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()} `,
    ),
  );
}

function licenseProblems(root: string, manifest: VariantManifest): string[] {
  const sounds = [manifest.audio.music_track, ...manifest.scenes.flatMap((s) => s.sfx.map((x) => x.asset))];
  const images = manifest.scenes.flatMap((s) => (s.renderer === "hyperframes" ? s.media_assets : []));
  const used = [...new Set([...sounds, ...images].filter((path) => path !== null))];

  // Las capturas propias viven en workspace/ y las cubren los derechos del brief. El sonido necesita ficha.
  const problems = sounds
    .filter((path) => path?.startsWith("workspace/") && !path.startsWith(BANK))
    .map((path) => `${path}: la música y los efectos salen de assets/ o del banco`);
  problems.push(
    ...used.filter((path) => !existsSync(safePath(root, path))).map((path) => `${path}: no existe`),
  );

  const registry = {
    ...JSON.parse(readFileSync(join(root, "assets", "licenses.json"), "utf8")),
    ...readBank(root),
  } as Record<string, Asset>;
  const files = used
    .filter(
      (path) => (path.startsWith("assets/") || path.startsWith(BANK)) && existsSync(safePath(root, path)),
    )
    .map((path) => {
      const sha256 = createHash("sha256")
        .update(readFileSync(safePath(root, path)))
        .digest("hex");
      return [path.slice(path.indexOf("/") + 1), sha256] as const;
    });
  const assets = Object.fromEntries(
    files.flatMap(([name]) => (registry[name] ? [[name, registry[name]]] : [])),
  );
  const input = { packages: [], lockedNames: [], sources: [], assets, assetFiles: Object.fromEntries(files) };
  return [...problems, ...checkLicenses(input, policy)];
}

export function contentChecks(root: string, manifest: VariantManifest, brief: CampaignBrief | null): Check[] {
  const banned = bannedWords(manifest, brief?.banned_words ?? []);
  const known = new Set(brief?.allowed_claims.map((claim) => claim.id));
  const unknown = [...new Set(manifest.scenes.flatMap((s) => s.claim_ids))].filter((id) => !known.has(id));
  const licenses = licenseProblems(root, manifest);
  const words = check("banned_words", banned.length === 0, {
    measured: brief ? banned.join(", ") || true : "sin brief",
    expected: "ninguna palabra prohibida del brief",
  });
  return [
    ...contractChecks(manifest),
    brief ? words : { ...words, status: "warn" },
    check("claims_backed", unknown.length === 0, {
      measured: unknown.join(", ") || true,
      expected: "afirmaciones de allowed_claims",
    }),
    check("asset_licenses", licenses.length === 0, {
      measured: licenses.join("; ") || true,
      expected: "recursos con licencia y hash",
    }),
  ];
}
