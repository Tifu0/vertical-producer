import * as THREE from "three";

/** Small and holographic 3D objects. Each may return an `animate(t)` callback for stateless time motion. */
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
  cup({ cyl }, parent) {
    cyl(parent, [0.085, 0.06, 0.26], [0, 0.13, 0], "#d93b3b", 0.35);
    cyl(parent, [0.082, 0.075, 0.06], [0, 0.15, 0], "#ffd166", 0.45);
    cyl(parent, [0.095, 0.092, 0.03], [0, 0.27, 0], "#f5f2eb", 0.3);
    const straw = cyl(parent, [0.01, 0.01, 0.14], [0.02, 0.33, 0], "#fff3dc", 0.3, 10);
    straw.rotation.z = -0.22;
  },
  ticket({ box }, parent) {
    box(parent, [0.26, 0.018, 0.14], [0, 0, 0], "#ffdf91", 0.006, 0.6);
    box(parent, [0.18, 0.022, 0.03], [0, 0.003, 0], "#d94545", 0.004, 0.5);
    box(parent, [0.04, 0.022, 0.11], [-0.08, 0.003, 0], "#26283b", 0.004, 0.5);
  },
  book({ box }, parent) {
    box(parent, [0.24, 0.32, 0.09], [0, 0.16, 0], "#5b3222", 0.015, 0.65);
    box(parent, [0.21, 0.29, 0.07], [0.02, 0.16, 0], "#f4e8c8", 0.008, 0.85);
    box(parent, [0.05, 0.32, 0.096], [-0.1, 0.16, 0], "#d4a23f", 0.01, 0.35);
    box(parent, [0.14, 0.04, 0.095], [0.01, 0.22, 0], "#ffd166", 0.005, 0.3, { emissive: "#d49b27" });
  },
  crown({ cyl, box, group }, parent) {
    const ring = group(parent, 0, 0.12, 0);
    cyl(ring, [0.17, 0.14, 0.11], [0, 0, 0], "#f5b82e", 0.22, 18, { emissive: "#b87a0e" });
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      const tip = box(
        ring,
        [0.06, 0.11, 0.04],
        [Math.sin(a) * 0.15, 0.09, Math.cos(a) * 0.15],
        "#ffd23f",
        0.01,
        0.2,
        {
          emissive: "#c98b18",
        },
      );
      tip.rotation.y = a;
    }
    // Dark jagged crack across the front.
    const crack = box(ring, [0.025, 0.19, 0.03], [0.04, 0.02, 0.155], "#1e1624", 0.004, 0.9);
    crack.rotation.z = 0.28;
  },
  ice({ box }, parent) {
    box(parent, [0.3, 0.26, 0.24], [0, 0.14, 0], "#80e5ff", 0.03, 0.12, {
      emissive: "#2bbfff",
      opacity: 0.72,
      noShadow: true,
    });
    box(parent, [0.19, 0.16, 0.15], [0, 0.14, 0], "#e0fbff", 0.02, 0.2, {
      emissive: "#69d9ff",
      opacity: 0.55,
      noShadow: true,
    });
  },
  clock({ cyl, box, group }, parent) {
    const face = group(parent, 0, 0.18, 0);
    const body = cyl(face, [0.18, 0.18, 0.06], [0, 0, 0], "#f0b93e", 0.24, 24, { emissive: "#94620a" });
    body.rotation.x = Math.PI / 2;
    const dial = cyl(face, [0.145, 0.145, 0.07], [0, 0, 0], "#fff8ea", 0.5, 24, { noShadow: true });
    dial.rotation.x = Math.PI / 2;
    const minute = box(face, [0.02, 0.11, 0.02], [0, 0.04, 0.04], "#1d1f2e", 0.004, 0.4, { noShadow: true });
    const hour = box(face, [0.024, 0.07, 0.02], [0, 0.02, 0.045], "#d93b3b", 0.004, 0.4, { noShadow: true });
    return (t) => {
      minute.rotation.z = -t * 14;
      hour.rotation.z = -t * 3.5;
    };
  },
  screen({ box, torus }, parent) {
    box(parent, [0.44, 0.27, 0.04], [0, 0.18, 0], "#1c2033", 0.02, 0.3, { noShadow: true });
    box(parent, [0.39, 0.22, 0.02], [0, 0.18, 0.022], "#48d1ff", 0.01, 0.2, {
      emissive: "#ff9b36",
      opacity: 0.9,
      noShadow: true,
    });
    const r1 = torus(parent, [0.22, 0.016], [0, 0.18, 0.06], "#ffd166", 0.2, {
      emissive: "#ff9b36",
      opacity: 0.7,
    });
    const r2 = torus(parent, [0.29, 0.012], [0, 0.18, 0.08], "#52e5ff", 0.2, {
      emissive: "#2bbfff",
      opacity: 0.55,
    });
    return (t) => {
      r1.scale.setScalar(0.85 + 0.32 * ((t * 1.8) % 1));
      r2.scale.setScalar(0.75 + 0.38 * ((t * 1.8 + 0.5) % 1));
    };
  },
  worm({ torus, cyl, group }, parent) {
    const body = group(parent, 0, 0.18, 0);
    for (let i = 0; i < 6; i++) {
      const a = i * 0.42;
      const seg = torus(
        body,
        [0.095 - i * 0.008, 0.042 - i * 0.003],
        [Math.sin(a) * 0.12, -0.06 + i * 0.045, Math.cos(a) * 0.08 - 0.08],
        i % 2 === 0 ? "#d99d55" : "#b87a38",
        0.45,
        {
          emissive: "#ff7a29",
          opacity: 0.92,
        },
      );
      seg.rotation.x = 0.35 + i * 0.1;
    }
    const mouth = cyl(body, [0.095, 0.06, 0.07], [0.08, 0.16, 0.04], "#ff8c38", 0.3, 14, {
      emissive: "#ff4800",
      opacity: 0.92,
      noShadow: true,
    });
    mouth.rotation.x = Math.PI / 2.2;
    return (t) => {
      body.scale.setScalar(0.95 + 0.08 * Math.sin(t * 7));
    };
  },
  recycle({ torus, box, group }, parent) {
    const ring = group(parent, 0, 0.18, 0);
    torus(ring, [0.18, 0.026], [0, 0, 0], "#2ee86d", 0.25, { emissive: "#19e865" });
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const tip = box(
        ring,
        [0.07, 0.07, 0.03],
        [Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0],
        "#7dff9b",
        0.01,
        0.25,
        {
          emissive: "#2ee86d",
          noShadow: true,
        },
      );
      tip.rotation.z = a + Math.PI / 4;
    }
    // Small dimmed golden musical notes inside the loop.
    box(ring, [0.022, 0.13, 0.02], [-0.03, 0.01, 0.01], "#d4a938", 0.005, 0.4, { noShadow: true });
    box(ring, [0.022, 0.11, 0.02], [0.045, 0.0, 0.01], "#d4a938", 0.005, 0.4, { noShadow: true });
    box(ring, [0.095, 0.024, 0.02], [0.008, 0.065, 0.01], "#d4a938", 0.005, 0.4, { noShadow: true });
    return (t) => {
      ring.rotation.z = -t * 2.2;
    };
  },
  music_note({ box, ball, group }, parent) {
    const note = group(parent, 0, 0.18, 0);
    ball(note, [0.09, 0.065, 0.04], [-0.055, -0.07, 0], "#ffd23f", 0.25, { emissive: "#d49b19" });
    ball(note, [0.09, 0.065, 0.04], [0.075, -0.05, 0], "#ffd23f", 0.25, { emissive: "#d49b19" });
    box(note, [0.025, 0.2, 0.025], [-0.025, 0.03, 0], "#ffd23f", 0.005, 0.25, {
      emissive: "#d49b19",
      noShadow: true,
    });
    box(note, [0.025, 0.2, 0.025], [0.105, 0.05, 0], "#ffd23f", 0.005, 0.25, {
      emissive: "#d49b19",
      noShadow: true,
    });
    const bar = box(note, [0.16, 0.035, 0.025], [0.04, 0.14, 0], "#ffd23f", 0.005, 0.25, {
      emissive: "#d49b19",
      noShadow: true,
    });
    bar.rotation.z = 0.15;
  },
};
