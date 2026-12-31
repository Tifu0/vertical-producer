const TAU = Math.PI * 2;
export const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => v * v * (3 - 2 * v);
/** Goes from 0 to 1 between two seconds. */
export const ramp = (t, from, to) => smooth(clamp((t - from) / (to - from)));
const wave = (t, hz, phase = 0) => Math.sin((t * hz + phase) * TAU);

/** Openness of the mouth. Only opens while one of the character's words is being heard. */
export function mouth(words, t) {
  const word = words.find(({ start, end }) => t > start && t < end);
  if (!word) return 0;
  const edge = clamp(Math.min(t - word.start, word.end - t) / 0.05);
  return edge * clamp(0.45 + 0.35 * wave(t, 4.3) + 0.2 * wave(t, 6.7, 0.16));
}

const MOODS = {
  neutral: { anger: 0, browUp: 0, wide: 1, smile: 0.15 },
  happy: { anger: -0.3, browUp: 0.5, wide: 1, smile: 1 },
  angry: { anger: 0.9, browUp: -0.3, wide: 0.92, smile: -0.7 },
  sad: { anger: -0.8, browUp: 0.3, wide: 0.88, smile: -1, nod: 0.12 },
  scared: { anger: -0.7, browUp: 1, wide: 1.2, smile: -0.6 },
  surprised: { anger: -0.4, browUp: 1.2, wide: 1.22, smile: 0 },
  smug: { anger: 0.25, browUp: 0.4, wide: 0.72, smile: 0.8, tilt: 0.08 },
};

/** Each one gets the second, the end of the scene and the end of its own voice, and returns only what it moves. `near` is the arm next to the others and `far` the opposite one. */
const ACTIONS = {
  idle: () => ({}),
  point: (t) => {
    const k = ramp(t, 0.1, 0.4);
    return { near: [0.2 + 1.15 * k, 0.05, 0.6 - 0.5 * k + 0.1 * wave(t, 3) * k], lean: 0.1 * k };
  },
  shrug: (t, end) => {
    const k = ramp(t, 0.15, 0.5) * (1 - ramp(t, end - 0.5, end - 0.1));
    const arm = [0.25 + 0.35 * k, 0.1 + 0.55 * k, 0.4 + 1.25 * k];
    return { near: arm, far: arm, tilt: -0.16 * k, hop: 0.018 * k };
  },
  wave: (t) => {
    const k = ramp(t, 0, 0.35);
    return { far: [0.2 * k, 0.12 + 2.3 * k + 0.25 * wave(t, 2) * k, 0.3 * k] };
  },
  think: (t) => {
    const k = ramp(t, 0.1, 0.5);
    return { near: [0.95 * k, 0, 0.3 + 1.75 * k], tilt: 0.14 * k, gaze: [0.4, 0.8 * k] };
  },
  cheer: (t) => {
    const k = ramp(t, 0, 0.3);
    const arm = [0.2 * k, 0.12 + 1.95 * k + 0.12 * wave(t, 2.4) * k, 0.2];
    // The near arm goes up in front: to the side it would go into the other character.
    const front = [1.6 * k, -0.1 * k, 0.35 + 0.1 * wave(t, 2.4) * k];
    return { near: front, far: arm, hop: 0.05 * k * Math.abs(wave(t, 1.2)) };
  },
  jump: (t) => {
    const k = ramp(t, 0.15, 0.25);
    const arm = [0.4 * k, 0.3 + 0.7 * k, 0.4 + 0.5 * k];
    return {
      near: [1.1 * k, 0, 0.35 + 0.9 * k],
      far: arm,
      hop: 0.07 * Math.sin(clamp((t - 0.12) / 0.32) * Math.PI),
      lean: -0.1 * k,
    };
  },
  // It starts at the edge of the frame, not outside: the first words are often heard before the walk ends.
  walk_in: (t) => walk(t, 0.65 * (1 - ramp(t, 0, 0.9)), t < 0.9, -1),
  // Whoever is talking hurries: the last word is still said on screen.
  walk_out: (t, end, spoken) => {
    const from = Math.max(end - 1.1, spoken - 0.1);
    return walk(t, 2.6 * ramp(t, from, end), t > from, 1);
  },
  // Brisk forward walk synced to ground travel & pace so feet never slide or snap into a stop.
  walk_forward: (t, _end, _spoken, actor) => {
    const pace = actor.walkPace ?? 1;
    const cycles = actor.walkCycles ?? t * 1.125;
    const swing = Math.sin(cycles * TAU);
    const leg = 0.36 * pace * swing;
    return {
      step: leg,
      near: [0.22 - 0.28 * pace * swing, 0.14, 0.45 + 0.15 * pace],
      far: [0.22 + 0.28 * pace * swing, 0.18, 0.45 + 0.15 * pace],
      hop: 0.014 * pace * Math.abs(swing),
      lean: 0.06 * pace,
    };
  },
  cross_arms: (t) => {
    const k = ramp(t, 0.08, 0.32);
    return {
      near: [0.68 * k, -0.05 * k, 1.18 * k],
      far: [0.62 * k, -0.04 * k, 1.12 * k],
      tilt: 0.09 * k,
      lean: -0.04 * k,
    };
  },
  eye_roll: (t) => {
    const k = ramp(t, 0.08, 0.35);
    return {
      near: [0.22 * k, 0.25 * k, 1.1 * k],
      far: [0.22 * k, 0.25 * k, 1.1 * k],
      tilt: -0.14 * k,
      gaze: [0, 0.95 * k],
    };
  },
  throw: (t) => {
    const wind = ramp(t, 0, 0.18) * (1 - ramp(t, 0.18, 0.36));
    const snap = ramp(t, 0.18, 0.45) * (1 - ramp(t, 0.65, 1.1));
    return {
      far: [0.3 + 1.55 * snap - 0.55 * wind, 0.28 + 0.2 * wind, 0.9 * wind + 0.2 * snap],
      near: [0.25, 0.08, 0.5],
      lean: 0.12 * snap - 0.08 * wind,
      hop: 0.025 * snap,
    };
  },
  stop: (t) => {
    const k = ramp(t, 0.05, 0.22);
    return {
      near: [0.2 + 1.25 * k, 0.04, 0.45 - 0.3 * k],
      far: [0.3 * k, 0.22 * k, 0.7 * k],
      lean: 0.14 * k,
      hop: 0.04 * Math.sin(clamp(t / 0.22) * Math.PI),
    };
  },
};

/** `away` is how many metres from the mark, and `heading` whether it goes back to it (-1) or leaves (1). */
function walk(t, away, moving, heading) {
  const swing = moving ? 0.5 * wave(t, 2.2) : 0;
  return {
    away,
    heading: moving ? heading : 0,
    step: swing,
    near: [swing, 0, 0.3],
    far: [-swing, 0, 0.3],
    hop: moving ? 0.02 * Math.abs(wave(t, 2.2)) : 0,
  };
}

/** Pose of an actor at a second of the scene. `side` is where the others are: -1 left, 1 right, 0 nobody. */
export function bodyPose(actor, t) {
  const { side, phase, duration, words, kicks } = actor;
  const mood = MOODS[actor.mood];
  const move = ACTIONS[actor.action](t, duration, words.at(-1)?.end ?? 0, actor);
  const open = mouth(words, t);
  const speaking = words.some(({ start, end }) => t > start - 0.1 && t < end + 0.1) ? 1 : 0;
  // A small jump with wide eyes at each zoom, so that the strong word is also seen in the body.
  const kick = Math.max(0, ...kicks.map(({ at }) => Math.sin(clamp((t - at) / 0.3) * Math.PI)));
  const near = side || 1;
  const rest = [0.15, 0.05, 0.35];
  const arms = near === 1 ? [move.far ?? rest, move.near ?? rest] : [move.near ?? rest, move.far ?? rest];
  const blinkAt = (t + phase * 2.3) % 2.7;
  const leaving = (move.heading ?? 0) * -near * 1.1;
  const front = actor.fourthWall;
  const forward = actor.action === "walk_forward";
  return {
    arms,
    walk: -near * (move.away ?? 0),
    turn: front ? 0 : leaving || (forward ? side * 0.16 : side * 0.4),
    step: move.step ?? 0,
    hop: (move.hop ?? 0) + 0.07 * kick,
    breath: 0.006 * wave(t, 0.45, phase),
    lean: 0.04 + (move.lean ?? 0),
    sway: 0.02 * wave(t, 0.4, phase),
    look: front
      ? 0.03 * wave(t, 0.3, phase)
      : (forward ? side * 0.1 : side * 0.16) + 0.05 * wave(t, 0.3, phase),
    nod: (mood.nod ?? 0) + 0.06 * wave(t, 1.8) * speaking,
    tilt: (mood.tilt ?? 0) + (move.tilt ?? 0),
    open,
    smile: mood.smile * (1 - open),
    anger: mood.anger,
    browUp: mood.browUp + 0.25 * speaking * wave(t, 0.9),
    wide: mood.wide + 0.2 * kick,
    blink: clamp(1 - Math.abs(blinkAt - 1.3) / 0.08),
    gaze: move.gaze ?? (front ? [0, 0] : [side * 0.5, 0]),
  };
}
