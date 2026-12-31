import * as THREE from "three";
import { RoundedBoxGeometry } from "./RoundedBoxGeometry.js";

/** Pieces drawn in one style. Sets, props and characters are built only with these. */
export function createKit(style) {
  const materials = new Map();
  const material = (color, roughness, emissive = null, opacity = 1) => {
    const key = `${color}/${roughness}/${emissive ?? ""}/${opacity}`;
    if (!materials.has(key)) {
      const mat = style.material(color, roughness);
      if (emissive && "emissive" in mat) {
        mat.emissive = new THREE.Color(emissive);
        mat.emissiveIntensity = 1.15;
      }
      if (opacity < 1) {
        mat.transparent = true;
        mat.opacity = opacity;
      }
      materials.set(key, mat);
    }
    return materials.get(key);
  };
  const ink = new THREE.MeshBasicMaterial({ color: "#1b1726", side: THREE.BackSide });
  const line = style.outline;

  const box = (parent, [w, h, d], [x, y, z], color, radius = 0.03, roughness = 0.75, opts = {}) => {
    const geometry = (grow) => {
      const size = [w + grow, h + grow, d + grow];
      return new RoundedBoxGeometry(
        ...size,
        3,
        Math.min(radius * style.roundness, ...size.map((s) => s / 2.01)),
      );
    };
    const mat = material(color, roughness, opts.emissive ?? null, opts.opacity ?? 1);
    const mesh = new THREE.Mesh(geometry(0), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = !opts.noShadow && (opts.opacity ?? 1) >= 1;
    mesh.receiveShadow = !opts.noShadow;
    // Thin pieces would become a block of ink.
    if (line && !opts.emissive && (opts.opacity ?? 1) >= 1 && Math.min(w, h, d) > line * 2)
      mesh.add(new THREE.Mesh(geometry(line), ink));
    parent.add(mesh);
    return mesh;
  };
  const ball = (parent, [w, h, d], [x, y, z], color, roughness = 0.5, opts = {}) => {
    const mat = material(color, roughness, opts.emissive ?? null, opts.opacity ?? 1);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    if (line && !opts.emissive && (opts.opacity ?? 1) >= 1 && Math.min(w, h, d) > line * 2) {
      const hull = new THREE.Mesh(mesh.geometry, ink);
      hull.scale.set(1 + line / w, 1 + line / h, 1 + line / d);
      mesh.add(hull);
    }
    parent.add(mesh);
    return mesh;
  };
  const cyl = (parent, [rt, rb, h], [x, y, z], color, roughness = 0.55, segs = 20, opts = {}) => {
    const mat = material(color, roughness, opts.emissive ?? null, opts.opacity ?? 1);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = !opts.noShadow && (opts.opacity ?? 1) >= 1;
    mesh.receiveShadow = !opts.noShadow;
    if (line && !opts.emissive && (opts.opacity ?? 1) >= 1 && Math.min(rt * 2, rb * 2, h) > line * 2) {
      const hull = new THREE.Mesh(
        new THREE.CylinderGeometry(rt + line / 2, rb + line / 2, h + line / 2, segs),
        ink,
      );
      mesh.add(hull);
    }
    parent.add(mesh);
    return mesh;
  };
  const torus = (parent, [r, tube], [x, y, z], color, roughness = 0.4, opts = {}) => {
    const mat = material(color, roughness, opts.emissive ?? null, opts.opacity ?? 1);
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 12, 32), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  return { style, material, box, ball, cyl, torus, group };
}
