# Especificación técnica · Vertical Studio v1

Estado: propuesta del 30-12-2026, pendiente de tu revisión. Investigación de partida: [RESEARCH_REPORT.md](RESEARCH_REPORT.md). Cuando este documento y el informe se contradicen, manda este documento.

Los bloques `ts` y `sql` marcados con `// file:` o `-- file:` son contratos ejecutables: el sprint 1 los copia tal cual a esa ruta.

## 1. Decisiones que condicionan todo lo demás

| # | Decisión | Motivo |
| --- | --- | --- |
| D1 | **Coste adicional 0 €.** Solo se pagan las suscripciones de IA. | Decisión de Germán. Descarta la API de X, ElevenLabs, Replicate, el VPS, Workers Paid y los puentes de pago. |
| D2 | **X se publica de forma asistida.** El sistema prepara el MP4 y el texto, y abre el compositor de X. | Cada post por API cuesta [0,015 $ y no hay nivel gratuito](https://docs.x.com/x-api/getting-started/pricing.md). |
| D3 | **TikTok usa Inbox con una app en Sandbox**; si no funciona, publicación asistida. | Las [normas de revisión](https://developers.tiktok.com/doc/app-review-guidelines) rechazan apps «for private or personal use», así que no contamos con la aprobación. El [Sandbox](https://developers.tiktok.com/docs/en/add-a-sandbox) admite hasta 10 cuentas propias sin revisión. **Sin verificar:** que Sandbox entregue borradores de Inbox (tarea S4-01). |
| D4 | **YouTube se sube siempre desde el PC** con `status.publishAt`. | Google ejecuta la programación. No gasta nube. |
| D5 | **Instagram y TikTok salen de la nube**: ambos descargan el vídeo desde una URL, sin streaming binario en Workers. | [`PULL_FROM_URL` en Inbox](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) y `video_url` en Instagram. |
| D6 | **Subdominio gratuito `*.workers.dev`.** El Worker sirve los MP4 de R2. | No hay dominio propio. |
| D7 | **Si la nube falla, publica el PC** con el mismo código y el mismo bloqueo. | Decisión de Germán. Ver §7.4. |
| D8 | **GSAP prohibido.** Animación con CSS, WAAPI, Anime.js (MIT) y lottie-web (MIT). | Su [licencia](https://gsap.com/community/standard-license/) no es MIT/Apache/BSD. Excepción posible con el proceso de `AGENTS.md`. |
| D9 | **La etiqueta de IA se decide por plataforma y por criterio**, no por haber usado IA. | Decisión de Germán. Ver §6. |
| D10 | **Batches en español; la ganadora se localiza al inglés** y se publica en la cuenta inglesa. | Decisión de Germán: reutilizar cada generación. |
| D11 | **Voz sintética de catálogo en v1.** La clonación de la voz de Germán queda para después. | Decisión de Germán. |
| D12 | **Windows nativo primero.** WSL2 solo para lo que no funcione en Windows. Docker no es necesario en v1. | FFmpeg, NVENC, Playwright y los agentes ya funcionan en Windows. Con 16 GB de RAM y 60 GB libres, Docker resta recursos. |

### Correcciones al informe

| El informe propone | Aquí | Motivo |
| --- | --- | --- |
| `kokoro-onnx` como TTS de respaldo | Prohibido | La versión 0.7.0 depende de `phonemizer` (GPL-3.0) y `espeakng-loader`. |
| Adaptar `reframe_v2.py` de OpenShorts | Solo como referencia de ideas | Su `requirements.txt` instala `ultralytics` (YOLO), que es AGPL-3.0. La carpeta `cloud/` tiene otra licencia. |
| `sns-auto-uploader` como referencia MIT | Descartado | No hemos encontrado archivo `LICENSE` en el repositorio. |
| `pycaps` para subtítulos | Fuera de v1 | HyperFrames ya renderiza subtítulos con CSS, y mantener dos motores duplica trabajo. Si se retoma: instalar desde GitHub por SHA, porque el `pycaps` de PyPI es **otro paquete**. |
| WhisperX | `faster-whisper` 1.2.1 | Ya está instalado en el PC y devuelve tiempos por palabra. Necesita `av<19`. |
| LR-ASD desde el primer día | Tarea condicional (S2-08) | Solo aporta con varios hablantes. Las grabaciones del canal son de una persona con pantalla y cámara. |
| Loudnorm de una pasada, H.264 nivel 4.1 | Dos pasadas, nivel 4.2, sin *edit lists* | Instagram [exige MP4 sin *edit lists*](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media) y 1080×1920 a 60 fps supera el nivel 4.1. |
| Docker para HyperFrames | Render local | D12. |
| Wan 2.2, MuseTalk | Fuera de v1 | No caben en 4 GB de VRAM. |

### Hardware de referencia

Windows 11 Home, Ryzen 5 7535HS (6 núcleos), 16 GB de RAM, RTX 3050 Laptop con **4 GB de VRAM**, 60 GB libres en disco. De ahí salen dos invariantes:

- **Un solo trabajo pesado a la vez** (ASR, TTS, música o render), con un bloqueo de proceso único.
- **Tope de 40 GB** para `workspace/` y modelos. `vs doctor` avisa a partir de 32 GB y los comandos pesados se niegan a arrancar con menos de 10 GB libres en disco.

## 2. Los cuatro planos

```mermaid
flowchart LR
  G[Germán] --> A[Agente: Claude Code / Antigravity / Codex]
  A -->|propone JSON| V[CLI vs: valida y ejecuta]
  V --> F[Fábrica local: ASR, TTS, HyperFrames, FFmpeg, QA]
  F --> H[Revisión: batch_compare.html + FrameJam]
  H -->|pines| A
  H -->|aprobación| P[Publicador]
  P --> YT[YouTube: desde el PC]
  P --> C[Cloudflare: Worker + D1 + R2]
  C --> IG[Instagram]
  C --> TT[TikTok Inbox]
  P --> M[X: paquete asistido]
```

1. **Dirección.** El agente escribe JSON y ejecuta `vs`. Nunca llama a FFmpeg, a las API sociales ni a la base de datos directamente. `vs` no invoca LLM: es determinista. Así no hay sesiones de suscripción automatizadas fuera de una sesión tuya.
2. **Fábrica local.** Convierte un `VariantManifest` válido en un MP4 y un `QAReport`.
3. **Revisión humana.** Tres variantes, pines y aprobación.
4. **Publicación.** Un solo paquete TypeScript, `packages/publisher`, que corre en el Worker y en el PC.

### Dónde vive cada dato

| Base | Tablas | Quién escribe |
| --- | --- | --- |
| SQLite local (`workspace/studio.db`) | `profiles`, `campaigns`, `content_batches`, `variants` | `vs` |
| Cloudflare D1 | `social_accounts`, `publish_jobs`, `analytics_snapshots` | `vs` (al encolar) y el publicador |

Cada tabla tiene un único dueño y no se replica. `publish_jobs.variant_id` apunta a la base local sin clave foránea; el payload es autosuficiente, así que el Worker nunca necesita la base local.

## 3. Flujos

### 3.1 Modo A · `source_clip`

1. `vs ingest <ruta|url> --rights own|licensed|permission`. Sin `--rights` no hay ingesta. Una ruta local se lee en modo solo lectura. Una URL se descarga con `yt-dlp` y se cachea por hash.
2. `faster-whisper` produce `transcript.json` con tiempos por palabra. Vídeos de más de 30 min: trozos de 1200 s con 60 s de solape y deduplicación si coinciden en más del 50 %.
3. PySceneDetect marca los cambios de plano. YuNet (OpenCV, MIT) localiza la cara a 2 fps.
4. El agente lee **solo la transcripción** y propone tres tramos con enfoques distintos. Si un corte es ambiguo, pide `vs sheet --at 12.5`, que devuelve una hoja de contacto PNG.
5. `vs render` recorta, reencuadra y añade subtítulos.

Disposiciones (`layout`): `face_track`, `split_v` (dos zonas apiladas), `screen_over_cam` (pantalla arriba, cámara abajo) y `blur_fit`. Para grabaciones duales de 3840×1080 el origen de cada zona se fija con `crop`, sin detección.

### 3.2 Modo B · `zero_source`

1. `vs inspect <repo|url>` extrae hechos con código determinista a `product_facts.json`: nombre, descripción, colores, tipografías, capturas y textos visibles. Todo queda marcado como no confiable.
2. `vs capture` graba la app con Playwright a 390×844 con `deviceScaleFactor: 3`, solo en URL permitidas en el brief y con datos de demostración.
3. El agente elige arquetipo y escribe tres manifiestos. Cada afirmación sobre el producto debe citar una entrada de `allowed_claims`.
4. TTS, música del banco local, SFX CC0 y render.

### 3.3 Diferencia mínima entre variantes

Las tres variantes de un batch deben diferir en `hook_strategy`, y al menos dos deben diferir en `visual_archetype` (Modo B) o en el tramo de origen (Modo A). `vs batch validate` lo comprueba.

### 3.4 Revisión

1. `vs review <batch>` ejecuta el QA, genera `batch_compare.html` (tres columnas, sin servidor ni recursos externos) y devuelve las rutas de los MP4.
2. El agente abre cada variante con `open_review({ title, videoPath })` y espera con `wait_for_feedback({ reviewId })`. Esa llamada devuelve `pending` a los ~50 s; se repite hasta 12 veces y luego se para.
3. El agente traduce los pines a un `ReviewPatch`. Un comentario que no sabe traducir va a `unresolved` y te lo pregunta; no lo inventa.
4. `vs patch` aplica el parche, renderiza solo las escenas afectadas, vuelve a unir y pasa el QA completo. Después, `add_version({ reviewId, videoPath, note })`.
5. `vs approve <variante>` pide tu confirmación (§6 de `SECURITY_AND_COMPLIANCE.md`).

### 3.5 Localización al inglés

Al aprobar la ganadora, `vs localize <variante> --to en` crea una variante derivada:

| Origen | Qué cambia en la versión inglesa |
| --- | --- |
| Modo B | Textos en pantalla, voz inglesa y copys. La duración de cada escena se recalcula con el nuevo audio. |
| Modo A | Subtítulos y copys en inglés; **se conserva el audio original en español**. Sin doblaje en v1. |

La derivada pasa el QA completo y se encola sin otra aprobación, tal como pidió Germán. Solo se genera si existe una cuenta activa con `locale = 'en'`, para no gastar cuota en algo impublicable. `--hold` la deja en espera si quieres verla antes. Nunca se sube el mismo MP4 a dos cuentas de la misma plataforma.

## 4. Contratos

La fuente es Zod 4. `pnpm contracts:build` genera `packages/contracts/schemas/*.json` y Python valida contra esos JSON Schema. La CI falla si los generados no coinciden. Las reglas cruzadas (`superRefine`) solo existen en Zod, por lo que **todo JSON pasa por `vs` antes de llegar a Python**.

```ts
// file: packages/contracts/src/common.ts
import { z } from "zod";

export const SCHEMA_VERSION = "1.0" as const;
export const Id = z.string().regex(/^[a-z]+_[a-z0-9_]{3,60}$/);
export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const Locale = z.enum(["es", "en"]);
export const Platform = z.enum(["youtube", "instagram", "tiktok", "x"]);
export const Mode = z.enum(["source_clip", "zero_source"]);
export const Archetype = z.enum(["active_clip", "app_demo", "broll_kinetic", "hybrid"]);
export const UtcDate = z.iso.datetime({ offset: false });

/** Ruta relativa dentro de workspace/ o assets/. Sin "..", sin raíz ni unidad. */
export const AssetPath = z
  .string()
  .regex(/^(workspace|assets)\/[\w./-]+$/)
  .refine((p) => !p.split("/").includes(".."), "ruta fuera del espacio de trabajo");

/** X y otras redes enlazan también dominios sueltos, como "miapp.com". */
export const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|es|io|app|dev|net|org|ai|co|me|gg|ly|tv)\b)/i;

/** El texto hablado no puede llevar cifras ni símbolos: van escritos con palabras. */
export const SpokenText = z
  .string()
  .min(1)
  .max(600)
  .refine((t) => !/[0-9€$%&@#/\\]/.test(t), "normaliza cifras, símbolos y fechas a palabras");
```

```ts
// file: packages/contracts/src/disclosure.ts
import { z } from "zod";

/** Hechos sobre el uso de IA. Se registran siempre, se etiquete o no. */
export const AiFact = z.enum([
  "script_or_copy",          // guion, títulos o ideas
  "stylized_graphics",       // gráficos o animación claramente no realistas
  "background_music",        // música instrumental de fondo
  "music_as_main_focus",     // la música generada es el centro del vídeo
  "ai_vocals",               // canción con voz generada
  "generic_synthetic_voice", // locución TTS que no imita a nadie
  "own_cloned_voice",        // clon de la voz del propio creador
  "photoreal_scene",         // escena realista que no ocurrió
  "altered_real_event",      // metraje real de un hecho o lugar, alterado
  "real_person_altered",     // persona real que parece decir o hacer algo que no hizo
]);
export type AiFact = z.infer<typeof AiFact>;

export const Disclosure = z.strictObject({
  youtube: z.boolean(),
  instagram: z.boolean(),
  tiktok: z.boolean(),
  x: z.boolean(),
  /** Aviso visible para el espectador por el Art. 50(4) del AI Act. */
  eu_visible_notice: z.boolean(),
});
export type Disclosure = z.infer<typeof Disclosure>;

const RULES: Record<keyof Disclosure, readonly AiFact[]> = {
  youtube: ["photoreal_scene", "altered_real_event", "real_person_altered", "music_as_main_focus"],
  instagram: [
    "photoreal_scene", "altered_real_event", "real_person_altered",
    "generic_synthetic_voice", "own_cloned_voice", "ai_vocals",
  ],
  tiktok: [
    "photoreal_scene", "altered_real_event", "real_person_altered",
    "generic_synthetic_voice", "own_cloned_voice", "ai_vocals",
  ],
  x: ["photoreal_scene", "altered_real_event", "real_person_altered"],
  eu_visible_notice: ["photoreal_scene", "altered_real_event", "real_person_altered", "own_cloned_voice"],
};

export function decideDisclosure(facts: readonly AiFact[]): Disclosure {
  const hit = (k: keyof Disclosure) => RULES[k].some((f) => facts.includes(f));
  return {
    youtube: hit("youtube"),
    instagram: hit("instagram"),
    tiktok: hit("tiktok"),
    x: hit("x"),
    eu_visible_notice: hit("eu_visible_notice"),
  };
}
```

```ts
// file: packages/contracts/src/brief.ts
import { z } from "zod";
import { Archetype, Id, Locale, Platform, SCHEMA_VERSION } from "./common.js";

const Base = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  campaign_id: Id,
  profile_id: Id,
  title: z.string().min(3).max(120),
  objective: z.enum(["repurpose", "app_promo", "organic_growth", "lead_gen"]),
  audience: z.string().min(3).max(400),
  cta: z.string().max(80).nullable(),
  primary_locale: Locale.default("es"),
  derived_locales: z.array(Locale).default(["en"]),
  target_platforms: z.array(Platform).min(1),
  allowed_archetypes: z.array(Archetype).min(1),
  duration_sec: z.strictObject({ min: z.number().min(5), max: z.number().max(180) }),
  banned_words: z.array(z.string().min(1)).default([]),
  /** Únicas afirmaciones que pueden aparecer sobre un producto. */
  allowed_claims: z
    .array(z.strictObject({ id: Id, text: z.string().min(3).max(200), evidence: z.string().min(3) }))
    .default([]),
  attribution_code: z.string().regex(/^[a-z0-9-]{3,40}$/).nullable().default(null),
});

export const CampaignBrief = z
  .discriminatedUnion("mode", [
    Base.extend({
      mode: z.literal("source_clip"),
      source: z.strictObject({
        kind: z.enum(["file", "url"]),
        ref: z.string().min(3),
        rights: z.enum(["own", "licensed", "permission"]),
        rights_note: z.string().max(300).nullable(),
      }),
    }),
    Base.extend({
      mode: z.literal("zero_source"),
      product: z.strictObject({
        kind: z.enum(["topic", "repo", "url"]),
        ref: z.string().min(3),
        capture_origins: z.array(z.url({ protocol: /^https?$/ })).default([]),
      }),
    }),
  ])
  .superRefine((b, ctx) => {
    if (b.duration_sec.min > b.duration_sec.max)
      ctx.addIssue({ code: "custom", path: ["duration_sec"], message: "min supera a max" });
    if (b.derived_locales.includes(b.primary_locale))
      ctx.addIssue({ code: "custom", path: ["derived_locales"], message: "repite el idioma principal" });
    if (b.mode === "source_clip" && b.source.rights !== "own" && !b.source.rights_note)
      ctx.addIssue({ code: "custom", path: ["source", "rights_note"], message: "explica la licencia o el permiso" });
    if (b.objective === "app_promo" && b.allowed_claims.length === 0)
      ctx.addIssue({ code: "custom", path: ["allowed_claims"], message: "una promoción necesita afirmaciones verificadas" });
  });
export type CampaignBrief = z.infer<typeof CampaignBrief>;
```

```ts
// file: packages/contracts/src/manifest.ts
import { z } from "zod";
import { Archetype, AssetPath, Id, Locale, Mode, SCHEMA_VERSION, Sha256, SpokenText, URL_LIKE } from "./common.js";
import { AiFact, Disclosure, decideDisclosure } from "./disclosure.js";

const Sfx = z.strictObject({
  asset: AssetPath,
  offset_sec: z.number().min(0),
  gain_db: z.number().min(-40).max(0),
});

const SceneBase = z.strictObject({
  id: z.string().regex(/^sc_[a-z0-9_]{2,40}$/),
  duration_sec: z.number().min(0.5).max(180),
  caption_text: z.string().min(1).max(600),
  claim_ids: z.array(Id).default([]),
  sfx: z.array(Sfx).max(6).default([]),
});

const Crop = z.strictObject({
  x: z.int().min(0), y: z.int().min(0), w: z.int().min(2), h: z.int().min(2),
});

/** Tramo de un vídeo existente. Conserva su audio, por eso no hay texto para TTS. */
const ClipScene = SceneBase.extend({
  renderer: z.literal("clip"),
  source_sha256: Sha256,
  in_sec: z.number().min(0),
  out_sec: z.number().positive(),
  layout: z.enum(["face_track", "split_v", "screen_over_cam", "blur_fit"]),
  crops: z.array(Crop).max(2).default([]),
  tts_spoken_text: z.null(),
});

const HyperframesScene = SceneBase.extend({
  renderer: z.literal("hyperframes"),
  template: z.string().regex(/^[a-z0-9_]{3,60}$/),
  template_vars: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  media_assets: z.array(AssetPath).default([]),
  tts_spoken_text: SpokenText,
});

export const VariantManifest = z
  .strictObject({
    schema_version: z.literal(SCHEMA_VERSION),
    variant_id: Id,
    batch_id: Id,
    campaign_id: Id,
    profile_id: Id,
    version: z.int().min(1),
    locale: Locale,
    derived_from: Id.nullable(),
    mode: Mode,
    visual_archetype: Archetype,
    hook_strategy: z.enum([
      "pain_point", "paradox", "number_first", "demo_first", "question", "mistake", "before_after",
    ]),
    compliance: z.strictObject({ ai_facts: z.array(AiFact), disclosure: Disclosure }),
    canvas: z.strictObject({
      width: z.literal(1080),
      height: z.literal(1920),
      fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)]),
      safe_zone: z.strictObject({
        top_px: z.literal(269), bottom_px: z.literal(672), left_px: z.literal(65), right_px: z.literal(120),
      }),
    }),
    audio: z.strictObject({
      tts: z
        .strictObject({ engine: z.enum(["zonos3_mini", "qwen3_tts"]), voice_id: z.string().min(1) })
        .nullable(),
      music_track: AssetPath.nullable(),
      music_ducking: z.boolean(),
      target_lufs: z.literal(-16),
    }),
    scenes: z.array(z.discriminatedUnion("renderer", [ClipScene, HyperframesScene])).min(1).max(40),
    platform_copy: z.strictObject({
      youtube: z.strictObject({ title: z.string().min(1).max(100), description: z.string().max(5000) }),
      instagram: z.strictObject({ caption: z.string().max(2200) }),
      tiktok: z.strictObject({ caption: z.string().max(2200) }),
      x: z.strictObject({ text: z.string().min(1).max(280) }),
    }),
  })
  .superRefine((m, ctx) => {
    const fail = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    const total = m.scenes.reduce((s, x) => s + x.duration_sec, 0);
    if (total < 3 || total > 180) fail(["scenes"], `duración total ${total.toFixed(2)} s fuera de 3-180`);
    if (new Set(m.scenes.map((s) => s.id)).size !== m.scenes.length) fail(["scenes"], "id de escena repetido");
    m.scenes.forEach((s, i) => {
      if (s.renderer === "clip") {
        if (Math.abs(s.out_sec - s.in_sec - s.duration_sec) > 0.05)
          fail(["scenes", i, "duration_sec"], "no coincide con out_sec - in_sec");
        const need = s.layout === "split_v" || s.layout === "screen_over_cam" ? 2 : 0;
        if (s.crops.length < need) fail(["scenes", i, "crops"], `${s.layout} necesita 2 recortes`);
      }
    });
    const speaks = m.scenes.some((s) => s.renderer === "hyperframes");
    if (speaks && !m.audio.tts) fail(["audio", "tts"], "hay escenas con locución y falta la voz");
    const voiceFacts = ["generic_synthetic_voice", "own_cloned_voice"] as const;
    if (m.audio.tts && !voiceFacts.some((f) => m.compliance.ai_facts.includes(f)))
      fail(["compliance", "ai_facts"], "se usa TTS y no consta");
    const expected = decideDisclosure(m.compliance.ai_facts);
    for (const k of Object.keys(expected) as (keyof typeof expected)[])
      if (expected[k] && !m.compliance.disclosure[k])
        fail(["compliance", "disclosure", k], "se puede añadir una etiqueta, pero no quitar una obligatoria");
    if (URL_LIKE.test(m.platform_copy.x.text)) fail(["platform_copy", "x", "text"], "sin enlaces en X");
    if ((m.derived_from === null) !== (m.locale === "es"))
      fail(["derived_from"], "en v1 el español es el original y el inglés la derivada");
  });
export type VariantManifest = z.infer<typeof VariantManifest>;
```

```ts
// file: packages/contracts/src/qa.ts
import { z } from "zod";
import { Id, SCHEMA_VERSION, Sha256 } from "./common.js";

export const QA_CHECKS = [
  "manifest_valid", "resolution", "fps", "video_codec", "pixel_format", "audio_codec",
  "duration", "file_size", "moov_first", "no_edit_list", "loudness", "true_peak",
  "black_frames", "frozen_frames", "silence", "safe_zone", "banned_words",
  "no_url_in_x", "claims_backed", "asset_licenses", "disclosure",
] as const;

export const QAReport = z
  .strictObject({
    schema_version: z.literal(SCHEMA_VERSION),
    variant_id: Id,
    version: z.int().min(1),
    mp4_sha256: Sha256,
    ffmpeg_version: z.string(),
    created_at: z.iso.datetime(),
    checks: z.array(
      z.strictObject({
        id: z.enum(QA_CHECKS),
        status: z.enum(["pass", "fail", "warn"]),
        measured: z.union([z.string(), z.number(), z.boolean()]).nullable(),
        expected: z.string(),
        at_sec: z.number().nullable(),
      }),
    ),
    verdict: z.enum(["pass", "fail"]),
    contact_sheet: z.string(),
  })
  .superRefine((r, ctx) => {
    const seen = new Set(r.checks.map((c) => c.id));
    const missing = QA_CHECKS.filter((c) => !seen.has(c));
    if (missing.length) ctx.addIssue({ code: "custom", path: ["checks"], message: `faltan: ${missing.join(", ")}` });
    const shouldFail = r.checks.some((c) => c.status === "fail");
    if (shouldFail !== (r.verdict === "fail"))
      ctx.addIssue({ code: "custom", path: ["verdict"], message: "no concuerda con los controles" });
  });
export type QAReport = z.infer<typeof QAReport>;
```

```ts
// file: packages/contracts/src/patch.ts
import { z } from "zod";
import { Id, SCHEMA_VERSION, Sha256 } from "./common.js";

/** Lo único que un comentario de revisión puede tocar. */
export const PATCHABLE =
  /^\/(scenes\/\d+(\/(duration_sec|caption_text|tts_spoken_text|template|template_vars\/\w+|media_assets|layout|crops|in_sec|out_sec|sfx))?|scenes\/-|audio\/(music_track|music_ducking|tts\/voice_id)|platform_copy\/(youtube\/(title|description)|instagram\/caption|tiktok\/caption|x\/text))$/;

const PatchPath = z.string().regex(PATCHABLE, "campo no editable desde la revisión");

export const ReviewPatch = z
  .strictObject({
    schema_version: z.literal(SCHEMA_VERSION),
    review_id: z.string().min(1),
    variant_id: Id,
    base_version: z.int().min(1),
    /** Bloqueo optimista: el parche se rechaza si el manifiesto ha cambiado. */
    base_manifest_sha256: Sha256,
    ops: z.array(
      z.discriminatedUnion("op", [
        z.strictObject({ op: z.literal("replace"), path: PatchPath, value: z.json(), comment_id: z.string() }),
        z.strictObject({ op: z.literal("add"), path: PatchPath, value: z.json(), comment_id: z.string() }),
        z.strictObject({ op: z.literal("remove"), path: PatchPath, comment_id: z.string() }),
      ]),
    ).max(50),
    unresolved: z.array(z.strictObject({ comment_id: z.string(), question: z.string().min(3) })).default([]),
  })
  .refine((p) => p.ops.length + p.unresolved.length > 0, "parche vacío");
export type ReviewPatch = z.infer<typeof ReviewPatch>;
```

```ts
// file: packages/contracts/src/publish.ts
import { z } from "zod";
import { Id, SCHEMA_VERSION, Sha256, UtcDate } from "./common.js";

const Media = z.strictObject({ sha256: Sha256, bytes: z.int().positive().max(300_000_000), duration_sec: z.number().min(3).max(180) });
/** 128 bits aleatorios: la URL pública no se puede adivinar. */
const R2Key = z.string().regex(/^m\/[a-f0-9]{32}\.mp4$/);

const JobBase = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  job_id: Id,
  variant_id: Id,
  social_account_id: Id,
  scheduled_at: UtcDate,
  media: Media,
  ai_label: z.boolean(),
});

export const PublishJob = z.discriminatedUnion("platform", [
  JobBase.extend({
    platform: z.literal("youtube"), executor: z.literal("local"), local_path: z.string().min(1),
    title: z.string().min(1).max(100), description: z.string().max(5000),
    made_for_kids: z.literal(false),
  }),
  JobBase.extend({
    platform: z.literal("instagram"), executor: z.enum(["cloud", "local"]), r2_key: R2Key,
    caption: z.string().max(2200), share_to_feed: z.boolean(),
  }),
  JobBase.extend({
    platform: z.literal("tiktok"), executor: z.enum(["cloud", "local", "manual"]), r2_key: R2Key.nullable(),
    suggested_caption: z.string().max(2200),
  }),
  JobBase.extend({
    platform: z.literal("x"), executor: z.literal("manual"), text: z.string().min(1).max(280),
  }),
]);
export type PublishJob = z.infer<typeof PublishJob>;

/** Una variante se publica como máximo una vez por cuenta, aunque se reprograme. */
export const idempotencyKey = (j: Pick<PublishJob, "social_account_id" | "variant_id">) =>
  `${j.social_account_id}:${j.variant_id}`;
```

## 5. Esquema SQL

Las fechas son texto ISO-8601 UTC. Los JSON se validan con Zod antes de escribir. Cambios respecto al informe: dos bases, idioma y derivación de variantes, bloqueo de trabajos, reintentos y clases de error.

```sql
-- file: packages/contracts/migrations/local/0001_init.sql
PRAGMA foreign_keys = ON;

CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand_kit_json TEXT NOT NULL CHECK (json_valid(brand_kit_json)),
  voice_config_json TEXT NOT NULL CHECK (json_valid(voice_config_json)),   -- por idioma
  audio_policy_json TEXT NOT NULL CHECK (json_valid(audio_policy_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
) STRICT;

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  mode TEXT NOT NULL CHECK (mode IN ('source_clip','zero_source')),
  objective TEXT NOT NULL CHECK (objective IN ('repurpose','app_promo','organic_growth','lead_gen')),
  title TEXT NOT NULL,
  brief_json TEXT NOT NULL CHECK (json_valid(brief_json)),
  attribution_code TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
) STRICT;

CREATE TABLE content_batches (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  source_ref TEXT,
  source_sha256 TEXT,
  status TEXT NOT NULL DEFAULT 'generating'
    CHECK (status IN ('generating','in_review','approved','discarded')),
  winner_variant_id TEXT REFERENCES variants(id),
  quota_json TEXT CHECK (quota_json IS NULL OR json_valid(quota_json)),    -- cuota antes y después
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK ((status = 'approved') = (winner_variant_id IS NOT NULL))
) STRICT;

CREATE TABLE variants (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES content_batches(id),
  variant_slot INTEGER NOT NULL CHECK (variant_slot IN (1,2,3)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  locale TEXT NOT NULL DEFAULT 'es' CHECK (locale IN ('es','en')),
  derived_from TEXT REFERENCES variants(id),
  visual_archetype TEXT NOT NULL,
  hook_strategy TEXT NOT NULL,
  manifest_json TEXT NOT NULL CHECK (json_valid(manifest_json)),
  manifest_sha256 TEXT NOT NULL,
  mp4_path TEXT,
  mp4_sha256 TEXT,
  duration_sec REAL,
  framejam_review_id TEXT,
  ai_facts_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ai_facts_json)),
  disclosure_json TEXT NOT NULL CHECK (json_valid(disclosure_json)),
  qa_report_json TEXT CHECK (qa_report_json IS NULL OR json_valid(qa_report_json)),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','qa_failed','ready_review','superseded','rejected','winner')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (batch_id, variant_slot, locale, version),
  CHECK ((locale = 'es') = (derived_from IS NULL)),
  CHECK (status NOT IN ('ready_review','winner') OR (mp4_sha256 IS NOT NULL AND qa_report_json IS NOT NULL))
) STRICT;

CREATE UNIQUE INDEX ux_variants_one_winner ON variants(batch_id, locale) WHERE status = 'winner';
CREATE INDEX ix_batches_campaign ON content_batches(campaign_id, created_at);
CREATE INDEX ix_batches_source ON content_batches(source_sha256) WHERE source_sha256 IS NOT NULL;
CREATE INDEX ix_variants_taxonomy ON variants(hook_strategy, visual_archetype);   -- v2
```

```sql
-- file: packages/contracts/migrations/cloud/0001_init.sql
CREATE TABLE social_accounts (
  id TEXT PRIMARY KEY,                       -- id propio, nunca el open_id de TikTok
  profile_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('youtube','instagram','tiktok','x')),
  locale TEXT NOT NULL CHECK (locale IN ('es','en')),
  publish_mode TEXT NOT NULL CHECK (publish_mode IN ('official_api','tiktok_inbox','manual')),
  external_account_id TEXT,
  handle TEXT NOT NULL,
  oauth_scopes TEXT NOT NULL DEFAULT '',
  access_token_enc TEXT,
  refresh_token_enc TEXT,
  prev_refresh_token_enc TEXT,
  access_expires_at TEXT,
  refresh_expires_at TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,
  refresh_lease_until TEXT,                  -- evita dos rotaciones simultáneas
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','needs_reauth','paused')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (platform, handle),
  CHECK (publish_mode = 'manual' OR external_account_id IS NOT NULL)
) STRICT;

CREATE TABLE publish_jobs (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL,                  -- vive en la base local
  social_account_id TEXT NOT NULL REFERENCES social_accounts(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  executor TEXT NOT NULL CHECK (executor IN ('cloud','local','manual')),
  scheduled_at TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  creative_tags_json TEXT NOT NULL CHECK (json_valid(creative_tags_json)),   -- v2
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued','preparing','processing','publishing','published','inbox_sent','manual_pending','needs_check','failed','cancelled')),
  lease_owner TEXT,
  lease_until TEXT,
  next_attempt_at TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  remote_upload_ref TEXT,                    -- container_id, publish_id o sesión de subida
  remote_post_id TEXT,
  remote_post_url TEXT,
  error_class TEXT CHECK (error_class IN ('transient','auth','permanent','ambiguous')),
  last_error TEXT,                           -- sin tokens ni URL firmadas
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (status <> 'published' OR published_at IS NOT NULL)
) STRICT;

CREATE INDEX ix_jobs_due ON publish_jobs(executor, next_attempt_at)
  WHERE status IN ('queued','preparing','processing','publishing');
CREATE INDEX ix_jobs_account ON publish_jobs(social_account_id, published_at);

CREATE TABLE analytics_snapshots (
  id TEXT PRIMARY KEY,
  publish_job_id TEXT NOT NULL REFERENCES publish_jobs(id),
  captured_at TEXT NOT NULL,
  hours_since_publish INTEGER NOT NULL CHECK (hours_since_publish >= 0),
  views_raw INTEGER,
  engaged_views INTEGER,
  avg_watch_sec REAL,
  avg_watch_pct REAL,
  likes INTEGER, comments INTEGER, shares INTEGER, saves INTEGER,
  attributed_conversions INTEGER,
  metric_schema_version TEXT NOT NULL,
  raw_response_json TEXT CHECK (raw_response_json IS NULL OR json_valid(raw_response_json)),
  UNIQUE (publish_job_id, hours_since_publish, metric_schema_version)
) STRICT;
```

## 6. Etiquetado de IA

Se registran siempre los **hechos** (`ai_facts`) y `decideDisclosure` deduce la etiqueta de cada plataforma. Puedes añadir una etiqueta a mano; el contrato impide quitar una obligatoria.

| Hecho | YouTube | Instagram | TikTok | X | Aviso visible UE |
| --- | :-: | :-: | :-: | :-: | :-: |
| Guion, títulos o copys | – | – | – | – | – |
| Gráficos o animación no realistas | – | – | – | – | – |
| Música instrumental de fondo | – | – | – | – | – |
| Música generada como protagonista | Sí | – | – | – | – |
| Canción con voz generada | – | Sí | Sí | – | – |
| **Locución TTS genérica** | – | **Sí** | **Sí** | – | – |
| Clon de tu propia voz | – | Sí | Sí | – | Sí |
| Escena realista que no ocurrió | Sí | Sí | Sí | Sí | Sí |
| Hecho o lugar real alterado | Sí | Sí | Sí | Sí | Sí |
| Persona real alterada | Sí | Sí | Sí | Sí | Sí |

De dónde sale cada columna:

- **[YouTube](https://support.google.com/youtube/answer/14328491?hl=en):** pide declarar personas reales manipuladas, hechos o lugares alterados, escenas realistas que no ocurrieron y música como foco principal. Exime guiones, títulos, subtítulos, animación no realista y el clon de la propia voz. **No menciona la locución TTS genérica**; la dejamos sin etiqueta porque no encaja en ningún supuesto.
- **[Instagram](https://help.instagram.com/761121959519495):** pide etiquetar vídeo fotorrealista o audio que suene realista, y pone como ejemplo un reel con «a realistic AI voiceover».
- **[TikTok](https://support.tiktok.com/en/using-tiktok/creating-videos/ai-generated-content):** pide etiquetar todo contenido de IA con imágenes, audio o vídeo realistas.
- **X:** no hemos encontrado una norma general. La exigencia localizada afecta a [vídeos de conflictos armados](https://www.engadget.com/social-media/x-to-require-ai-labels-on-armed-conflict-videos-from-paid-creators-citing-times-of-war-183631400.html). Aplicamos un criterio prudente.
- **[AI Act, art. 50(4)](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50):** obliga a avisar de los *deepfakes*, que según la [Comisión](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act) se parecen a algo existente y pasarían por auténticos. Interpretamos que una voz genérica no lo es; la Comisión no lo aclara expresamente. Esto no es asesoramiento legal.

Las filas de música en Instagram y TikTok también son interpretación nuestra. Los criterios se revisan cada trimestre (tarea recurrente de `IMPLEMENTATION_PLAN.md`).

| Plataforma | Cómo se aplica |
| --- | --- |
| YouTube | `status.containsSyntheticMedia` = `disclosure.youtube` |
| Instagram | `is_ai_generated` = `disclosure.instagram` al crear el contenedor ([disponible desde junio de 2026](https://developers.facebook.com/documentation/instagram-platform/changelog)) |
| TikTok Inbox | La [referencia del endpoint](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) no incluye `is_aigc`. El aviso de publicación te pide activar «Contenido generado por IA» en **Más opciones**. |
| X | Casilla en la lista de publicación asistida. |
| Aviso UE | Texto visible en el vídeo desde el primer segundo, además de la etiqueta nativa. |

## 7. Máquinas de estado

Las transiciones son datos, no `if` repartidos. Cualquier otra transición lanza un error y se prueba de forma exhaustiva.

```ts
// file: packages/contracts/src/states.ts
export const BATCH = {
  generating: ["in_review", "discarded"],
  in_review: ["generating", "approved", "discarded"],
  approved: [],
  discarded: [],
} as const;

export const VARIANT = {
  draft: ["qa_failed", "ready_review", "winner", "rejected"],
  qa_failed: ["draft", "rejected"],
  ready_review: ["superseded", "rejected", "winner"],
  superseded: [],
  rejected: [],
  winner: [],
} as const;

export const JOB = {
  queued: ["preparing", "manual_pending", "cancelled", "failed"],
  preparing: ["processing", "queued", "needs_check", "manual_pending", "failed", "cancelled"],
  processing: ["publishing", "published", "inbox_sent", "queued", "needs_check", "failed", "cancelled"],
  publishing: ["published", "needs_check", "processing", "failed"],
  inbox_sent: ["published", "failed"],
  manual_pending: ["published", "cancelled"],
  needs_check: ["published", "queued", "manual_pending", "failed"],
  failed: ["queued", "manual_pending"],
  published: [],
  cancelled: [],
} as const;

type Machine = Readonly<Record<string, readonly string[]>>;
export function assertTransition(m: Machine, from: string, to: string): void {
  if (!m[from]?.includes(to)) throw new Error(`transición no permitida: ${from} -> ${to}`);
}

export const MAX_ATTEMPTS = 6;
/** 1, 2, 4, 8, 16 min… con tope de 1 h y ±20 % de variación. `rnd` en [0,1). */
export function backoffMs(attempt: number, rnd: number): number {
  return Math.round(Math.min(60_000 * 2 ** (attempt - 1), 3_600_000) * (0.8 + 0.4 * rnd));
}
```

### 7.1 Batches y variantes

- `generating → in_review`: exactamente tres variantes en `ready_review`. Si una falla el QA dos veces, el agente para y te lo dice.
- `in_review → approved`: la ganadora pasa a `winner` y las otras a `rejected` en la misma transacción.
- `ready_review → superseded`: al aplicar un parche se inserta la versión N+1. Las versiones no se sobrescriben.
- `draft → winner` solo vale para una derivada con su original en `winner` y QA aprobado. `vs` comprueba esa condición; la tabla de transiciones no puede expresarla.

### 7.2 Trabajos de publicación

| Plataforma | Recorrido |
| --- | --- |
| YouTube | `queued → preparing` (abre la subida reanudable y guarda la sesión) `→ processing` (sube) `→ published` (subido como privado con `publishAt`) |
| Instagram | `queued → preparing` (crea el contenedor 20 min antes) `→ processing` (espera `FINISHED`) `→ publishing` (a la hora exacta) `→ published` |
| TikTok | `queued → preparing → processing → inbox_sent`. Pasa a `published` con `vs publish done <job>` |
| X | `queued → manual_pending → published` con `vs publish done <job> --url …` |

En YouTube, `published_at` es la hora programada y `vs publish sync` confirma después que el vídeo es público.

**Reclamar un trabajo** es una única sentencia. Si no devuelve fila, otro ejecutor lo tiene:

```sql
UPDATE publish_jobs
SET lease_owner = :owner, lease_until = :now_plus_5m
WHERE id = (
  SELECT id FROM publish_jobs
  WHERE executor = :executor AND next_attempt_at <= :now
    AND status IN ('queued','preparing','processing','publishing')
    AND (lease_until IS NULL OR lease_until < :now)
  ORDER BY next_attempt_at LIMIT 1)
RETURNING *;
```

El cron del Worker corre cada minuto y avanza **un paso de un trabajo** por ejecución, para respetar los 10 ms de CPU del plan gratuito. La [espera de red no cuenta como CPU](https://developers.cloudflare.com/workers/platform/limits).

### 7.3 Errores

| Clase | Ejemplos | Respuesta |
| --- | --- | --- |
| `transient` | 429, 5xx, red caída antes de enviar | Reintento con `backoffMs`, respetando `Retry-After`. Tras 6 intentos, `failed`. |
| `auth` | `invalid_grant`, token revocado | Cuenta a `needs_reauth`. Sus trabajos no consumen intentos y esperan. |
| `permanent` | Vídeo rechazado, permiso ausente | `failed` sin reintento. |
| `ambiguous` | Se envió la orden de publicar y no llegó respuesta | `needs_check`. **Nunca se reintenta a ciegas.** |

Para salir de `needs_check` se consulta la plataforma: el `status_code` del contenedor en Instagram, el estado del `publish_id` en TikTok y la sesión reanudable en YouTube. Si no se puede confirmar, decides tú. Preferimos un vídeo sin publicar a uno duplicado.

Límites que se comprueban antes de reclamar: 50 publicaciones de Instagram en 24 h (la documentación cita 50 y 100; usamos el menor) y 5 borradores pendientes en TikTok.

### 7.4 Respaldo local

`vs publish run --local` ejecuta los mismos adaptadores en el PC contra la misma D1, por su API REST.

| Qué falla | Qué ocurre |
| --- | --- |
| El Worker | El PC cambia `executor` a `local` y reclama con el mismo bloqueo. Sin riesgo de duplicado. |
| R2, o no quieres activarlo | TikTok pasa a `FILE_UPLOAD` desde el PC. Instagram recibe el vídeo por un túnel temporal de `cloudflared` o pasa a manual. |
| D1 | No se tocan los tokens rotativos. YouTube espera e Instagram y TikTok pasan a paquete asistido. |
| El PC está apagado | Instagram y TikTok siguen. YouTube ya está programado en Google. |

### 7.5 Tokens OAuth

Cifrado AES-256-GCM con WebCrypto. Formato `v1.<iv>.<datos>`, con `account_id|campo` como datos autenticados, para que un token no se pueda mover a otra fila.

Renovación:

1. Obtener `refresh_lease_until` con una actualización condicionada a `token_version`. Si no hay fila, esperar y releer.
2. Llamar a la plataforma.
3. En **una sola sentencia**: `prev_refresh_token_enc = refresh_token_enc`, nuevos tokens, `token_version + 1`, bloqueo liberado.
4. Si el proceso muere entre 2 y 3, se prueba el token actual, luego el anterior y, si ambos fallan, `needs_reauth`.

| Plataforma | Cuándo renovar | Permisos solicitados desde v1 |
| --- | --- | --- |
| YouTube | Al usarlo. App OAuth en *Production*, porque en *Testing* caduca a los 7 días | `youtube.upload`, `youtube.readonly`, `yt-analytics.readonly` |
| Instagram | Quedan menos de 14 días de los 60 | `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_insights` |
| TikTok | Quedan menos de 2 h, según `expires_in` | `user.info.basic`, `video.upload`; además `video.list` y `user.info.stats` si Sandbox los concede |

## 8. Render y audio

### 8.1 Composición

- HyperFrames fijado en `0.10.82`, con `HYPERFRAMES_NO_TELEMETRY=1`. Solo se usan `lint`, `check`, `preview`, `snapshot` y `render`. Prohibidos `publish`, `share`, `cloud`, `add` y las funciones propias de TTS y música: `hyperframes doctor` propone Kokoro y MusicGen, que están en la lista negra.
- Las composiciones llevan `data-no-timeline` en la raíz y animan con CSS, WAAPI o Anime.js. **Comprobado:** una composición así pasa `lint` sin avisos y renderiza sus 60 fotogramas en 1080×1920.
- El paquete npm trae copias de GSAP en su carpeta `vendor`. Nosotros no las cargamos; un test bloquea cualquier petición o referencia a GSAP durante el render.
- Se renderiza por escena, con caché por hash de escena + plantilla + recursos + versión de HyperFrames. Así un parche solo repite lo que cambia.
- Fuentes locales con licencia OFL, autorizadas de forma expresa en la política de licencias. Sin peticiones de red durante el render.

### 8.2 Zona segura

Lienzo de 1080×1920. Margen superior 269 px, inferior 672, izquierdo 65 y derecho 120. Queda un área útil de 895×979 px. El margen derecho sube de 65 a 120 px respecto al informe porque es el que ya usas en tu canal.

Todo texto, logotipo o dato lleva `data-safe`. El QA mide con Playwright la caja de cada elemento `data-safe` cada 0,25 s y falla si sale del área. El vídeo y los fondos sí pueden ocupar todo el lienzo.

### 8.3 Reglas creativas de partida

Vienen de lo aprendido en tu canal y son ajustables por perfil: gancho hablado y visible en 0–1 s, prueba o dato entre los segundos 3 y 8, un cambio visual cada 4 s como máximo, subtítulos de 3–5 palabras en dos líneas y una sola llamada a la acción.

### 8.4 Voz

- Motor por defecto: ZONOS3-Mini, con código [MIT](https://github.com/Zyphra/ZONOS3-Mini/blob/main/LICENSE) y [pesos Apache-2.0](https://huggingface.co/Zyphra/ZONOS3-Mini). Incluye español entre sus 43 idiomas. Se usa su servidor ggml, que funciona en CPU, CUDA o Vulkan. No se instala el grupo `phonemize`, que trae eSpeak NG.
- **Sin verificar:** calidad en español, voces de catálogo en español y velocidad en este PC. Lo decide la tarea S1-08.
- Respaldo: Qwen3-TTS 0.6B, si cabe con descarga a CPU.
- El normalizador convierte fechas, importes, porcentajes, siglas y versiones a palabras en ambos idiomas. El contrato rechaza cualquier cifra en `tts_spoken_text`.
- Cada toma se vuelve a transcribir y se compara con el texto. Más de un 10 % de palabras distintas: otra toma, con un máximo de tres.

### 8.5 Música y efectos

- ACE-Step 1.5 (MIT) solo genera el **banco** (30–50 pistas), nunca dentro de un batch. Con ≤6 GB de VRAM su [guía](https://github.com/ace-step/ACE-Step-1.5#readme) recomienda el modelo 2B turbo con INT8 y descarga completa a CPU.
- Cada recurso tiene su entrada en `assets/licenses.json`: origen, licencia, hash y fecha. Sin entrada, el QA falla.
- Que la música sea original reduce el riesgo de reclamaciones de Content ID, pero no lo elimina.
- *Ducking* con `sidechaincompress`, micro-fades de 30 ms en cada corte.

### 8.6 Máster

Dos pasadas. La primera mide; la segunda normaliza con esos valores:

```bash
ffmpeg -i mix.mp4 -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null -

ffmpeg -y -i mix.mp4 \
  -vf "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p" \
  -c:v libx264 -profile:v high -level:v 4.2 -crf 18 -maxrate 14M -bufsize 28M -g 60 -flags +cgop \
  -c:a aac -b:a 128k -ar 48000 -ac 2 \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$I:measured_TP=$TP:measured_LRA=$LRA:measured_thresh=$TH:offset=$OFF:linear=true" \
  -use_editlist 0 -movflags +faststart master.mp4
```

**Comprobado** con FFmpeg 6.1 y una señal de prueba: -16,0 LUFS, `moov` antes de `mdat` y cero *edit lists*. Se repetirá en el PC con FFmpeg 9.1. NVENC se usa solo en borradores; el máster sale siempre de `libx264`.

### 8.7 Umbrales del QA

| Control | Falla si |
| --- | --- |
| Formato | No es 1080×1920, H.264 High, `yuv420p`, AAC de 48 kHz o 23–60 fps |
| Duración y peso | Fuera de 3–180 s, o ≥ 300 MB |
| Contenedor | `moov` después de `mdat`, o hay algún `elst` |
| Sonoridad | Fuera de -16 ± 1 LUFS, o pico real > -1,0 dBTP |
| Negro | ≥ 0,3 s seguidos |
| Congelado | ≥ 2,5 s, salvo escena con `template_vars.allow_static` |
| Silencio | ≥ 1,2 s por debajo de -45 dB; aviso desde 0,7 s |
| Contenido | Elemento fuera de zona segura, palabra prohibida, afirmación sin respaldo, recurso sin licencia o etiqueta de IA incoherente |

## 9. Worker en la nube

| Ruta | Función |
| --- | --- |
| `GET /`, `/privacy`, `/terms` | Páginas públicas que piden las plataformas |
| `GET\|HEAD /m/<token>.mp4` | Sirve el MP4 desde R2 con `Range`, sin redirecciones y con `X-Robots-Tag: noindex` |
| `GET /oauth/<plataforma>/callback` | Recibe el código, valida `state` y PKCE, cifra y guarda los tokens |
| `scheduled()` cada minuto | Avanza un paso de la cola |
| `scheduled()` cada día | Renueva tokens y borra de R2 lo ya publicado |

No existe ninguna ruta pública para encolar ni para leer trabajos. `vs` escribe en D1 y R2 con un token de Cloudflare limitado a esos dos recursos.

**R2 en 0 €:** el nivel gratuito son [10 GB al mes](https://developers.cloudflare.com/r2/pricing/), pero activarlo [suele exigir una tarjeta o PayPal](https://dev.to/yeagoo/cloudflare-r2-hands-on-guide-set-up-free-10gb-storage-zero-egress-object-storage-and-325n) y el exceso se factura. Por eso `vs` se niega a subir si el total superaría 5 GB, el Worker borra cada vídeo 24 h después de publicarse y el bucket caduca todo a los 7 días.

## 10. Lo que falta por comprobar

Cada punto tiene una tarea que lo resuelve antes de construir encima.

| Incógnita | Tarea | Si falla |
| --- | --- | --- |
| ZONOS3-Mini: español, velocidad y Windows | S1-08 | Compilar en WSL2; después Qwen3-TTS 0.6B |
| ACE-Step en 4 GB | S1-10 | Generar en CPU de noche, o banco CC0 |
| Coste de cuota por batch y fallo de `--agent` en `agy` 1.6.4 | S2-01 | Agente por defecto y roles en la skill |
| TikTok Sandbox + Inbox + prefijo `workers.dev` | S4-01 | `FILE_UPLOAD` desde el PC; después, asistido |
| Instagram con acceso estándar en cuenta propia | S4-06 | Asistido |
| 10 ms de CPU del Worker | S4-02 | Mover ese paso al PC |
