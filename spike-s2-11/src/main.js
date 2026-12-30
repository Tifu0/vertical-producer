import * as THREE from "./lib/three.js";
import { ball, box, character, group, pose } from "./character.js";

const TAU = Math.PI * 2;
const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => v * v * (3 - 2 * v);
/** Value at `t` between [second, value] keys. */
const key = (t, ...keys) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [b, v] = keys[i];
    const [a, u] = keys[i - 1];
    if (t < b) return u + (v - u) * smooth((t - a) / (b - a));
  }
  return keys.at(-1)[1];
};
const LINES = [
  { who: "bruno", from: 0.15, to: 2.35, chunks: [["¿Quién se ha comido", 0.15], ["MI PIZZA?", 1.25]] },
  { who: "luna", from: 3.1, to: 5.7, chunks: [["Ni idea…", 3.1], ["Habrá sido el gato.", 4.2]] },
  { who: "bruno", from: 7.1, to: 8.6, chunks: [["No tenemos gato.", 7.1]] },
];
const CUTS = { luna: 2.8, back: 6.5 };
const talking = (who, t) => {
  if (!LINES.some((l) => l.who === who && t >= l.from && t < l.to)) return 0;
  return clamp(0.42 + 0.38 * Math.sin(t * TAU * 4.3) + 0.25 * Math.sin(t * TAU * 6.7 + 1));
};
const blinks = (t, times) => Math.max(...times.map((b) => clamp(1 - Math.abs(t - b) / 0.08)));

// --- Stage -------------------------------------------------------------------------------------
const canvas = document.querySelector("#stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(1080, 1920, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#2a2550");
const camera = new THREE.PerspectiveCamera(30, 1080 / 1920, 0.1, 30);

scene.add(new THREE.HemisphereLight("#cfd4ff", "#6b4a5e", 1.5));
const lamp = new THREE.DirectionalLight("#ffdcae", 3.2);
lamp.position.set(1.8, 4.2, 3.6);
lamp.castShadow = true;
lamp.shadow.mapSize.set(1536, 1536);
Object.assign(lamp.shadow.camera, { left: -2.4, right: 2.4, top: 3, bottom: -1.5, near: 1, far: 10 });
lamp.shadow.radius = 4;
lamp.shadow.normalBias = 0.02;
scene.add(lamp);
const rim = new THREE.DirectionalLight("#6f8cff", 1.6);
rim.position.set(-3, 2.5, -2);
scene.add(rim);

// --- Kitchen -----------------------------------------------------------------------------------
const set = group(scene, 0, 0, 0);
box(set, [7, 0.1, 6], [0, -0.05, 0], "#b9764f", 0.01);
for (let i = -5; i <= 5; i++) box(set, [0.012, 0.004, 6], [i * 0.42, 0.001, 0], "#8f5638", 0.001);
box(set, [7, 5, 0.1], [0, 2.5, -1.5], "#4f6fae", 0.01, 0.95);
box(set, [7, 0.16, 0.05], [0, 0.08, -1.43], "#e9e2d2", 0.02);
// Counter with cupboards.
box(set, [2.3, 0.82, 0.6], [0.95, 0.41, -1.12], "#f0e4cf", 0.03);
box(set, [2.4, 0.08, 0.68], [0.95, 0.86, -1.1], "#7a4a35", 0.03);
for (const x of [0.2, 0.95, 1.7]) {
  box(set, [0.68, 0.66, 0.03], [x, 0.43, -0.81], "#fff3dc", 0.03);
  box(set, [0.18, 0.035, 0.04], [x, 0.66, -0.78], "#d8a23f", 0.015, 0.35);
}
box(set, [1.5, 0.05, 0.3], [1.0, 1.95, -1.3], "#7a4a35", 0.02);
[["#ef6f5e", 0.5, 0.26], ["#f6c445", 0.8, 0.34], ["#58b99d", 1.1, 0.22], ["#ef6f5e", 1.42, 0.3]].forEach(([c, x, h]) => {
  box(set, [0.2, h, 0.2], [x, 1.975 + h / 2, -1.3], c, 0.05);
  box(set, [0.16, 0.05, 0.16], [x, 1.99 + h, -1.3], "#fff3dc", 0.02);
});
// Fridge.
box(set, [0.92, 2.05, 0.7], [-1.0, 1.04, -1.05], "#79d0c4", 0.12, 0.35);
box(set, [0.86, 0.02, 0.02], [-1.0, 1.38, -0.695], "#4a9c93", 0.005);
for (const [y, h] of [[1.62, 0.3], [1.05, 0.42]]) box(set, [0.05, h, 0.07], [-0.66, y, -0.67], "#f4f7f7", 0.025, 0.3);
[["#f6c445", -1.2, 1.15], ["#ef6f5e", -1.05, 1.0], ["#fff3dc", -1.22, 0.9]].forEach(([c, x, y], i) => {
  box(set, [0.15, 0.17, 0.012], [x, y, -0.692], c, 0.005).rotation.z = [0.1, -0.12, 0.05][i];
});
// Window with a night sky.
box(set, [0.95, 1.05, 0.06], [0.2, 2.75, -1.44], "#fff3dc", 0.03);
box(set, [0.8, 0.9, 0.03], [0.2, 2.75, -1.41], "#1c2358", 0.01);
ball(set, [0.24, 0.24, 0.03], [0.36, 2.9, -1.39], "#fff1b8", 1);
// Table with the evidence.
const table = group(scene, 0, -0.1, 0.66);
box(table, [1.15, 0.07, 0.56], [0, 0.55, 0], "#e3a765", 0.03);
for (const x of [-0.48, 0.48]) for (const z of [-0.2, 0.2]) box(table, [0.07, 0.53, 0.07], [x, 0.265, z], "#c4854a", 0.02);
const pizzaBox = group(table, 0, 0.59, 0);
box(pizzaBox, [0.52, 0.045, 0.46], [0, 0.022, 0], "#d9a066", 0.01);
box(pizzaBox, [0.47, 0.012, 0.41], [0, 0.046, 0], "#f3dcb4", 0.005);
const lid = group(pizzaBox, 0, 0.04, -0.23);
box(lid, [0.52, 0.45, 0.025], [0, 0.22, 0], "#e8b57c", 0.01);
lid.rotation.x = -1.25;
[[-0.12, 0.05], [0.1, -0.06], [0.03, 0.12], [-0.03, -0.1], [0.17, 0.1]].forEach(([x, z], i) =>
  box(pizzaBox, [0.03, 0.014, 0.022], [x, 0.058, z], "#b8743a", 0.006).rotation.set(0, i, 0));

function slice(parent) {
  const g = group(parent, 0, 0, 0);
  const shape = new THREE.Shape([new THREE.Vector2(0, -0.17), new THREE.Vector2(0.115, 0.11), new THREE.Vector2(-0.115, 0.11)]);
  const cheese = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }),
    new THREE.MeshStandardMaterial({ color: "#ffc53d", roughness: 0.5 }),
  );
  cheese.castShadow = true;
  g.add(cheese);
  box(g, [0.27, 0.06, 0.055], [0, 0.125, 0.012], "#c98142", 0.025);
  for (const [x, y] of [[-0.045, 0.05], [0.045, 0.02], [-0.005, -0.06]]) ball(g, [0.06, 0.06, 0.02], [x, y, 0.032], "#d23a2e", 0.5);
  return g;
}

// --- Cast --------------------------------------------------------------------------------------
const bruno = character(scene, {
  at: [-0.45, 0, -0.05], skin: "#e9a77c", nose: "#dc9168", blush: "#e08466", hair: "#3b2430", eyes: "#3a2418", brow: 0.055,
  top: "#ff7a3d", trousers: "#38426e", shoes: "#f5efe3",
  dress: (body) => {
    box(body, [0.36, 0.1, 0.28], [0, 0.5, -0.02], "#e8632a", 0.05);
    box(body, [0.27, 0.14, 0.03], [0, 0.14, 0.16], "#e8632a", 0.03);
    for (const s of [-1, 1]) box(body, [0.018, 0.14, 0.018], [s * 0.06, 0.39, 0.155], "#fff3dc", 0.008);
  },
  style: (head) => {
    box(head, [0.72, 0.2, 0.62], [0, 0.6, -0.02], "#3b2430", 0.09);
    box(head, [0.71, 0.42, 0.2], [0, 0.42, -0.23], "#3b2430", 0.09);
    [[-0.24, 0.24, 0.3], [-0.05, 0.27, 0.1], [0.14, 0.24, -0.15], [0.28, 0.2, -0.4]].forEach(([x, h, r]) => {
      const tuft = box(head, [0.2, h, 0.24], [x, 0.7, 0.13], "#3b2430", 0.07);
      tuft.rotation.set(0.35, 0, r);
    });
  },
});
let sauce;
const luna = character(scene, {
  at: [0.45, 0, -0.05], skin: "#ffd0ad", nose: "#f5b592", blush: "#ff9d92", hair: "#d8437f", eyes: "#1f5d50",
  top: "#fff3dc", lower: "#2fa58d", trousers: "#2fa58d", shoes: "#f6c445",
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
    ball(sauce, [0.075, 0.05, 0.014], [0.115, -0.16, 0.0], "#d8301f", 0.35);
    ball(sauce, [0.035, 0.035, 0.012], [0.165, -0.195, -0.004], "#d8301f", 0.35);
    ball(sauce, [0.045, 0.03, 0.012], [-0.125, -0.175, 0.0], "#d8301f", 0.35);
  },
});
const evidence = slice(scene);

// --- Direction ---------------------------------------------------------------------------------
const breath = (t, phase) => 0.006 * Math.sin((t * 0.45 + phase) * TAU);
function direct(t) {
  const talkB = talking("bruno", t);
  const talkL = talking("luna", t);
  // Bruno: accuses, waits, discovers.
  const point = key(t, [0.9, 0], [1.2, 1], [2.3, 1], [2.75, 0.1]);
  const doubt = key(t, [6.5, 0], [6.9, 1]);
  const shock = key(t, [8.75, 0], [8.9, 1]);
  pose(bruno, {
    turn: 0.42, twist: key(t, [0, 0], [1.2, 0.12], [6.5, 0]),
    hop: 0.09 * Math.abs(Math.sin(clamp((t - 1.2) / 0.45) * Math.PI)) + 0.11 * Math.sin(clamp((t - 8.75) / 0.3) * Math.PI),
    lean: 0.05 + 0.1 * key(t, [0.9, 0], [1.25, 1], [2.2, 0.4], [6.5, 0]) - 0.12 * shock,
    breath: breath(t, 0), nod: 0.05 + 0.1 * Math.sin(t * TAU * 1.9) * (talkB > 0) + 0.12 * shock, look: 0.25 - 0.1 * doubt, tilt: 0.14 * doubt * (1 - shock),
    arms: [
      t < 6 ? [0.15, 0.25, 0.5 + 0.7 * point] : [0.5 * shock, 0.3 + 0.7 * shock, 1.5 - 0.6 * shock],
      t < 6 ? [0.2 + 1.15 * point, 0.05, 0.6 - 0.5 * point + 0.12 * Math.sin(t * TAU * 3) * point] : [0.1 + 0.5 * shock, 0.25 + 0.75 * shock, 0.35 + 0.55 * shock],
    ],
    open: Math.max(talkB, 0.95 * shock), gaze: [0.5, -0.1 - 0.6 * shock], blink: blinks(t, [0.6, 2.5, 6.8, 8.2]), wide: 1 + 0.25 * shock,
    anger: key(t, [0, 0.8], [2.6, 0.9], [6.5, 0.7], [8.75, 0.7], [8.9, -0.6]), browUp: [shock, Math.max(shock, 0.9 * doubt)],
  });
  // Luna: chews, lies badly, is found out.
  const chew = t < 2.8 ? 0.16 * (0.5 + 0.5 * Math.sin(t * TAU * 2.4)) : 0;
  const shrug = key(t, [4.0, 0], [4.4, 1], [5.5, 1], [5.9, 0]);
  const caught = key(t, [8.8, 0], [9.05, 1]);
  pose(luna, {
    turn: -0.38, breath: breath(t, 0.4), sway: 0.03 * Math.sin(t * TAU * 0.5),
    look: -0.12 + key(t, [2.8, 0], [3.4, 0.45], [4.1, 0.5], [4.6, 0.1], [6.5, 0]) + 0.35 * caught, nod: -0.04 + 0.05 * Math.sin(t * TAU * 1.7) * (talkL > 0) + 0.06 * caught,
    tilt: -0.16 * shrug, hop: 0.018 * shrug,
    arms: [[0.25 + 0.35 * shrug, 0.1 + 0.55 * shrug, 0.4 + 1.25 * shrug], [0.25 + 0.35 * shrug, 0.1 + 0.55 * shrug, 0.4 + 1.25 * shrug]],
    open: Math.max(talkL, chew, 0.25 * caught), mouthWidth: caught ? 0.15 + 0.09 * caught : undefined,
    gaze: [key(t, [0, -0.5], [2.9, -0.4], [3.3, 0.9], [4.1, 0.9], [4.4, -0.6], [6.3, -0.7], [8.8, -0.5], [9.0, 0.6]), key(t, [2.9, 0], [3.3, 0.5], [4.4, 0]) ],
    blink: blinks(t, [1.6, 3.0, 4.15, 5.8, 6.05, 7.6]), wide: 1.05 + 0.12 * caught, browUp: [0.6 + 0.6 * shrug, 0.6 + 0.6 * shrug], anger: -0.5,
  });
  // The slice hides behind her head and falls on the table at 8.6 s.
  const fall = clamp((t - 8.35) / 0.4);
  const bounce = t > 8.75 ? 0.07 * Math.abs(Math.sin(clamp((t - 8.75) / 0.28) * Math.PI)) : 0;
  evidence.visible = t >= 8.35;
  evidence.position.set(0.36 - 0.04 * fall, 1.95 - 1.4 * fall * fall + bounce, 0.5 + 0.1 * fall);
  evidence.rotation.set(-1.45 * smooth(fall), 0, 2.6 * (1 - fall) + 0.5);

  // Camera: two-shot, close-up of Luna, back to a tighter two-shot.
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

// --- Captions ----------------------------------------------------------------------------------
const caption = document.querySelector("#caption");
const cues = LINES.flatMap((l) => l.chunks.map(([text, from], i) => ({ text, from, who: l.who, to: l.chunks[i + 1]?.[1] ?? l.to + 0.3 })));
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
