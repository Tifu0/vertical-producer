import { z } from "zod";

/** Name of a set or a style. The files behind it belong to the template, not to the script. */
const Name = z.string().regex(/^[a-z][a-z0-9_]{2,40}$/);
const CharacterId = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/);

/** What the animation library can do. An action exists here only if every style can play it. */
const Action = z.enum(["idle", "point", "shrug", "wave", "think", "cheer", "jump", "walk_in", "walk_out"]);
const Mood = z.enum(["neutral", "happy", "angry", "sad", "scared", "surprised", "smug"]);

const Color = z.string().regex(/^#[0-9a-f]{6}$/);
/** What a character looks like, in terms that any style can draw. */
const Look = z.strictObject({
  height: z.enum(["child", "adult", "tall"]),
  skin: Color,
  eyes: Color,
  hair: Color,
  hair_style: z.enum(["short", "long", "buns", "cap", "bald"]),
  outfit: z.enum(["hoodie", "dungarees", "shirt"]),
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
  style: Name.default("soft_blocks"),
});

export const Story = z.strictObject({
  premise: z.string().min(10).max(600),
  ending: z.string().min(10).max(600),
  /** The look: models, sets, palette and light. Changing it leaves the rest of the script as it is. */
  style: Name,
  cast: z.array(Character).min(1).max(6),
});

/** One line of the script is one scene: it has one voice and one camera, and it is corrected on its own. */
export const Shot = z.strictObject({
  /** Someone in the cast. A speaker who is not among the actors is a narrator. */
  speaker: CharacterId,
  set: Name,
  camera: z.strictObject({
    framing: z.enum(["wide", "medium", "close_up"]),
    /** Whom it frames; `null` for everyone. */
    on: CharacterId.nullable(),
  }),
  actors: z
    .array(z.strictObject({ id: CharacterId, action: Action, mood: Mood }))
    .min(1)
    .max(4),
  /** `rests` leaves it in front of everyone; `held` and `falls` start from the character in `by`. */
  prop: z
    .strictObject({
      name: z.enum(["pizza", "phone", "gift"]),
      motion: z.enum(["rests", "held", "falls"]),
      by: CharacterId,
    })
    .optional(),
});
type Shot = z.infer<typeof Shot>;
type Problem = { path: (string | number)[]; message: string };

const repeats = (values: readonly string[]) => new Set(values).size !== values.length;

/** What the fields cannot say on their own: who exists, who is in the shot and who sounds like whom. */
export function storyProblems(story: z.infer<typeof Story>, shots: readonly (Shot | undefined)[]): Problem[] {
  const problems: Problem[] = [];
  const cast = story.cast.map((character) => character.id);
  if (repeats(cast)) problems.push({ path: ["story", "cast"], message: "repeated character" });
  if (repeats(story.cast.map((character) => character.voice_id)))
    problems.push({ path: ["story", "cast"], message: "two characters share a voice" });
  shots.forEach((shot, i) => {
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
    if (shot.prop && !actors.includes(shot.prop.by)) fail("prop", `${shot.prop.by} is not in the shot`);
    if (repeats(actors)) fail("actors", "the same character twice");
    if (shot.camera.on !== null && !actors.includes(shot.camera.on))
      fail("camera", `${shot.camera.on} is not in the shot`);
  });
  return problems;
}
