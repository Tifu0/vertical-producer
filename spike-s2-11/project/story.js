// src/main.js
import * as THREE2 from "./lib/three.js";

// src/character.js
import * as THREE from "./lib/three.js";
var mats = /* @__PURE__ */ new Map();
var mat = (color, roughness = 0.75) => {
  const key2 = `${color}/${roughness}`;
  if (!mats.has(key2)) mats.set(key2, new THREE.MeshStandardMaterial({ color, roughness }));
  return mats.get(key2);
};
function box(parent, [w, h, d], [x, y, z], color, radius = 0.03, roughness) {
  const mesh = new THREE.Mesh(new THREE.RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2.01, h / 2.01, d / 2.01)), mat(color, roughness));
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function ball(parent, [w, h, d], [x, y, z], color, roughness = 0.5) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), mat(color, roughness));
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
var group = (parent, x, y, z) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};
function character(scene2, look) {
  const root = group(scene2, ...look.at);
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
  for (const s of [-1, 1]) ball(face, [0.1, 0.055, 0.012], [s * 0.235, -0.085, -2e-3], look.blush, 0.9);
  const mouth = group(face, 0, -0.155, 4e-3);
  const lips = ball(mouth, [0.15, 0.02, 0.03], [0, 0, 0], "#4a1420", 0.6);
  const tongue = ball(mouth, [0.08, 0.02, 0.02], [0, -0.02, 0.01], "#e8697a", 0.6);
  look.style(head, face);
  return { root, body, head, face, legs, arms, eyes, brows, lips, tongue, mouth };
}
function pose(c, p) {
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
  c.tongue.scale.y = 1e-3 + open * 0.05;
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

// src/main.js
var TAU = Math.PI * 2;
var clamp = (v) => Math.min(1, Math.max(0, v));
var smooth = (v) => v * v * (3 - 2 * v);
var key = (t, ...keys) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [b, v] = keys[i];
    const [a, u] = keys[i - 1];
    if (t < b) return u + (v - u) * smooth((t - a) / (b - a));
  }
  return keys.at(-1)[1];
};
var LINES = [
  { who: "bruno", from: 0.15, to: 2.35, chunks: [["\xBFQui\xE9n se ha comido", 0.15], ["MI PIZZA?", 1.25]] },
  { who: "luna", from: 3.1, to: 5.7, chunks: [["Ni idea\u2026", 3.1], ["Habr\xE1 sido el gato.", 4.2]] },
  { who: "bruno", from: 7.1, to: 8.6, chunks: [["No tenemos gato.", 7.1]] }
];
var CUTS = { luna: 2.8, back: 6.5 };
var talking = (who, t) => {
  if (!LINES.some((l) => l.who === who && t >= l.from && t < l.to)) return 0;
  return clamp(0.42 + 0.38 * Math.sin(t * TAU * 4.3) + 0.25 * Math.sin(t * TAU * 6.7 + 1));
};
var blinks = (t, times) => Math.max(...times.map((b) => clamp(1 - Math.abs(t - b) / 0.08)));
var canvas = document.querySelector("#stage");
var renderer = new THREE2.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(1080, 1920, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE2.PCFShadowMap;
renderer.toneMapping = THREE2.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
var scene = new THREE2.Scene();
scene.background = new THREE2.Color("#2a2550");
var camera = new THREE2.PerspectiveCamera(30, 1080 / 1920, 0.1, 30);
scene.add(new THREE2.HemisphereLight("#cfd4ff", "#6b4a5e", 1.5));
var lamp = new THREE2.DirectionalLight("#ffdcae", 3.2);
lamp.position.set(1.8, 4.2, 3.6);
lamp.castShadow = true;
lamp.shadow.mapSize.set(1536, 1536);
Object.assign(lamp.shadow.camera, { left: -2.4, right: 2.4, top: 3, bottom: -1.5, near: 1, far: 10 });
lamp.shadow.radius = 4;
lamp.shadow.normalBias = 0.02;
scene.add(lamp);
var rim = new THREE2.DirectionalLight("#6f8cff", 1.6);
rim.position.set(-3, 2.5, -2);
scene.add(rim);
var set = group(scene, 0, 0, 0);
box(set, [7, 0.1, 6], [0, -0.05, 0], "#b9764f", 0.01);
for (let i = -5; i <= 5; i++) box(set, [0.012, 4e-3, 6], [i * 0.42, 1e-3, 0], "#8f5638", 1e-3);
box(set, [7, 5, 0.1], [0, 2.5, -1.5], "#4f6fae", 0.01, 0.95);
box(set, [7, 0.16, 0.05], [0, 0.08, -1.43], "#e9e2d2", 0.02);
box(set, [2.3, 0.82, 0.6], [0.95, 0.41, -1.12], "#f0e4cf", 0.03);
box(set, [2.4, 0.08, 0.68], [0.95, 0.86, -1.1], "#7a4a35", 0.03);
for (const x of [0.2, 0.95, 1.7]) {
  box(set, [0.68, 0.66, 0.03], [x, 0.43, -0.81], "#fff3dc", 0.03);
  box(set, [0.18, 0.035, 0.04], [x, 0.66, -0.78], "#d8a23f", 0.015, 0.35);
}
box(set, [1.5, 0.05, 0.3], [1, 1.95, -1.3], "#7a4a35", 0.02);
[["#ef6f5e", 0.5, 0.26], ["#f6c445", 0.8, 0.34], ["#58b99d", 1.1, 0.22], ["#ef6f5e", 1.42, 0.3]].forEach(([c, x, h]) => {
  box(set, [0.2, h, 0.2], [x, 1.975 + h / 2, -1.3], c, 0.05);
  box(set, [0.16, 0.05, 0.16], [x, 1.99 + h, -1.3], "#fff3dc", 0.02);
});
box(set, [0.92, 2.05, 0.7], [-1, 1.04, -1.05], "#79d0c4", 0.12, 0.35);
box(set, [0.86, 0.02, 0.02], [-1, 1.38, -0.695], "#4a9c93", 5e-3);
for (const [y, h] of [[1.62, 0.3], [1.05, 0.42]]) box(set, [0.05, h, 0.07], [-0.66, y, -0.67], "#f4f7f7", 0.025, 0.3);
[["#f6c445", -1.2, 1.15], ["#ef6f5e", -1.05, 1], ["#fff3dc", -1.22, 0.9]].forEach(([c, x, y], i) => {
  box(set, [0.15, 0.17, 0.012], [x, y, -0.692], c, 5e-3).rotation.z = [0.1, -0.12, 0.05][i];
});
box(set, [0.95, 1.05, 0.06], [0.2, 2.75, -1.44], "#fff3dc", 0.03);
box(set, [0.8, 0.9, 0.03], [0.2, 2.75, -1.41], "#1c2358", 0.01);
ball(set, [0.24, 0.24, 0.03], [0.36, 2.9, -1.39], "#fff1b8", 1);
var table = group(scene, 0, -0.1, 0.66);
box(table, [1.15, 0.07, 0.56], [0, 0.55, 0], "#e3a765", 0.03);
for (const x of [-0.48, 0.48]) for (const z of [-0.2, 0.2]) box(table, [0.07, 0.53, 0.07], [x, 0.265, z], "#c4854a", 0.02);
var pizzaBox = group(table, 0, 0.59, 0);
box(pizzaBox, [0.52, 0.045, 0.46], [0, 0.022, 0], "#d9a066", 0.01);
box(pizzaBox, [0.47, 0.012, 0.41], [0, 0.046, 0], "#f3dcb4", 5e-3);
var lid = group(pizzaBox, 0, 0.04, -0.23);
box(lid, [0.52, 0.45, 0.025], [0, 0.22, 0], "#e8b57c", 0.01);
lid.rotation.x = -1.25;
[[-0.12, 0.05], [0.1, -0.06], [0.03, 0.12], [-0.03, -0.1], [0.17, 0.1]].forEach(([x, z], i) => box(pizzaBox, [0.03, 0.014, 0.022], [x, 0.058, z], "#b8743a", 6e-3).rotation.set(0, i, 0));
function slice(parent) {
  const g = group(parent, 0, 0, 0);
  const shape = new THREE2.Shape([new THREE2.Vector2(0, -0.17), new THREE2.Vector2(0.115, 0.11), new THREE2.Vector2(-0.115, 0.11)]);
  const cheese = new THREE2.Mesh(
    new THREE2.ExtrudeGeometry(shape, { depth: 0.022, bevelSize: 8e-3, bevelThickness: 8e-3, bevelSegments: 2 }),
    new THREE2.MeshStandardMaterial({ color: "#ffc53d", roughness: 0.5 })
  );
  cheese.castShadow = true;
  g.add(cheese);
  box(g, [0.27, 0.06, 0.055], [0, 0.125, 0.012], "#c98142", 0.025);
  for (const [x, y] of [[-0.045, 0.05], [0.045, 0.02], [-5e-3, -0.06]]) ball(g, [0.06, 0.06, 0.02], [x, y, 0.032], "#d23a2e", 0.5);
  return g;
}
var bruno = character(scene, {
  at: [-0.45, 0, -0.05],
  skin: "#e9a77c",
  nose: "#dc9168",
  blush: "#e08466",
  hair: "#3b2430",
  eyes: "#3a2418",
  brow: 0.055,
  top: "#ff7a3d",
  trousers: "#38426e",
  shoes: "#f5efe3",
  dress: (body) => {
    box(body, [0.36, 0.1, 0.28], [0, 0.5, -0.02], "#e8632a", 0.05);
    box(body, [0.27, 0.14, 0.03], [0, 0.14, 0.16], "#e8632a", 0.03);
    for (const s of [-1, 1]) box(body, [0.018, 0.14, 0.018], [s * 0.06, 0.39, 0.155], "#fff3dc", 8e-3);
  },
  style: (head) => {
    box(head, [0.72, 0.2, 0.62], [0, 0.6, -0.02], "#3b2430", 0.09);
    box(head, [0.71, 0.42, 0.2], [0, 0.42, -0.23], "#3b2430", 0.09);
    [[-0.24, 0.24, 0.3], [-0.05, 0.27, 0.1], [0.14, 0.24, -0.15], [0.28, 0.2, -0.4]].forEach(([x, h, r]) => {
      const tuft = box(head, [0.2, h, 0.24], [x, 0.7, 0.13], "#3b2430", 0.07);
      tuft.rotation.set(0.35, 0, r);
    });
  }
});
var sauce;
var luna = character(scene, {
  at: [0.45, 0, -0.05],
  skin: "#ffd0ad",
  nose: "#f5b592",
  blush: "#ff9d92",
  hair: "#d8437f",
  eyes: "#1f5d50",
  top: "#fff3dc",
  lower: "#2fa58d",
  trousers: "#2fa58d",
  shoes: "#f6c445",
  dress: (body) => {
    box(body, [0.32, 0.24, 0.04], [0, 0.29, 0.145], "#2fa58d", 0.02);
    for (const s of [-1, 1]) {
      box(body, [0.065, 0.2, 0.33], [s * 0.14, 0.45, 0], "#2fa58d", 0.02);
      ball(body, [0.045, 0.045, 0.03], [s * 0.12, 0.37, 0.168], "#f6c445", 0.3);
    }
  },
  style: (head, face) => {
    box(head, [0.73, 0.2, 0.62], [0, 0.6, -0.02], "#d8437f", 0.1);
    box(head, [0.72, 0.5, 0.22], [0, 0.38, -0.22], "#d8437f", 0.1);
    const fringe = box(head, [0.46, 0.15, 0.1], [-0.13, 0.55, 0.28], "#d8437f", 0.05);
    fringe.rotation.z = 0.16;
    box(head, [0.24, 0.13, 0.1], [0.23, 0.56, 0.27], "#d8437f", 0.05).rotation.z = -0.3;
    for (const s of [-1, 1]) {
      box(head, [0.12, 0.32, 0.15], [s * 0.35, 0.36, 0.08], "#d8437f", 0.05);
      ball(head, [0.27, 0.27, 0.27], [s * 0.27, 0.78, -0.04], "#d8437f", 0.7);
      ball(head, [0.15, 0.07, 0.15], [s * 0.24, 0.68, -0.03], "#f6c445", 0.5);
    }
    sauce = group(face, 0, 0, 0);
    ball(sauce, [0.075, 0.05, 0.014], [0.115, -0.16, 0], "#d8301f", 0.35);
    ball(sauce, [0.035, 0.035, 0.012], [0.165, -0.195, -4e-3], "#d8301f", 0.35);
    ball(sauce, [0.045, 0.03, 0.012], [-0.125, -0.175, 0], "#d8301f", 0.35);
  }
});
var evidence = slice(scene);
var breath = (t, phase) => 6e-3 * Math.sin((t * 0.45 + phase) * TAU);
function direct(t) {
  const talkB = talking("bruno", t);
  const talkL = talking("luna", t);
  const point = key(t, [0.9, 0], [1.2, 1], [2.3, 1], [2.75, 0.1]);
  const doubt = key(t, [6.5, 0], [6.9, 1]);
  const shock = key(t, [8.75, 0], [8.9, 1]);
  pose(bruno, {
    turn: 0.42,
    twist: key(t, [0, 0], [1.2, 0.12], [6.5, 0]),
    hop: 0.09 * Math.abs(Math.sin(clamp((t - 1.2) / 0.45) * Math.PI)) + 0.11 * Math.sin(clamp((t - 8.75) / 0.3) * Math.PI),
    lean: 0.05 + 0.1 * key(t, [0.9, 0], [1.25, 1], [2.2, 0.4], [6.5, 0]) - 0.12 * shock,
    breath: breath(t, 0),
    nod: 0.05 + 0.1 * Math.sin(t * TAU * 1.9) * (talkB > 0) + 0.12 * shock,
    look: 0.25 - 0.1 * doubt,
    tilt: 0.14 * doubt * (1 - shock),
    arms: [
      t < 6 ? [0.15, 0.25, 0.5 + 0.7 * point] : [0.5 * shock, 0.3 + 0.7 * shock, 1.5 - 0.6 * shock],
      t < 6 ? [0.2 + 1.15 * point, 0.05, 0.6 - 0.5 * point + 0.12 * Math.sin(t * TAU * 3) * point] : [0.1 + 0.5 * shock, 0.25 + 0.75 * shock, 0.35 + 0.55 * shock]
    ],
    open: Math.max(talkB, 0.95 * shock),
    gaze: [0.5, -0.1 - 0.6 * shock],
    blink: blinks(t, [0.6, 2.5, 6.8, 8.2]),
    wide: 1 + 0.25 * shock,
    anger: key(t, [0, 0.8], [2.6, 0.9], [6.5, 0.7], [8.75, 0.7], [8.9, -0.6]),
    browUp: [shock, Math.max(shock, 0.9 * doubt)]
  });
  const chew = t < 2.8 ? 0.16 * (0.5 + 0.5 * Math.sin(t * TAU * 2.4)) : 0;
  const shrug = key(t, [4, 0], [4.4, 1], [5.5, 1], [5.9, 0]);
  const caught = key(t, [8.8, 0], [9.05, 1]);
  pose(luna, {
    turn: -0.38,
    breath: breath(t, 0.4),
    sway: 0.03 * Math.sin(t * TAU * 0.5),
    look: -0.12 + key(t, [2.8, 0], [3.4, 0.45], [4.1, 0.5], [4.6, 0.1], [6.5, 0]) + 0.35 * caught,
    nod: -0.04 + 0.05 * Math.sin(t * TAU * 1.7) * (talkL > 0) + 0.06 * caught,
    tilt: -0.16 * shrug,
    hop: 0.018 * shrug,
    arms: [[0.25 + 0.35 * shrug, 0.1 + 0.55 * shrug, 0.4 + 1.25 * shrug], [0.25 + 0.35 * shrug, 0.1 + 0.55 * shrug, 0.4 + 1.25 * shrug]],
    open: Math.max(talkL, chew, 0.25 * caught),
    mouthWidth: caught ? 0.15 + 0.09 * caught : void 0,
    gaze: [key(t, [0, -0.5], [2.9, -0.4], [3.3, 0.9], [4.1, 0.9], [4.4, -0.6], [6.3, -0.7], [8.8, -0.5], [9, 0.6]), key(t, [2.9, 0], [3.3, 0.5], [4.4, 0])],
    blink: blinks(t, [1.6, 3, 4.15, 5.8, 6.05, 7.6]),
    wide: 1.05 + 0.12 * caught,
    browUp: [0.6 + 0.6 * shrug, 0.6 + 0.6 * shrug],
    anger: -0.5
  });
  const fall = clamp((t - 8.35) / 0.4);
  const bounce = t > 8.75 ? 0.07 * Math.abs(Math.sin(clamp((t - 8.75) / 0.28) * Math.PI)) : 0;
  evidence.visible = t >= 8.35;
  evidence.position.set(0.36 - 0.04 * fall, 1.95 - 1.4 * fall * fall + bounce, 0.5 + 0.1 * fall);
  evidence.rotation.set(-1.45 * smooth(fall), 0, 2.6 * (1 - fall) + 0.5);
  const shake = t > 1.2 && t < 1.6 ? 0.012 * Math.sin(t * 70) * (1.6 - t) / 0.4 : 0;
  if (t < CUTS.luna) {
    const k = key(t, [0, 0], [2.8, 1]);
    camera.fov = 30;
    camera.position.set(-0.15 + 0.15 * k, 1.42 + shake, 6.5 - 0.5 * k);
    camera.lookAt(0, 1.02, 0);
  } else if (t < CUTS.back) {
    const k = (t - CUTS.luna) / (CUTS.back - CUTS.luna);
    camera.fov = 26;
    camera.position.set(-0.08, 1.3, 4.5 - 0.5 * k);
    camera.lookAt(0.42, 1.32, 0);
  } else {
    const k = key(t, [6.5, 0], [8.6, 0.6], [8.9, 1]);
    camera.fov = 30;
    camera.position.set(0.1, 1.45, 6.1 - 0.3 * k);
    camera.lookAt(0, 1.02, 0);
  }
  camera.updateProjectionMatrix();
}
var caption = document.querySelector("#caption");
var cues = LINES.flatMap((l) => l.chunks.map(([text, from], i) => ({ text, from, who: l.who, to: l.chunks[i + 1]?.[1] ?? l.to + 0.3 })));
function subtitle(t) {
  const cue = cues.find((c) => t >= c.from && t < c.to);
  caption.textContent = cue?.text ?? "";
  if (!cue) return;
  caption.dataset.who = cue.who;
  const p = clamp((t - cue.from) / 0.16);
  caption.style.transform = `scale(${0.8 + 0.2 * p + 0.08 * Math.sin(p * Math.PI)})`;
}
function draw(t) {
  direct(t);
  subtitle(t);
  renderer.render(scene, camera);
}
window.__hf ??= {};
window.__hf.buildReady = { story: document.fonts.load('900 100px "Archivo"').then(() => draw(0)) };
window.addEventListener("hf-seek", (e) => draw(e.detail.time));
window.__draw = draw;
