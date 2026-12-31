import * as THREE from "three";

export const sky = "sunset";
export const surface = [0, 0.05, 0.8];
export const trash = [1.12, 0.72, -0.15];

function sunsetBackdrop(scene) {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, "#24193f");
  grad.addColorStop(0.32, "#7c2c47");
  grad.addColorStop(0.62, "#d95b26");
  grad.addColorStop(0.84, "#ff9e42");
  grad.addColorStop(1.0, "#ffd480");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  scene.background = texture;
}

export function build({ box, ball, cyl, group }, root) {
  sunsetBackdrop(root);

  // Low sunset disc evoking desert dusk on the horizon.
  ball(root, [3.2, 3.2, 0.2], [0.25, 2.9, -11.5], "#ffd166", 0.9, { emissive: "#ff9b36", noShadow: true });

  // Wet/glossy asphalt road with warm neon reflection strips and crosswalk.
  box(root, [18, 0.12, 12], [0, -0.1, 3.6], "#1d1f2d", 0.01, 0.18);
  for (let i = -3; i <= 3; i++)
    box(root, [0.46, 0.008, 2.1], [i * 0.9, -0.036, 1.3], "#f2e9dc", 0.004, 0.5, { noShadow: true });
  for (const [x, w, color] of [
    [-2.4, 1.6, "#ff8b3d"],
    [0.1, 2.1, "#ff6b4a"],
    [2.6, 1.4, "#38d9c0"],
  ])
    box(root, [w, 0.006, 0.9], [x, -0.037, 2.9], color, 0.002, 0.15, {
      emissive: color,
      opacity: 0.28,
      noShadow: true,
    });

  // Sidewalk and curb.
  box(root, [18, 0.16, 5.2], [0, -0.08, -1.6], "#3b3a4a", 0.02, 0.42);
  box(root, [18, 0.06, 0.14], [0, -0.02, 0.96], "#6c6778", 0.01, 0.55);
  for (let i = -8; i <= 8; i++)
    box(root, [0.02, 0.006, 4.9], [i * 0.95, 0.002, -1.55], "#292836", 0.001, 0.8, { noShadow: true });

  // Modern urban cinema & neon shopfronts (generic signage bars, no trademarks).
  const buildings = [
    { x: -3.2, w: 2.8, h: 4.8, wall: "#2e2940", neon: "#38d9c0" },
    { x: -0.2, w: 3.1, h: 5.4, wall: "#3c2838", neon: "#ff9b36" },
    { x: 2.9, w: 2.9, h: 4.6, wall: "#292f42", neon: "#ff5c7c" },
  ];
  for (const b of buildings) {
    const facade = group(root, b.x, 0, -4.4);
    box(facade, [b.w, b.h, 1.2], [0, b.h / 2, 0], b.wall, 0.04, 0.65);
    // Warm marquee awning & neon bar.
    box(facade, [b.w * 0.92, 0.18, 0.85], [0, 2.05, 0.85], "#191a26", 0.03, 0.35);
    box(facade, [b.w * 0.86, 0.07, 0.08], [0, 2.06, 1.26], b.neon, 0.02, 0.3, {
      emissive: b.neon,
      noShadow: true,
    });
    // Vertical neon accent edge.
    box(facade, [0.055, 1.5, 0.055], [-b.w * 0.42, 3.1, 0.63], b.neon, 0.02, 0.3, {
      emissive: b.neon,
      noShadow: true,
    });
    // Warm glowing glass lobby & upper windows.
    box(facade, [b.w * 0.72, 1.55, 0.06], [0, 0.82, 0.61], "#ffbd69", 0.02, 0.25, {
      emissive: "#ff8c38",
      opacity: 0.78,
      noShadow: true,
    });
    for (const side of [-1, 1])
      for (const y of [2.9, 3.9])
        box(facade, [0.55, 0.62, 0.05], [side * b.w * 0.24, y, 0.62], "#ffd58a", 0.02, 0.3, {
          emissive: "#e87e30",
          opacity: 0.62,
          noShadow: true,
        });
  }

  // Streetlamps with warm sunset globes.
  for (const x of [-1.85, 1.95]) {
    cyl(root, [0.045, 0.065, 3.2], [x, 1.6, -0.85], "#1c1f2b", 0.35);
    box(root, [0.42, 0.06, 0.06], [x + (x < 0 ? 0.18 : -0.18), 3.15, -0.85], "#1c1f2b", 0.02, 0.35);
    ball(root, [0.24, 0.16, 0.24], [x + (x < 0 ? 0.34 : -0.34), 3.05, -0.85], "#ffe09a", 0.4, {
      emissive: "#ffae42",
      noShadow: true,
    });
  }

  // Urban trash bin on the right side for tossed props.
  const bin = group(root, trash[0], 0, trash[2]);
  cyl(bin, [0.22, 0.18, 0.68], [0, 0.34, 0], "#2d3548", 0.38);
  cyl(bin, [0.24, 0.24, 0.08], [0, 0.7, 0], "#47516b", 0.3);
  cyl(bin, [0.18, 0.18, 0.05], [0, 0.74, 0], "#151822", 0.8, 16, { noShadow: true });
}
