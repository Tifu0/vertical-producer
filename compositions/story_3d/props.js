import * as THREE from "three";

/** Small objects, built around their own centre and lying flat. */
export const PROPS = {
  pizza({ box, ball, group, material }, parent) {
    const slice = group(parent);
    const shape = new THREE.Shape([
      new THREE.Vector2(0, -0.17),
      new THREE.Vector2(0.115, 0.11),
      new THREE.Vector2(-0.115, 0.11),
    ]);
    const cheese = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelSize: 0.008, bevelThickness: 0.008 }),
      material("#ffc53d", 0.5),
    );
    cheese.castShadow = true;
    slice.add(cheese);
    box(slice, [0.27, 0.06, 0.055], [0, 0.125, 0.012], "#c98142");
    for (const [x, y] of [
      [-0.045, 0.05],
      [0.045, 0.02],
      [-0.005, -0.06],
    ])
      ball(slice, [0.06, 0.06, 0.02], [x, y, 0.032], "#d23a2e");
    slice.rotation.x = -Math.PI / 2;
  },
  phone({ box }, parent) {
    box(parent, [0.13, 0.03, 0.25], [0, 0, 0], "#22243a", 0.02, 0.3);
    box(parent, [0.11, 0.006, 0.21], [0, 0.017, 0], "#7fe0ff", 0.003, 0.2);
  },
  gift({ box }, parent) {
    box(parent, [0.26, 0.22, 0.26], [0, 0.11, 0], "#e8487a", 0.02);
    box(parent, [0.28, 0.06, 0.28], [0, 0.23, 0], "#e8487a", 0.02);
    box(parent, [0.05, 0.27, 0.285], [0, 0.13, 0], "#ffd23f", 0.01);
    box(parent, [0.285, 0.27, 0.05], [0, 0.13, 0], "#ffd23f", 0.01);
  },
};
