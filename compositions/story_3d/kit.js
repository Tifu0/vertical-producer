import * as THREE from "three";
import { RoundedBoxGeometry } from "./RoundedBoxGeometry.js";

/** Pieces drawn in one style. Sets, props and characters are built only with these. */
export function createKit(style) {
  const materials = new Map();
  const material = (color, roughness) => {
    const key = `${color}/${roughness}`;
    if (!materials.has(key)) materials.set(key, style.material(color, roughness));
    return materials.get(key);
  };
  const ink = new THREE.MeshBasicMaterial({ color: "#1b1726", side: THREE.BackSide });
  const line = style.outline;

  const box = (parent, [w, h, d], [x, y, z], color, radius = 0.03, roughness = 0.75) => {
    const geometry = (grow) => {
      const size = [w + grow, h + grow, d + grow];
      return new RoundedBoxGeometry(
        ...size,
        3,
        Math.min(radius * style.roundness, ...size.map((s) => s / 2.01)),
      );
    };
    const mesh = new THREE.Mesh(geometry(0), material(color, roughness));
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    // Thin pieces would become a block of ink.
    if (line && Math.min(w, h, d) > line * 2) mesh.add(new THREE.Mesh(geometry(line), ink));
    parent.add(mesh);
    return mesh;
  };
  const ball = (parent, [w, h, d], [x, y, z], color, roughness = 0.5) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), material(color, roughness));
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    if (line && Math.min(w, h, d) > line * 2) {
      const hull = new THREE.Mesh(mesh.geometry, ink);
      hull.scale.set(1 + line / w, 1 + line / h, 1 + line / d);
      mesh.add(hull);
    }
    parent.add(mesh);
    return mesh;
  };
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  return { style, material, box, ball, group };
}
