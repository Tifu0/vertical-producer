import { bodyPose } from "./actions.js";

const HAIR = {
  short(kit, head, color) {
    kit.box(head, [0.72, 0.2, 0.62], [0, 0.6, -0.02], color, 0.09);
    kit.box(head, [0.71, 0.42, 0.2], [0, 0.42, -0.23], color, 0.09);
    for (const [x, height, turn] of [
      [-0.24, 0.24, 0.3],
      [-0.05, 0.27, 0.1],
      [0.14, 0.24, -0.15],
      [0.28, 0.2, -0.4],
    ])
      kit.box(head, [0.2, height, 0.24], [x, 0.7, 0.13], color, 0.07).rotation.set(0.35, 0, turn);
  },
  long(kit, head, color) {
    kit.box(head, [0.73, 0.2, 0.62], [0, 0.6, -0.02], color, 0.1);
    kit.box(head, [0.76, 0.85, 0.24], [0, 0.24, -0.22], color, 0.1);
    kit.box(head, [0.46, 0.15, 0.1], [-0.13, 0.55, 0.28], color, 0.05).rotation.z = 0.16;
    kit.box(head, [0.24, 0.13, 0.1], [0.23, 0.56, 0.27], color, 0.05).rotation.z = -0.3;
    for (const s of [-1, 1]) kit.box(head, [0.12, 0.5, 0.15], [s * 0.35, 0.28, 0.08], color, 0.05);
  },
  buns(kit, head, color, accent) {
    HAIR.long(kit, head, color);
    for (const s of [-1, 1]) {
      kit.ball(head, [0.27, 0.27, 0.27], [s * 0.27, 0.78, -0.04], color, 0.7);
      kit.ball(head, [0.15, 0.07, 0.15], [s * 0.24, 0.68, -0.03], accent, 0.5);
    }
  },
  ponytail(kit, head, color, accent) {
    kit.box(head, [0.72, 0.22, 0.62], [0, 0.58, -0.02], color, 0.1);
    kit.box(head, [0.68, 0.36, 0.22], [0, 0.4, -0.22], color, 0.09);
    kit.box(head, [0.42, 0.14, 0.11], [-0.14, 0.56, 0.27], color, 0.05).rotation.z = 0.2;
    for (const s of [-1, 1]) kit.box(head, [0.1, 0.34, 0.12], [s * 0.34, 0.36, 0.14], color, 0.05);
    kit.ball(head, [0.22, 0.12, 0.22], [0, 0.68, -0.24], accent, 0.45);
    const tail = kit.ball(head, [0.3, 0.36, 0.3], [0, 0.74, -0.34], color, 0.7);
    tail.rotation.x = 0.35;
  },
  cap(kit, head, color, accent) {
    kit.box(head, [0.71, 0.3, 0.2], [0, 0.36, -0.23], color, 0.09);
    const crown = kit.box(head, [0.73, 0.24, 0.64], [0, 0.62, -0.01], accent, 0.11);
    const peak = kit.box(head, [0.56, 0.05, 0.3], [0, 0.53, 0.42], accent, 0.02);
    // Their shadow would cover half of the face like a mask.
    crown.castShadow = peak.castShadow = false;
  },
  bald() {},
};

const OUTFIT = {
  hoodie(kit, body, look) {
    kit.box(body, [0.36, 0.1, 0.28], [0, 0.5, -0.02], look.top, 0.05);
    kit.box(body, [0.27, 0.14, 0.03], [0, 0.14, 0.16], look.top);
    for (const s of [-1, 1]) kit.box(body, [0.018, 0.14, 0.018], [s * 0.06, 0.39, 0.155], "#fff3dc", 0.008);
  },
  dungarees(kit, body, look) {
    kit.box(body, [0.32, 0.24, 0.04], [0, 0.29, 0.145], look.bottom, 0.02);
    for (const s of [-1, 1]) {
      kit.box(body, [0.065, 0.2, 0.33], [s * 0.14, 0.45, 0], look.bottom, 0.02);
      kit.ball(body, [0.045, 0.045, 0.03], [s * 0.12, 0.37, 0.168], look.accent, 0.3);
    }
  },
  shirt(kit, body, look) {
    kit.box(body, [0.3, 0.07, 0.28], [0, 0.5, 0], "#fff3dc", 0.03);
    kit.box(body, [0.07, 0.3, 0.03], [0, 0.31, 0.15], look.accent, 0.015);
  },
  jacket(kit, body, look) {
    kit.box(body, [0.26, 0.42, 0.03], [0, 0.31, 0.152], "#f4efe6", 0.015);
    for (const s of [-1, 1]) kit.box(body, [0.13, 0.42, 0.05], [s * 0.16, 0.31, 0.155], look.top, 0.025);
    kit.box(body, [0.36, 0.08, 0.28], [0, 0.5, -0.02], look.top, 0.035);
    // Crossbody bag strap and compact hip bag.
    const strap = kit.box(body, [0.045, 0.5, 0.025], [0.01, 0.28, 0.18], look.accent, 0.01);
    strap.rotation.z = 0.62;
    kit.box(body, [0.16, 0.12, 0.07], [-0.18, 0.08, 0.19], look.accent, 0.025);
  },
};
const SCALE = { child: 0.82, adult: 1, tall: 1.12 };

/** Big head, tapered body and mitten hands: a silhouette of our own. The style decides the proportions. */
export function character(kit, parent, look) {
  const { box, ball, group } = kit;
  const { head: headSize, legs: legSize, width } = kit.style.build;
  const hip = 0.42 * legSize;
  const place = group(parent);
  const root = group(place);
  root.scale.setScalar(SCALE[look.height]);
  const legs = [-1, 1].map((s) => {
    const leg = group(root, s * 0.13 * width, hip, 0);
    box(leg, [0.19 * width, hip - 0.02, 0.21], [0, 0.03 - hip / 2, 0], look.bottom, 0.05);
    box(leg, [0.22 * width, 0.13, 0.34], [0, 0.065 - hip, 0.05], look.accent, 0.06);
    return leg;
  });
  const body = group(root, 0, hip, 0);
  const trunk = group(body);
  trunk.scale.set(width, 1, 1);
  box(trunk, [0.52, 0.26, 0.33], [0, 0.1, 0], look.outfit === "dungarees" ? look.bottom : look.top, 0.09);
  box(trunk, [0.46, 0.4, 0.3], [0, 0.32, 0], look.top, 0.1);
  OUTFIT[look.outfit](kit, trunk, look);
  const arms = [-1, 1].map((s) => {
    const shoulder = group(body, s * 0.25 * width, 0.44, 0);
    box(shoulder, [0.15 * width, 0.27, 0.16], [s * 0.03, -0.1, 0], look.top, 0.07);
    const elbow = group(shoulder, s * 0.03, -0.22, 0);
    box(elbow, [0.135 * width, 0.2, 0.145], [0, -0.07, 0], look.top, 0.06);
    const hand = group(elbow, 0, -0.21, 0);
    box(hand, [0.15, 0.15, 0.13], [0, 0, 0], look.skin, 0.06);
    box(hand, [0.05, 0.1, 0.06], [-s * 0.07, 0.03, 0.05], look.skin, 0.025);
    return { shoulder, elbow, hand, side: s };
  });
  const head = group(body, 0, 0.52, 0);
  head.scale.setScalar(headSize);
  box(head, [0.68, 0.6, 0.58], [0, 0.31, 0], look.skin, 0.17, 0.65);
  for (const s of [-1, 1]) box(head, [0.08, 0.15, 0.13], [s * 0.35, 0.27, 0], look.skin, 0.04);
  HAIR[look.hair_style](kit, head, look.hair, look.accent);

  const face = group(head, 0, 0.3, 0.285);
  const eyes = [-1, 1].map((s) => {
    const eye = group(face, s * 0.145, 0.03, 0);
    ball(eye, [0.15, 0.19, 0.05], [0, 0, 0], "#ffffff", 0.25);
    const pupil = group(eye, 0, 0, 0.022);
    ball(pupil, [0.085, 0.115, 0.03], [0, 0, 0], look.eyes, 0.2);
    ball(pupil, [0.03, 0.035, 0.012], [0.018, 0.028, 0.014], "#ffffff", 0.2);
    return { eye, pupil };
  });
  const brows = [-1, 1].map((s) => {
    const brow = group(face, s * 0.145, 0.17, 0.015);
    box(brow, [0.15, 0.045, 0.035], [0, 0, 0], look.hair, 0.015);
    return brow;
  });
  ball(face, [0.07, 0.055, 0.07], [0, -0.055, 0.01], look.skin, 0.6);
  const lips = ball(face, [0.15, 0.02, 0.03], [0, -0.155, 0.004], "#4a1420", 0.6);
  const tongue = ball(face, [0.08, 0.02, 0.02], [0, -0.17, 0.014], "#e8697a", 0.6);
  // The corners of the mouth: they turn up or down with the mood.
  const corners = [-1, 1].map((s) =>
    ball(face, [0.05, 0.022, 0.02], [s * 0.07, -0.155, 0.004], "#4a1420", 0.6),
  );
  return { place, root, body, head, face, legs, arms, eyes, brows, lips, tongue, corners, hip };
}

/** Sets every joint each time: a frame never depends on the one drawn before. */
export function pose(c, actor, t) {
  const p = bodyPose(actor, t);
  c.place.position.set(actor.x + p.walk, 0, actor.z);
  c.place.rotation.y = p.turn;
  c.root.position.y = p.hop;
  c.body.position.y = c.hip + p.hop * 0.35 + p.breath;
  c.body.rotation.set(p.lean, 0, p.sway);
  c.head.rotation.set(p.nod, p.look, p.tilt);
  c.legs.forEach((leg, i) => {
    leg.rotation.x = (i ? -1 : 1) * p.step;
  });
  c.arms.forEach((arm, i) => {
    const [raise, out, bend] = p.arms[i];
    arm.shoulder.rotation.set(-raise, 0, arm.side * (0.12 + out));
    arm.elbow.rotation.set(-bend, 0, 0);
  });
  const { open, smile } = p;
  c.lips.scale.set(0.15 - open * 0.03, 0.02 + open * 0.13, 0.03);
  c.tongue.scale.y = 0.001 + open * 0.05;
  c.tongue.position.y = -0.155 - open * 0.035;
  c.corners.forEach((corner, i) => {
    corner.position.y = -0.155 + smile * 0.022;
    corner.rotation.z = (i ? 1 : -1) * smile * 0.7;
  });
  for (const { eye, pupil } of c.eyes) {
    eye.scale.y = Math.max(0.06, (1 - p.blink) * p.wide);
    pupil.position.set(p.gaze[0] * 0.032, p.gaze[1] * 0.035, 0.022);
  }
  c.brows.forEach((brow, i) => {
    brow.position.y = 0.17 + p.browUp * 0.05;
    brow.rotation.z = (i ? 1 : -1) * p.anger * 0.45;
  });
}
