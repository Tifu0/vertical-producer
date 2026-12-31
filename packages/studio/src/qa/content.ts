import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type CampaignBrief, insertTexts, VariantManifest } from "@vs/contracts";
import { z } from "zod";
import { type Asset, checkLicenses, policy } from "../../../../scripts/license-rules.js";
import { BANK, readBank } from "../audio/vault.js";
import { readStock, STOCK } from "../campaign/stock.js";
import { safePath } from "../paths.js";
import { type Check, check } from "./check.js";

// The same fields without the cross-field rules: a consistency failure then gives a report, not a read error.
const Shape = z.strictObject(VariantManifest.shape);

export function readManifest(raw: unknown): VariantManifest {
  const parsed = Shape.safeParse(raw);
  if (!parsed.success) throw new Error(`unreadable manifest\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Splits the contract failures among the three checks that represent them. */
function contractChecks(manifest: VariantManifest): Check[] {
  const issues = VariantManifest.safeParse(manifest).error?.issues ?? [];
  const owner = (path: PropertyKey[]): Check["id"] => {
    if (path[0] === "platform_copy" && path[1] === "x") return "no_url_in_x";
    return path[0] === "compliance" && path[1] === "disclosure" ? "disclosure" : "manifest_valid";
  };
  const expected = {
    manifest_valid: "meets the contract",
    no_url_in_x: "no links on X",
    disclosure: "label consistent with ai_facts",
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
      ...(s.renderer === "hyperframes"
        ? Object.values(s.template_vars).map(String)
        : [s.hook_title ?? "", ...s.popups.map((p) => p.text ?? ""), ...s.inserts.flatMap(insertTexts)]),
    ]),
    ...[
      copy.youtube.title,
      copy.youtube.description,
      copy.instagram.caption,
      copy.tiktok.caption,
      copy.x.text,
    ],
  ];
  // By whole words: «ano» must not be triggered by «verano».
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
  const images = manifest.scenes.flatMap((s) =>
    s.renderer === "hyperframes"
      ? s.media_assets
      : s.inserts.flatMap((insert) => (insert.kind === "image" ? [insert.asset] : [])),
  );
  const used = [...new Set([...sounds, ...images].filter((path) => path !== null))];

  // Our own captures and the images Germán supplies are covered by the rights in the brief. Sound and stock need a
  // registry entry.
  const problems = sounds
    .filter((path) => path?.startsWith("workspace/") && !path.startsWith(BANK))
    .map((path) => `${path}: music and effects come from assets/ or the bank`);
  problems.push(
    ...used.filter((path) => !existsSync(safePath(root, path))).map((path) => `${path}: does not exist`),
  );

  const registry = {
    ...JSON.parse(readFileSync(join(root, "assets", "licenses.json"), "utf8")),
    ...readBank(root),
    ...readStock(root),
  } as Record<string, Asset>;
  const files = used
    .filter(
      (path) =>
        ["assets/", BANK, STOCK].some((folder) => path.startsWith(folder)) &&
        existsSync(safePath(root, path)),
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
  const cited = [...new Set(manifest.scenes.flatMap((s) => s.claim_ids))];
  const unknown = cited.filter((id) => !known.has(id));
  const promotes =
    brief !== null &&
    (brief.objective === "app_promo" ||
      brief.objective === "lead_gen" ||
      (brief.mode === "zero_source" && brief.product.sells));
  const licenses = licenseProblems(root, manifest);
  const words = check("banned_words", banned.length === 0, {
    measured: brief ? banned.join(", ") || true : "no brief",
    expected: "no banned words from the brief",
  });
  const claims = check("claims_backed", unknown.length === 0, {
    measured: unknown.join(", ") || true,
    expected: "claims from allowed_claims",
  });
  return [
    ...contractChecks(manifest),
    brief ? words : { ...words, status: "warn" },
    unknown.length === 0 && promotes && cited.length === 0
      ? { ...claims, status: "warn", measured: "no claim_ids cited for promoting brief" }
      : claims,
    check("asset_licenses", licenses.length === 0, {
      measured: licenses.join("; ") || true,
      expected: "assets with license and hash",
    }),
  ];
}
