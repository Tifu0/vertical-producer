import { describe, expect, test } from "vitest";
import {
  AiFact,
  AssetPath,
  assertTransition,
  BATCH,
  backoffMs,
  CampaignBrief,
  decideDisclosure,
  idempotencyKey,
  JOB,
  PATCHABLE,
  PublishJob,
  QA_CHECKS,
  QAReport,
  ReviewPatch,
  SpokenText,
  URL_LIKE,
  VARIANT,
  VariantManifest,
} from "../src/index.js";
import { brief, clipManifest, HASH, instagramJob, manifest } from "./fixtures.js";

const valid = (schema: { safeParse(v: unknown): { success: boolean } }, v: unknown) =>
  schema.safeParse(v).success;
const changed = (base: () => any, edit: (m: any) => void) => {
  const m = base();
  edit(m);
  return m;
};

describe("VariantManifest", () => {
  test("acepta los dos modos", () => {
    expect(VariantManifest.safeParse(manifest()).error).toBeUndefined();
    expect(VariantManifest.safeParse(clipManifest()).error).toBeUndefined();
  });

  test.each<[string, () => any, (m: any) => void]>([
    [
      "cifras en el texto hablado",
      manifest,
      (m) => {
        m.scenes[0].tts_spoken_text = "Pierdes 4 horas";
      },
    ],
    [
      "quitar una etiqueta obligatoria",
      manifest,
      (m) => {
        m.compliance.disclosure.instagram = false;
      },
    ],
    [
      "TTS sin declarar",
      manifest,
      (m) => {
        m.compliance.ai_facts = [];
      },
    ],
    [
      "locución sin voz",
      manifest,
      (m) => {
        m.audio.tts = null;
      },
    ],
    [
      "dominio suelto en X",
      manifest,
      (m) => {
        m.platform_copy.x.text = "mira miapp.com";
      },
    ],
    [
      "inglés sin original",
      manifest,
      (m) => {
        m.locale = "en";
      },
    ],
    [
      "campo desconocido",
      manifest,
      (m) => {
        m.extra = 1;
      },
    ],
    [
      "escena repetida",
      manifest,
      (m) => {
        m.scenes.push(m.scenes[0]);
      },
    ],
    [
      "más de 180 s",
      manifest,
      (m) => {
        m.scenes[0].duration_sec = 180;
        m.scenes.push({ ...m.scenes[0], id: "sc_dos" });
      },
    ],
    [
      "disposición doble sin recortes",
      clipManifest,
      (m) => {
        m.scenes[0].crops = [];
      },
    ],
    [
      "duración distinta del tramo",
      clipManifest,
      (m) => {
        m.scenes[0].out_sec = 20;
      },
    ],
  ])("rechaza %s", (_name, base, edit) => {
    expect(valid(VariantManifest, changed(base, edit))).toBe(false);
  });

  test("permite añadir una etiqueta a mano", () => {
    expect(
      valid(
        VariantManifest,
        changed(manifest, (m) => {
          m.compliance.disclosure.youtube = true;
        }),
      ),
    ).toBe(true);
  });
});

describe("etiqueta de IA", () => {
  test("la voz genérica se marca en Instagram y TikTok, no en YouTube", () => {
    expect(decideDisclosure(["generic_synthetic_voice"])).toEqual({
      youtube: false,
      instagram: true,
      tiktok: true,
      x: false,
      eu_visible_notice: false,
    });
  });

  test("un guion con IA no se marca en ninguna red", () => {
    expect(
      Object.values(decideDisclosure(["script_or_copy", "stylized_graphics", "background_music"])).some(
        Boolean,
      ),
    ).toBe(false);
  });

  test("añadir un hecho nunca quita una etiqueta", () => {
    for (const a of AiFact.options)
      for (const b of AiFact.options) {
        const one = decideDisclosure([a]);
        const two = decideDisclosure([a, b]);
        for (const k of Object.keys(one) as (keyof typeof one)[]) if (one[k]) expect(two[k]).toBe(true);
      }
  });
});

describe("entradas", () => {
  test("rutas, texto hablado y enlaces", () => {
    expect(valid(AssetPath, "workspace/../x")).toBe(false);
    expect(valid(AssetPath, "C:/x")).toBe(false);
    expect(valid(SpokenText, "cuarenta y nueve euros")).toBe(true);
    expect(URL_LIKE.test("Ahorro de tiempo. Es genial")).toBe(false);
  });

  test("brief: derechos y afirmaciones", () => {
    expect(CampaignBrief.safeParse(brief()).error).toBeUndefined();
    expect(
      valid(
        CampaignBrief,
        changed(brief, (b) => {
          b.source.rights = "licensed";
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        CampaignBrief,
        changed(brief, (b) => {
          delete b.source.rights;
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        CampaignBrief,
        changed(brief, (b) => {
          b.objective = "app_promo";
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        CampaignBrief,
        changed(brief, (b) => {
          b.derived_locales = ["es"];
        }),
      ),
    ).toBe(false);
  });

  test("una revisión solo toca campos permitidos", () => {
    for (const p of [
      "/scenes/0/caption_text",
      "/scenes/2",
      "/scenes/-",
      "/audio/tts/voice_id",
      "/platform_copy/x/text",
    ])
      expect(PATCHABLE.test(p), p).toBe(true);
    for (const p of [
      "/compliance/ai_facts",
      "/audio/target_lufs",
      "/canvas/fps",
      "/variant_id",
      "/scenes/0/source_sha256",
    ])
      expect(PATCHABLE.test(p), p).toBe(false);
    const empty = {
      schema_version: "1.0",
      review_id: "r",
      variant_id: "var_abc1",
      base_version: 1,
      base_manifest_sha256: HASH,
      ops: [],
    };
    expect(valid(ReviewPatch, empty)).toBe(false);
    expect(valid(ReviewPatch, { ...empty, unresolved: [{ comment_id: "c", question: "¿Cuál?" }] })).toBe(
      true,
    );
  });

  test("QAReport exige todos los controles y un veredicto coherente", () => {
    const report = (): any => ({
      schema_version: "1.0",
      variant_id: "var_abc1",
      version: 1,
      mp4_sha256: HASH,
      ffmpeg_version: "9.1",
      created_at: "2026-12-30T00:00:00Z",
      verdict: "pass",
      contact_sheet: "x",
      checks: QA_CHECKS.map((id) => ({ id, status: "pass", measured: null, expected: "", at_sec: null })),
    });
    expect(valid(QAReport, report())).toBe(true);
    expect(
      valid(
        QAReport,
        changed(report, (r) => {
          r.checks[0].status = "fail";
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        QAReport,
        changed(report, (r) => {
          r.checks.pop();
        }),
      ),
    ).toBe(false);
  });

  test("PublishJob: hora en UTC y una publicación por cuenta y variante", () => {
    expect(PublishJob.safeParse(instagramJob()).error).toBeUndefined();
    expect(
      valid(
        PublishJob,
        changed(instagramJob, (j) => {
          j.scheduled_at = "2026-12-31T18:00:00+01:00";
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        PublishJob,
        changed(instagramJob, (j) => {
          j.r2_key = "m/adivinable.mp4";
        }),
      ),
    ).toBe(false);
    const later = changed(instagramJob, (j) => {
      j.scheduled_at = "2027-01-05T18:00:00Z";
    });
    expect(idempotencyKey(later)).toBe(idempotencyKey(instagramJob()));
  });
});

describe("estados", () => {
  test.each([
    ["batch", BATCH],
    ["variante", VARIANT],
    ["trabajo", JOB],
  ] as const)("%s: todo destino existe", (_n, machine) => {
    for (const targets of Object.values(machine)) for (const t of targets) expect(machine).toHaveProperty(t);
  });

  test("lo publicado no se vuelve a publicar", () => {
    expect(() => assertTransition(JOB, "published", "queued")).toThrow();
    expect(() => assertTransition(JOB, "publishing", "queued")).toThrow();
  });

  test("la espera crece y tiene tope", () => {
    expect(backoffMs(2, 0.5)).toBeGreaterThan(backoffMs(1, 0.5));
    expect(backoffMs(20, 0.999)).toBeLessThanOrEqual(3_600_000 * 1.2);
  });
});
