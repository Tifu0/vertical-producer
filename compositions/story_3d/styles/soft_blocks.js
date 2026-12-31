import * as THREE from "three";

/** Matt toy with warm light: the look of the sample that Germán approved. */
export default {
  roundness: 1,
  outline: 0,
  build: { head: 1, legs: 1, width: 1 },
  material: (color, roughness) => new THREE.MeshStandardMaterial({ color, roughness }),
  exposure: 1.25,
  sky: { night: "#2a2550", day: "#8fd3f4", sunset: "#ee8749" },
  ambient: ["#cfd4ff", "#6b4a5e", 1.5],
  key: ["#ffdcae", 3.2],
  rim: ["#6f8cff", 1.6],
};
