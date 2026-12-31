import { z } from "zod";
import { hasContent, NO_CONTENT, POPUP_CONTENT, ZoomStyle } from "./common.js";

/** Name of a set or a style. The files behind it belong to the template, not to the script. */
const Name = z.string().regex(/^[a-z][a-z0-9_]{2,40}$/);
const CharacterId = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/);

/** What the animation library can do. An action exists here only if every style can play it. */
const Action = z.enum([
  "idle",
  "point",
  "shrug",
  "wave",
  "think",
  "cheer",
  "jump",
  "walk_in",
  "walk_out",
  "walk_forward",
  "cross_arms",
  "eye_roll",
  "throw",
  "stop",
]);
const Mood = z.enum(["neutral", "happy", "angry", "sad", "scared", "surprised", "smug"]);

const Color = z.string().regex(/^#[0-9a-f]{6}$/);
/** What a character looks like, in terms that any style can draw. */
const Look = z.strictObject({
  height: z.enum(["child", "adult", "tall"]),
  skin: Color,
  eyes: Color,
  hair: Color,
  hair_style: z.enum(["short", "long", "buns", "ponytail", "cap", "bald"]),
  outfit: z.enum(["hoodie", "dungarees", "shirt", "jacket"]),
  top: Color,
  bottom: Color,
  /** Shoes, buttons and hair ties. */
  accent: Color,
});

const Character = z.strictObject({
  id: CharacterId,
  name: z.string().min(1).max(40),
  personality: z.string().min(3).max(300),
  voice_id: z.string().min(1),
  /** `null` for a narrator, who is only heard. */
  look: Look.nullable(),
});

export const StoryIdea = z.strictObject({
  premise: z.string().min(10).max(600),
  tone: z.string().min(3).max(120),
  /** `null` lets each variant choose its own. */
  style: Name.nullable().default(null),
});

export const Story = z.strictObject({
  premise: z.string().min(10).max(600),
  ending: z.string().min(10).max(600),
  /** The look: models, sets, palette and light. Changing it leaves the rest of the script as it is. */
  style: Name,
  cast: z.array(Character).min(1).max(6),
});

/**
 * A moment that hits when the voice reaches `cue`, a phrase of the caption: the camera gets close to whoever speaks,
 * something jumps in, or both. Each one brings its own sound. The camera always pushes in slowly, so `push` is not here.
 */
const Beat = z
  .strictObject({
    cue: z.string().min(1).max(80),
    zoom: ZoomStyle.exclude(["push"]).nullable().default(null),
    popup: z
      .strictObject({ ...POPUP_CONTENT, tone: z.enum(["yellow", "red", "blue"]).optional() })
      .refine(hasContent, NO_CONTENT)
      .nullable()
      .default(null),
  })
  .refine((b) => b.zoom !== null || b.popup !== null, "a beat needs a zoom or a popup");

/** One line of the script is one scene: it has one voice and one camera, and it is corrected on its own. */
export const Shot = z.strictObject({
  /** Someone in the cast. A speaker who is not among the actors is a narrator. */
  speaker: CharacterId,
  set: Name,
  camera: z.strictObject({
    framing: z.enum(["wide", "medium", "close_up"]),
    /** Whom it frames; `null` for everyone. */
    on: CharacterId.nullable(),
    move: z.enum(["static", "track_back", "whip_pan", "orbit_180", "split"]).default("static"),
  }),
  actors: z
    .array(z.strictObject({ id: CharacterId, action: Action, mood: Mood }))
    .min(1)
    .max(4),
  /** `rests` leaves it in front; `held`, `falls`, `float` and `toss` start from the character in `by`. */
  prop: z
    .strictObject({
      name: z.enum([
        "pizza",
        "phone",
        "gift",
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
      ]),
      motion: z.enum(["rests", "held", "falls", "float", "toss"]),
      by: CharacterId,
    })
    .optional(),
  /** In the order in which they are spoken. */
  beats: z.array(Beat).max(4).default([]),
});
type Shot = z.infer<typeof Shot>;
type Problem = { path: (string | number)[]; message: string };

const repeats = (values: readonly string[]) => new Set(values).size !== values.length;

/** What the fields cannot say on their own: who exists, who is in the shot and who sounds like whom. */
export function storyProblems(
  story: z.infer<typeof Story>,
  scenes: readonly { caption: string; shot: Shot | undefined }[],
): Problem[] {
  const problems: Problem[] = [];
  const cast = story.cast.map((character) => character.id);
  if (repeats(cast)) problems.push({ path: ["story", "cast"], message: "repeated character" });
  if (repeats(story.cast.map((character) => character.voice_id)))
    problems.push({ path: ["story", "cast"], message: "two characters share a voice" });
  scenes.forEach(({ shot, caption }, i) => {
    const fail = (field: string, message: string) =>
      problems.push({ path: ["scenes", i, "shot", field], message });
    if (!shot) {
      problems.push({ path: ["scenes", i], message: "every scene of a story needs its shot" });
      return;
    }
    const actors = shot.actors.map((actor) => actor.id);
    if (!cast.includes(shot.speaker)) fail("speaker", `${shot.speaker} is not in the cast`);
    const strangers = actors.filter((id) => !cast.includes(id));
    if (strangers.length > 0) fail("actors", `not in the cast: ${strangers.join(", ")}`);
    const unseen = story.cast.filter(({ id, look }) => look === null && actors.includes(id));
    if (unseen.length > 0) fail("actors", `without a look: ${unseen.map(({ id }) => id).join(", ")}`);
    let from = 0;
    for (const { cue } of shot.beats) {
      const found = caption.indexOf(cue, from);
      if (found < 0) fail("beats", `"${cue}" is not in the caption, or not in this order`);
      else from = found + cue.length;
    }
    if (shot.prop && !actors.includes(shot.prop.by)) fail("prop", `${shot.prop.by} is not in the shot`);
    if (repeats(actors)) fail("actors", "the same character twice");
    if (shot.camera.on !== null && !actors.includes(shot.camera.on))
      fail("camera", `${shot.camera.on} is not in the shot`);
  });
  return problems;
}
