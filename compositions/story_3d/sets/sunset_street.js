import * as THREE from "three";

export const sky = "sunset";
export const surface = [0, 0.05, 0.8];
export const trash = [1.18, 0.72, -0.15];

const SPAN = 19.2;
const START_Z = -16.2;
const wrapZ = (z) => START_Z + ((((z - START_Z) % SPAN) + SPAN) % SPAN);

function sunsetBackdrop(scene) {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, "#3a1e47");
  grad.addColorStop(0.22, "#9c2f48");
  grad.addColorStop(0.45, "#e66122");
  grad.addColorStop(0.68, "#ff9f43");
  grad.addColorStop(0.86, "#ffd27a");
  grad.addColorStop(1.0, "#35263d");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  scene.background = texture;
}

/**
 * 1-point perspective urban avenue at sunset: buildings flank the left and right edges, leaving a wide open
 * corridor down the centre for the fiery sunset sky and low sun. Calling `scroll(offset)` tiles the entire street,
 * buildings, lamps, crosswalks and neon reflections continuously along -Z so forward walks never feel static.
 */
export function build({ box, ball, cyl, group }, root) {
  sunsetBackdrop(root);

  // Horizon sky sun disc stays stationary for real depth parallax.
  ball(root, [3.6, 3.6, 0.2], [0, 1.85, -14.8], "#ffe07d", 0.9, { emissive: "#ff8c28", noShadow: true });

  // Fixed base asphalt road and flanking sidewalks (extending past fog).
  box(root, [4.6, 0.12, 34], [0, -0.09, -8], "#1c1f2e", 0.01, 0.16);
  for (const s of [-1, 1]) {
    box(root, [3.8, 0.18, 34], [s * 4.2, -0.06, -8], "#393848", 0.02, 0.42);
    box(root, [0.16, 0.08, 34], [s * 2.24, -0.01, -8], "#726c80", 0.01, 0.52);
  }

  const tiled = [];
  const track = (node, baseZ) => {
    tiled.push({ node, baseZ });
    return node;
  };

  // Sidewalk tile seams (16 pairs across SPAN).
  for (let i = 0; i < 16; i++) {
    const z = START_Z + i * 1.2;
    const row = track(group(root, 0, 0, z), z);
    for (const s of [-1, 1])
      box(row, [3.6, 0.008, 0.03], [s * 4.15, 0.033, 0], "#262533", 0.002, 0.85, { noShadow: true });
  }

  // Center dashed yellow road lines & two repeating crosswalks (one sits right at z = 0.25 at t = 0).
  for (let i = 0; i < 8; i++) {
    const z = START_Z + i * 2.4;
    const dash = track(group(root, 0, 0, z), z);
    box(dash, [0.12, 0.008, 1.05], [0, -0.025, 0], "#ffb94a", 0.003, 0.5, {
      emissive: "#ff8c28",
      opacity: 0.72,
      noShadow: true,
    });
  }
  for (const baseZ of [-9.35, 0.25]) {
    const cw = track(group(root, 0, 0, baseZ), baseZ);
    for (let i = -2; i <= 2; i++)
      box(cw, [0.46, 0.009, 1.45], [i * 0.78, -0.024, 0], "#f2e9dc", 0.004, 0.5, { noShadow: true });
  }

  // Wet asphalt neon reflection pools that stream past alongside the buildings.
  const neonColors = ["#38d9c0", "#ff9b36", "#ff5c7c", "#ffd166"];
  for (let i = 0; i < 4; i++) {
    const z = START_Z + i * 4.8 + 1.2;
    const pool = track(group(root, 0, 0, z), z);
    const leftColor = neonColors[i % neonColors.length];
    const rightColor = neonColors[(i + 1) % neonColors.length];
    box(pool, [1.25, 0.006, 1.65], [-1.15, -0.026, 0], leftColor, 0.002, 0.12, {
      emissive: leftColor,
      opacity: 0.26,
      noShadow: true,
    });
    box(pool, [1.25, 0.006, 1.65], [1.15, -0.026, 0], rightColor, 0.002, 0.12, {
      emissive: rightColor,
      opacity: 0.26,
      noShadow: true,
    });
  }

  // Flanking neon urban buildings facing inward toward the open sunset avenue (5 pairs).
  const heights = [3.1, 3.6, 2.8, 3.9, 3.2];
  const walls = ["#2d2842", "#3d2938", "#282f44", "#35263d", "#2c3142"];
  for (let i = 0; i < 5; i++) {
    const z = START_Z + i * 3.84 + 1.0;
    const row = track(group(root, 0, 0, z), z);
    for (const s of [-1, 1]) {
      const h = heights[(i + (s === 1 ? 2 : 0)) % heights.length];
      const wall = walls[(i + (s === 1 ? 1 : 0)) % walls.length];
      const neon = neonColors[(i + (s === 1 ? 2 : 0)) % neonColors.length];
      const bld = group(row, s * 3.95, 0, 0);
      box(bld, [2.7, h, 3.05], [0, h / 2, 0], wall, 0.05, 0.62);
      // Inward-facing marquee awning & neon bar.
      box(bld, [0.62, 0.16, 2.6], [-s * 1.48, 1.85, 0], "#181926", 0.03, 0.35);
      box(bld, [0.08, 0.075, 2.52], [-s * 1.76, 1.86, 0], neon, 0.02, 0.28, {
        emissive: neon,
        noShadow: true,
      });
      // Vertical neon edge sign facing the camera too.
      box(bld, [0.08, 1.35, 0.08], [-s * 1.32, 2.75, 1.54], neon, 0.02, 0.28, {
        emissive: neon,
        noShadow: true,
      });
      // Warm lit shopfront glass & upper windows.
      box(bld, [0.06, 1.38, 2.1], [-s * 1.36, 0.78, 0], "#ffbf69", 0.02, 0.24, {
        emissive: "#ff8c38",
        opacity: 0.76,
        noShadow: true,
      });
      for (const wz of [-0.72, 0.72])
        box(bld, [0.06, 0.56, 0.68], [-s * 1.36, 2.65, wz], "#ffd58a", 0.02, 0.28, {
          emissive: "#e87e30",
          opacity: 0.64,
          noShadow: true,
        });
    }
  }

  // Streetlamps lining both curbs (4 pairs).
  for (let i = 0; i < 4; i++) {
    const z = START_Z + i * 4.8 + 2.6;
    const pair = track(group(root, 0, 0, z), z);
    for (const s of [-1, 1]) {
      const lamp = group(pair, s * 2.05, 0, 0);
      cyl(lamp, [0.04, 0.06, 2.95], [0, 1.48, 0], "#1a1d2a", 0.35);
      box(lamp, [0.36, 0.055, 0.055], [-s * 0.16, 2.92, 0], "#1a1d2a", 0.02, 0.35);
      ball(lamp, [0.22, 0.15, 0.22], [-s * 0.3, 2.83, 0], "#ffe09a", 0.4, {
        emissive: "#ffaa3c",
        noShadow: true,
      });
    }
  }

  // Urban trash bin near the right curb for tossed props (sits cleanly at z = -0.15 at t = 0).
  const bin = track(group(root, trash[0], 0, trash[2]), trash[2]);
  cyl(bin, [0.22, 0.18, 0.68], [0, 0.34, 0], "#2d3548", 0.38);
  cyl(bin, [0.24, 0.24, 0.08], [0, 0.7, 0], "#47516b", 0.3);
  cyl(bin, [0.18, 0.18, 0.05], [0, 0.74, 0], "#151822", 0.8, 16, { noShadow: true });

  return {
    scroll(offset) {
      for (const item of tiled) item.node.position.z = wrapZ(item.baseZ + offset);
    },
  };
}
