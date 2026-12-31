import * as THREE from "three";

/** High-saturation modern 3D look with warm cinematic key light and cool rim separation. */
export default {
  roundness: 1.35,
  outline: 0,
  build: { head: 0.94, legs: 1.08, width: 0.96 },
  material: (color, roughness = 0.55) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: Math.max(0.18, roughness * 0.82),
      metalness: roughness < 0.3 ? 0.35 : 0.06,
    }),
  exposure: 1.22,
  sky: { night: "#1c1f3d", day: "#6ec6ff", sunset: "#d95b26" },
  ambient: ["#ffd7b0", "#3b2c5c", 1.35],
  key: ["#ffca8a", 3.4],
  rim: ["#4aa8ff", 2.2],
  fog: ["#c85a32", 8, 26],
};
