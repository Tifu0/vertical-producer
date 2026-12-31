import { describe, expect, test } from "vitest";
import {
  AssetPath,
  assertTransition,
  BATCH,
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
  voiceOf,
} from "../src/index.js";
import { brief, clipManifest, HASH, instagramJob, manifest, storyManifest } from "./fixtures.js";

const valid = (schema: { safeParse(v: unknown): { success: boolean } }, v: unknown) =>
  schema.safeParse(v).success;
const changed = (base: () => any, edit: (m: any) => void) => {
  const m = base();
  edit(m);
  return m;
};

describe("VariantManifest", () => {
  test("accepts both modes", () => {
    expect(VariantManifest.safeParse(manifest()).error).toBeUndefined();
    expect(VariantManifest.safeParse(clipManifest()).error).toBeUndefined();
    const edited = changed(clipManifest, (m) => {
      Object.assign(m.scenes[0], {
        layout: "face_track",
        duration_sec: 9,
        hook_title: "Un título",
        key_words: ["Text,"],
      });
      m.scenes[0].cuts = [{ from_sec: 7, to_sec: 8 }];
      m.scenes[0].zooms = [{ from_sec: 9, to_sec: 11 }];
      m.scenes[0].popups = [{ at_sec: 6, text: "-50 %", emoji: "📉" }];
      m.scenes[0].caption_text = "text: 17.400 €";
      m.scenes[0].inserts = [{ kind: "figure", from_sec: 11, to_sec: 13, text: "17.400 €", label: "Total" }];
    });
    expect(VariantManifest.safeParse(edited).error).toBeUndefined();
  });

  test.each<[string, () => any, (m: any) => void]>([
    [
      "digits in the spoken text",
      manifest,
      (m) => {
        m.scenes[0].tts_spoken_text = "Pierdes 4 horas";
      },
    ],
    [
      "removing a required label",
      manifest,
      (m) => {
        m.compliance.disclosure.instagram = false;
      },
    ],
    [
      "undeclared TTS",
      manifest,
      (m) => {
        m.compliance.ai_facts = [];
      },
    ],
    [
      "voiceover without a voice",
      manifest,
      (m) => {
        m.audio.tts = null;
      },
    ],
    [
      "bare domain on X",
      manifest,
      (m) => {
        m.platform_copy.x.text = "mira miapp.com";
      },
    ],
    [
      "English without an original",
      manifest,
      (m) => {
        m.locale = "en";
      },
    ],
    [
      "unknown field",
      manifest,
      (m) => {
        m.extra = 1;
      },
    ],
    [
      "duplicate scene",
      manifest,
      (m) => {
        m.scenes.push(m.scenes[0]);
      },
    ],
    [
      "more than 180 s",
      manifest,
      (m) => {
        m.scenes[0].duration_sec = 180;
        m.scenes.push({ ...m.scenes[0], id: "sc_dos" });
      },
    ],
    [
      "split layout without crops",
      clipManifest,
      (m) => {
        m.scenes[0].crops = [];
      },
    ],
    [
      "duration different from the section",
      clipManifest,
      (m) => {
        m.scenes[0].out_sec = 20;
      },
    ],
    [
      "removed pauses that the duration does not count",
      clipManifest,
      (m) => {
        m.scenes[0].cuts = [{ from_sec: 7, to_sec: 8 }];
      },
    ],
    [
      "removed pauses out of order",
      clipManifest,
      (m) => {
        m.scenes[0].duration_sec = 8;
        m.scenes[0].cuts = [
          { from_sec: 9, to_sec: 10 },
          { from_sec: 7, to_sec: 8 },
        ];
      },
    ],
    [
      "a figure on screen that nobody says",
      clipManifest,
      (m) => {
        m.scenes[0].inserts = [{ kind: "figure", from_sec: 6, to_sec: 8, text: "300 %", label: "Ganancia" }];
      },
    ],
    [
      "a percentage insert backed only by a plain date number",
      clipManifest,
      (m) => {
        m.scenes[0].caption_text = "El 12 de mayo cambia todo";
        m.scenes[0].inserts = [{ kind: "figure", from_sec: 6, to_sec: 8, text: "12 %", label: "Subida" }];
      },
    ],
    [
      "a story without stylized_graphics declared",
      storyManifest,
      (m) => {
        m.compliance.ai_facts = ["generic_synthetic_voice"];
      },
    ],
    [
      "a popup during a full-screen insert",
      clipManifest,
      (m) => {
        m.scenes[0].inserts = [{ kind: "image", from_sec: 6, to_sec: 8, asset: "workspace/a.png" }];
        m.scenes[0].popups = [{ at_sec: 7, emoji: "🔥" }];
      },
    ],
    [
      "an insert that is too long",
      clipManifest,
      (m) => {
        m.scenes[0].inserts = [{ kind: "image", from_sec: 6, to_sec: 10, asset: "workspace/a.png" }];
      },
    ],
    [
      "a popup with letters as its emoji",
      clipManifest,
      (m) => {
        m.scenes[0].popups = [{ at_sec: 6, emoji: "abc" }];
      },
    ],
    [
      "a popup outside the section",
      clipManifest,
      (m) => {
        m.scenes[0].popups = [{ at_sec: 20, text: "-50 %" }];
      },
    ],
    [
      "a key word that is not in the caption",
      clipManifest,
      (m) => {
        m.scenes[0].key_words = ["dinero"];
      },
    ],
    [
      "a zoom outside the section",
      clipManifest,
      (m) => {
        m.scenes[0].layout = "face_track";
        m.scenes[0].zooms = [{ from_sec: 14, to_sec: 16 }];
      },
    ],
    [
      "a zoom in a layout with two areas",
      clipManifest,
      (m) => {
        m.scenes[0].zooms = [{ from_sec: 7, to_sec: 8 }];
      },
    ],
  ])("rejects %s", (_name, base, edit) => {
    expect(valid(VariantManifest, changed(base, edit))).toBe(false);
  });

  test("allows adding a label by hand", () => {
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

describe("stories", () => {
  test("each line uses the voice of its character, in any style", () => {
    for (const style of ["soft_blocks", "paper_cutout"]) {
      const story = VariantManifest.parse(
        changed(storyManifest, (m) => {
          m.story.style = style;
        }),
      );
      expect(story.scenes.map((scene) => voiceOf(story, scene))).toEqual(["voice_b", "voice_l"]);
    }
  });

  test("outside a story there is a single voice", () => {
    const m = VariantManifest.parse(manifest());
    expect(m.scenes.map((scene) => voiceOf(m, scene))).toEqual(["v"]);
  });

  test("a narrator speaks without being in the shot", () => {
    const m = changed(storyManifest, (m) => {
      m.story.cast.push({
        id: "narrator",
        name: "Narrador",
        personality: "Neutro",
        voice_id: "voice_n",
        look: null,
      });
      m.scenes[0].shot.speaker = "narrator";
    });
    expect(VariantManifest.safeParse(m).error).toBeUndefined();
  });

  test.each<[string, (m: any) => void]>([
    [
      "a line by a character outside the cast",
      (m) => {
        m.scenes[0].shot.speaker = "pepe";
      },
    ],
    [
      "an actor outside the cast",
      (m) => {
        m.scenes[0].shot.actors[0].id = "pepe";
      },
    ],
    [
      "the same actor twice in a shot",
      (m) => {
        m.scenes[0].shot.actors[1].id = "bruno";
      },
    ],
    [
      "a camera on someone who is not in the shot",
      (m) => {
        m.scenes[0].shot.actors.pop();
      },
    ],
    [
      "an actor without a look",
      (m) => {
        m.story.cast[0].look = null;
      },
    ],
    [
      "a prop of someone who is not in the shot",
      (m) => {
        m.scenes[0].shot.prop = { name: "pizza", motion: "falls", by: "pepe" };
      },
    ],
    [
      "an unknown action",
      (m) => {
        m.scenes[0].shot.actors[0].action = "moonwalk";
      },
    ],
    [
      "two characters with the same voice",
      (m) => {
        m.story.cast[1].voice_id = "voice_b";
      },
    ],
    [
      "a repeated character",
      (m) => {
        m.story.cast[1].id = "bruno";
      },
    ],
    [
      "a scene without a shot",
      (m) => {
        delete m.scenes[0].shot;
      },
    ],
    [
      "a beat whose cue is not in the caption",
      (m) => {
        m.scenes[0].shot.beats = [{ cue: "una palabra que no está", zoom: "hit" }];
      },
    ],
    [
      "beats in another order than the caption",
      (m) => {
        const [first, second] = m.scenes[0].caption_text.split(" ");
        m.scenes[0].shot.beats = [second, first].map((cue) => ({ cue, zoom: "punch" }));
      },
    ],
    [
      "a beat without a zoom or a popup",
      (m) => {
        m.scenes[0].shot.beats = [{ cue: m.scenes[0].caption_text }];
      },
    ],
    [
      "a story without its cast",
      (m) => {
        delete m.story;
      },
    ],
    [
      "a cast outside a story",
      (m) => {
        m.mode = "zero_source";
      },
    ],
  ])("rejects %s", (_name, edit) => {
    expect(valid(VariantManifest, changed(storyManifest, edit))).toBe(false);
  });

  test("the brief gives a premise and a tone, and leaves the style open", () => {
    const story = changed(brief, (b) => {
      b.mode = "story";
      delete b.source;
      b.story = { premise: "Alguien se come la pizza de Bruno", tone: "humor absurdo" };
    });
    expect(CampaignBrief.parse(story)).toMatchObject({ story: { style: null } });
    delete story.story.tone;
    expect(valid(CampaignBrief, story)).toBe(false);
  });

  test("supports reusable cinema look, actions, camera moves, props, motions and popup tones", () => {
    const raw = changed(storyManifest, (m) => {
      m.story.style = "cinema_3d";
      m.story.cast[1].look.hair_style = "ponytail";
      m.story.cast[1].look.outfit = "jacket";
      m.scenes[0].shot.set = "sunset_street";
      m.scenes[0].shot.camera = { framing: "medium", on: null, move: "orbit_180" };
      m.scenes[0].shot.actors[0].action = "walk_forward";
      m.scenes[0].shot.actors[1].action = "cross_arms";
      m.scenes[0].shot.prop = { name: "crown", motion: "float", by: "bruno" };
      m.scenes[0].shot.beats = [{ cue: "pizza", zoom: "punch", popup: { text: "ÉPICA", tone: "red" } }];
    });
    const parsed = VariantManifest.parse(raw);
    expect(parsed.scenes[0]?.renderer === "hyperframes" && parsed.scenes[0].shot?.camera.move).toBe(
      "orbit_180",
    );
    expect(parsed.scenes[1]?.renderer === "hyperframes" && parsed.scenes[1].shot?.camera.move).toBe("static");
    for (const move of ["track_back", "whip_pan", "orbit_180", "split"])
      expect(
        valid(
          VariantManifest,
          changed(storyManifest, (m) => {
            m.scenes[0].shot.camera.move = move;
          }),
        ),
      ).toBe(true);
    for (const action of ["walk_forward", "cross_arms", "eye_roll", "throw", "stop"])
      expect(
        valid(
          VariantManifest,
          changed(storyManifest, (m) => {
            m.scenes[0].shot.actors[0].action = action;
          }),
        ),
      ).toBe(true);
    for (const name of [
      "cup",
      "ticket",
      "book",
      "crown",
      "ice",
      "clock",
      "screen",
      "worm",
      "recycle",
      "music_note",
    ])
      expect(
        valid(
          VariantManifest,
          changed(storyManifest, (m) => {
            m.scenes[0].shot.prop = { name, motion: "toss", by: "bruno" };
          }),
        ),
      ).toBe(true);
    expect(
      valid(
        VariantManifest,
        changed(storyManifest, (m) => {
          m.scenes[0].shot.camera.move = "drone_flip";
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        VariantManifest,
        changed(storyManifest, (m) => {
          m.scenes[0].shot.beats = [{ cue: "pizza", popup: { text: "X", tone: "green" } }];
        }),
      ),
    ).toBe(false);
  });
});

describe("AI label", () => {
  test("a generic voice is labelled on Instagram and TikTok, not on YouTube", () => {
    expect(decideDisclosure(["generic_synthetic_voice"])).toEqual({
      youtube: false,
      instagram: true,
      tiktok: true,
      x: false,
      eu_visible_notice: false,
    });
  });

  test("an AI-written script is not labelled on any network", () => {
    expect(
      Object.values(decideDisclosure(["script_or_copy", "stylized_graphics", "background_music"])).some(
        Boolean,
      ),
    ).toBe(false);
  });
});

describe("inputs", () => {
  test("paths, spoken text and links", () => {
    expect(valid(AssetPath, "workspace/../x")).toBe(false);
    expect(valid(AssetPath, "C:/x")).toBe(false);
    expect(valid(SpokenText, "cuarenta y nueve euros")).toBe(true);
    expect(URL_LIKE.test("Ahorro de tiempo. Es genial")).toBe(false);
  });

  test("brief: rights and claims", () => {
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

  test("whatever sells something needs verified claims, whatever its objective", () => {
    const campaign = (product: object, claims: object[] = [], objective = "organic_growth") => {
      const { source: _, ...rest } = brief();
      const all = { ...rest, objective, mode: "zero_source", product, allowed_claims: claims };
      return CampaignBrief.safeParse(all).success;
    };
    const topic = { kind: "topic", ref: "una cafetería" };
    const claim = { id: "claim_abre", text: "Abre los domingos", evidence: "Germán" };
    expect(campaign(topic)).toBe(false);
    expect(campaign(topic, [claim])).toBe(true);
    expect(campaign({ ...topic, sells: false })).toBe(true);
    expect(campaign({ ...topic, sells: false }, [], "lead_gen")).toBe(false);
    expect(campaign({ kind: "url", ref: "https://example.com", sells: false }, [claim])).toBe(false);
  });

  test("a review only touches allowed fields", () => {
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
    expect(valid(ReviewPatch, { ...empty, unresolved: [{ comment_id: "c", question: "Which one?" }] })).toBe(
      true,
    );
  });

  test("QAReport requires every check and a consistent verdict", () => {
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

  test("PublishJob: UTC time and one post per account and variant", () => {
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
          j.r2_key = "m/guessable.mp4";
        }),
      ),
    ).toBe(false);
    const later = changed(instagramJob, (j) => {
      j.scheduled_at = "2027-01-05T18:00:00Z";
    });
    expect(idempotencyKey(later)).toBe(idempotencyKey(instagramJob()));
  });
});

describe("states", () => {
  test.each([
    ["batch", BATCH],
    ["variant", VARIANT],
    ["job", JOB],
  ] as const)("%s: every target exists", (_n, machine) => {
    for (const targets of Object.values(machine)) for (const t of targets) expect(machine).toHaveProperty(t);
  });

  test("published work is not published again", () => {
    expect(() => assertTransition(JOB, "published", "queued")).toThrow();
    expect(() => assertTransition(JOB, "publishing", "queued")).toThrow();
  });
});
