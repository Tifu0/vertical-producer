import * as THREE from "three";

const steps = new THREE.DataTexture(new Uint8Array([120, 190, 255]), 3, 1, THREE.RedFormat);
steps.minFilter = steps.magFilter = THREE.NearestFilter;
steps.needsUpdate = true;

/** Comic drawing: flat colour in three steps, ink outline and slimmer characters. */
export default {
  roundness: 1.5,
  outline: 0.022,
  build: { head: 0.86, legs: 1.3, width: 0.88 },
  material: (color) => new THREE.MeshToonMaterial({ color, gradientMap: steps }),
  exposure: 1.45,
  sky: { night: "#392a63", day: "#ffe29a", sunset: "#f28c4b" },
  ambient: ["#ffffff", "#9a7fb8", 1.4],
  key: ["#fff4e0", 2.6],
  rim: ["#ff8fd0", 0.5],
};
