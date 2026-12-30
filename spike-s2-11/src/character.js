import * as THREE from "./lib/three.js";

const mats = new Map();
export const mat = (color, roughness = 0.75) => {
  const key = `${color}/${roughness}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness }));
  return mats.get(key);
};
export function box(parent, [w, h, d], [x, y, z], color, radius = 0.03, roughness) {
  const mesh = new THREE.Mesh(new THREE.RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2.01, h / 2.01, d / 2.01)), mat(color, roughness));
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
export function ball(parent, [w, h, d], [x, y, z], color, roughness = 0.5) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), mat(color, roughness));
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
export const group = (parent, x, y, z) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};

/** Big head, tapered body and mitten hands: a silhouette of our own, not the one of any existing game. */
export function character(scene, look) {
  const root = group(scene, ...look.at);
  const legs = [-1, 1].map((s) => {
    const leg = group(root, s * 0.13, 0.42, 0);
    box(leg, [0.19, 0.4, 0.21], [0, -0.17, 0], look.trousers, 0.05);
    box(leg, [0.22, 0.13, 0.34], [0, -0.355, 0.05], look.shoes, 0.06);
    return leg;
  });
  const body = group(root, 0, 0.42, 0);
  box(body, [0.52, 0.26, 0.33], [0, 0.1, 0], look.lower ?? look.top, 0.09);
  box(body, [0.46, 0.4, 0.3], [0, 0.32, 0], look.top, 0.1);
  look.dress?.(body);
  const arms = [-1, 1].map((s) => {
    const shoulder = group(body, s * 0.25, 0.44, 0);
    box(shoulder, [0.15, 0.27, 0.16], [s * 0.03, -0.1, 0], look.top, 0.07);
    const elbow = group(shoulder, s * 0.03, -0.22, 0);
    box(elbow, [0.135, 0.2, 0.145], [0, -0.07, 0], look.sleeve ?? look.top, 0.06);
    const hand = group(elbow, 0, -0.21, 0);
    box(hand, [0.15, 0.15, 0.13], [0, 0, 0], look.skin, 0.06);
    box(hand, [0.05, 0.1, 0.06], [-s * 0.07, 0.03, 0.05], look.skin, 0.025);
    return { shoulder, elbow, hand, side: s };
  });
  const head = group(body, 0, 0.52, 0);
  box(head, [0.68, 0.6, 0.58], [0, 0.31, 0], look.skin, 0.17, 0.65);
  for (const s of [-1, 1]) box(head, [0.08, 0.15, 0.13], [s * 0.35, 0.27, 0], look.skin, 0.04);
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
    box(brow, [0.15, look.brow ?? 0.035, 0.035], [0, 0, 0], look.hair, 0.015);
    return brow;
  });
  ball(face, [0.07, 0.055, 0.07], [0, -0.055, 0.01], look.nose, 0.6);
  for (const s of [-1, 1]) ball(face, [0.1, 0.055, 0.012], [s * 0.235, -0.085, -0.002], look.blush, 0.9);
  const mouth = group(face, 0, -0.155, 0.004);
  const lips = ball(mouth, [0.15, 0.02, 0.03], [0, 0, 0], "#4a1420", 0.6);
  const tongue = ball(mouth, [0.08, 0.02, 0.02], [0, -0.02, 0.01], "#e8697a", 0.6);
  look.style(head, face);
  return { root, body, head, face, legs, arms, eyes, brows, lips, tongue, mouth };
}

/** Everything a pose does not mention goes back to rest, so a frame never depends on the one before. */
export function pose(c, p) {
  c.root.rotation.y = p.turn ?? 0;
  c.body.rotation.set(p.lean ?? 0, p.twist ?? 0, p.sway ?? 0);
  c.body.position.y = 0.42 + (p.hop ?? 0) * 0.35 + (p.breath ?? 0);
  c.root.position.y = p.hop ?? 0;
  c.head.rotation.set(p.nod ?? 0, p.look ?? 0, p.tilt ?? 0);
  c.arms.forEach((a, i) => {
    const [raise = 0, out = 0, bend = 0] = p.arms?.[i] ?? [];
    a.shoulder.rotation.set(-raise, 0, a.side * (0.12 + out));
    a.elbow.rotation.set(-bend, 0, 0);
  });
  const open = p.open ?? 0;
  c.lips.scale.set(p.mouthWidth ?? 0.15 - open * 0.03, 0.02 + open * 0.13, 0.03);
  c.tongue.scale.y = 0.001 + open * 0.05;
  c.tongue.position.y = -open * 0.035;
  c.eyes.forEach(({ eye, pupil }) => {
    eye.scale.y = Math.max(0.06, (1 - (p.blink ?? 0)) * (p.wide ?? 1));
    pupil.position.set((p.gaze?.[0] ?? 0) * 0.032, (p.gaze?.[1] ?? 0) * 0.035, 0.022);
  });
  c.brows.forEach((b, i) => {
    b.position.y = 0.17 + (p.browUp?.[i] ?? 0) * 0.05;
    b.rotation.z = (i ? -1 : 1) * -(p.anger ?? 0) * 0.45;
  });
}
