export const HASH = "a".repeat(64);

export const manifest = (): any => ({
  schema_version: "1.0",
  variant_id: "var_abc1",
  batch_id: "bat_abc1",
  campaign_id: "camp_abc1",
  profile_id: "prof_abc1",
  version: 1,
  locale: "es",
  derived_from: null,
  mode: "zero_source",
  visual_archetype: "app_demo",
  hook_strategy: "pain_point",
  compliance: {
    ai_facts: ["generic_synthetic_voice"],
    disclosure: { youtube: false, instagram: true, tiktok: true, x: false, eu_visible_notice: false },
  },
  canvas: {
    width: 1080,
    height: 1920,
    fps: 30,
    safe_zone: { top_px: 269, bottom_px: 672, left_px: 65, right_px: 120 },
  },
  audio: {
    tts: { engine: "zonos3_mini", voice_id: "v" },
    music_track: "assets/music/a.wav",
    music_ducking: true,
    target_lufs: -16,
  },
  scenes: [
    {
      id: "sc_hook",
      duration_sec: 4,
      renderer: "hyperframes",
      template: "kinetic_hook",
      caption_text: "Pierdes 4 h",
      tts_spoken_text: "Pierdes cuatro horas.",
    },
  ],
  platform_copy: {
    youtube: { title: "t", description: "" },
    instagram: { caption: "" },
    tiktok: { caption: "" },
    x: { text: "Hola a todos" },
  },
});

export const clipManifest = (): any => {
  const m = manifest();
  m.mode = "source_clip";
  m.audio.tts = null;
  m.compliance = {
    ai_facts: [],
    disclosure: { youtube: false, instagram: false, tiktok: false, x: false, eu_visible_notice: false },
  };
  m.scenes = [
    {
      id: "sc_clip",
      duration_sec: 10,
      renderer: "clip",
      source_sha256: HASH,
      in_sec: 5,
      out_sec: 15,
      layout: "screen_over_cam",
      crops: [
        { x: 0, y: 0, w: 1920, h: 1080 },
        { x: 1920, y: 0, w: 1920, h: 1080 },
      ],
      caption_text: "texto",
      tts_spoken_text: null,
    },
  ];
  return m;
};

export const brief = (): any => ({
  schema_version: "1.0",
  campaign_id: "camp_a11",
  profile_id: "prof_a11",
  title: "Prueba",
  objective: "organic_growth",
  audience: "gente",
  cta: null,
  target_platforms: ["youtube"],
  allowed_archetypes: ["hybrid"],
  duration_sec: { min: 15, max: 45 },
  mode: "source_clip",
  source: { kind: "file", ref: "C:/a.mp4", rights: "own", rights_note: null },
});

export const instagramJob = (): any => ({
  schema_version: "1.0",
  job_id: "job_abc1",
  variant_id: "var_abc1",
  social_account_id: "acc_abc1",
  scheduled_at: "2026-12-31T18:00:00Z",
  media: { sha256: HASH, bytes: 9, duration_sec: 9 },
  ai_label: true,
  platform: "instagram",
  executor: "cloud",
  r2_key: `m/${"a".repeat(32)}.mp4`,
  caption: "",
  share_to_feed: true,
});
