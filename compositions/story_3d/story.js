import * as THREE from "three";
import { clamp, ramp } from "./actions.js";
import { character, pose } from "./cast.js";
import { createKit } from "./kit.js";
import { PROPS } from "./props.js";
import * as set from "./set.js";
import style from "./style.js";

const [WIDTH, HEIGHT, FOV] = [1080, 1920, 30];
/**
 * Pixels per metre at the characters, and the pixel where the highest head stops. The captions end at 499: above
 * the heads, or over the hair in a close-up. A face always fits between them and the app buttons.
 */
const FRAMING = {
  wide: { zoom: 470, line: 600 },
  medium: { zoom: 590, line: 600 },
  close_up: { zoom: 760, line: 525 },
};
const MARGIN = 60;
/** A zoom gets this much closer, but never more than a close-up: a face would no longer fit under the captions. */
const CLOSER = 1.25;
/** Seconds that a zoom takes to get close. */
const REACH = { punch: 0.13, hit: 0.07 };
const SHAKE = { seconds: 0.4, px: 26 };
const FALL = { from: 0.35, seconds: 0.4 };
const TOSS = { from: 0.25, seconds: 0.95 };
const WALK_SPEED = 0.72;
const STRIDE_M = 0.64;
const WALK_RAMP_SEC = 0.45;

/** Analytical trapezoid integral & instantaneous pace [0..1] matching `storyContinuity` in TypeScript. */
function walkState(t, duration, { fromWalk, toWalk }) {
  const ct = Math.min(duration, Math.max(0, t));
  const rIn = fromWalk ? 0 : Math.min(WALK_RAMP_SEC, duration / 2);
  const rOut = toWalk ? 0 : Math.min(WALK_RAMP_SEC, duration / 2);
  const areaIn = ct <= rIn ? (rIn > 0 ? (0.5 * ct * ct) / rIn : 0) : 0.5 * rIn;
  const mid = Math.max(0, Math.min(ct, duration - rOut) - rIn);
  const uOut = Math.max(0, ct - (duration - rOut));
  const areaOut = rOut > 0 ? uOut - (0.5 * uOut * uOut) / rOut : 0;
  const pace = ct < rIn ? ct / rIn : ct > duration - rOut ? (duration - ct) / rOut : 1;
  return { travel: WALK_SPEED * (areaIn + mid + areaOut), pace };
}

const place = (count, i) => ({
  x: (i - (count - 1) / 2) * (count > 2 ? 0.8 : 1),
  z: count > 2 && i % 2 === 1 ? -0.35 : 0,
});

function light(scene) {
  scene.add(new THREE.HemisphereLight(...style.ambient));
  const key = new THREE.DirectionalLight(...style.key);
  key.position.set(1.8, 4.2, 3.6);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3.4, bottom: -1.8, near: 0.5, far: 12 });
  key.shadow.radius = 4;
  key.shadow.normalBias = 0.02;
  const rim = new THREE.DirectionalLight(...style.rim);
  rim.position.set(-3, 2.5, -2);
  scene.add(key, rim);
}

/** Flat camera: moving it along its axis keeps the heads on their line at any zoom. */
function film(camera, { x, top, zoom, line, shake = [0, 0] }) {
  camera.position.set(
    x + shake[0] / zoom,
    top - (HEIGHT / 2 - line + shake[1]) / zoom,
    HEIGHT / zoom / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))),
  );
  camera.rotation.set(0, 0, 0);
}

const camDist = (zoom) => HEIGHT / zoom / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));

/** Draws the scene from its data. The picture depends only on the second asked for. */
export function play(canvas, { duration, story }) {
  const { shot, cast, words, zooms } = story;
  const walk = story.walk ?? { startOffset: 0, walkPhase: 0, fromWalk: false, toWalk: false };
  const move = shot.camera.move ?? "static";
  const isSplit = move === "split" && shot.actors.length >= 2;
  const splitEl = document.querySelector("#split-fx");
  if (splitEl) splitEl.style.display = isSplit ? "block" : "none";

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = style.exposure;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(style.sky[set.sky] ?? style.sky.day);
  if (style.fog) scene.fog = new THREE.Fog(...style.fog);
  light(scene);
  const kit = createKit(style);
  const stage = set.build(kit, scene);

  const actors = shot.actors.map((actor, i) => {
    const count = shot.actors.length;
    const { x, z } = place(count, i);
    const speaks = actor.id === shot.speaker;
    const side = count === 1 ? 0 : Math.sign((count - 1) / 2 - i) || 1;
    const data = {
      ...actor,
      x,
      z,
      side,
      fourthWall: isSplit,
      phase: i * 0.37,
      duration,
      words: speaks ? words : [],
      kicks: speaks ? zooms : [],
    };
    const model = character(kit, scene, cast[actor.id]);
    // Measured standing, so that the camera does not follow every movement.
    model.place.position.set(x, 0, z);
    const box = new THREE.Box3().setFromObject(model.place, true);
    return { data, model, top: box.max.y, left: box.min.x, right: box.max.x };
  });

  const framed = actors.filter(({ data }) => shot.camera.on === null || data.id === shot.camera.on);
  const [left, right] = [Math.min(...framed.map((a) => a.left)), Math.max(...framed.map((a) => a.right))];
  const target = { x: (left + right) / 2, top: Math.max(...framed.map((a) => a.top)) };
  const framing = FRAMING[shot.camera.framing];
  const fits = Math.min(framing.zoom, (WIDTH - MARGIN * 2) / (right - left));
  const near = Math.min(fits * CLOSER, FRAMING.close_up.zoom);
  // A close-up with a zoom starts further away, so that there is somewhere to go.
  const base = { ...target, line: framing.line, zoom: zooms.length > 0 ? near / CLOSER : fits };
  const hero = actors.find(({ data }) => data.id === shot.speaker) ?? framed[0];
  const share = clamp((near - FRAMING.medium.zoom) / (FRAMING.close_up.zoom - FRAMING.medium.zoom));
  const close = {
    x: framed.length === 1 ? target.x : hero.data.x,
    top: hero.top,
    line: FRAMING.medium.line + (FRAMING.close_up.line - FRAMING.medium.line) * share,
    zoom: near,
  };
  /** Each zoom starts from the first framing: the jump back is one more change. */
  const view = (t) => {
    const last = zooms.findLast(({ at }) => t >= at);
    const past = last ? t - last.at : 0;
    const k = last ? clamp(past / REACH[last.style]) : 0;
    const mix = (field) => base[field] + (close[field] - base[field]) * k;
    const force = last?.style === "hit" && past < SHAKE.seconds ? SHAKE.px * Math.exp(-past * 7.5) : 0;
    const zoomScale =
      move === "track_back" ? 1.04 - 0.04 * ramp(t, 0, duration) : 1 + 0.06 * ramp(t, 0, duration);
    return {
      x: mix("x"),
      top: mix("top"),
      line: mix("line"),
      zoom: mix("zoom") * zoomScale,
      shake: [force * Math.sin(past * 72 + 1), force * Math.sin(past * 57 + 1)],
    };
  };
  const walking = move === "track_back" || actors.some((a) => a.data.action === "walk_forward");
  let currentScroll = walk.startOffset;
  const walkPaceAt = (t) => (walking ? walkState(t, duration, walk).pace : 0);
  const camera = new THREE.PerspectiveCamera(FOV, WIDTH / HEIGHT, 0.1, 40);
  const splitCam = new THREE.PerspectiveCamera(FOV, WIDTH / 2 / HEIGHT, 0.1, 40);

  const owner = actors.find(({ data }) => data.id === shot.prop?.by);
  const prop = owner ? kit.group(scene) : null;
  const propAnim = prop ? PROPS[shot.prop.name](kit, prop) : null;
  const carry = (t, v) => {
    const { model, data, top } = owner;
    propAnim?.(t);
    if (shot.prop.motion === "held") {
      const hand = model.arms[data.side === -1 ? 0 : 1].hand;
      hand.updateWorldMatrix(true, false);
      prop.position.setFromMatrixPosition(hand.matrixWorld).add(new THREE.Vector3(0, 0.1, 0.12));
      prop.rotation.set(0.9, 0, 0);
      prop.scale.setScalar(1);
      return;
    }
    if (shot.prop.motion === "float") {
      const z = 0.58;
      const edge = data.side === 1 ? -0.36 : 0.36;
      const propDist = Math.max(1.2, camDist(v.zoom) - z);
      const halfW = propDist * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (WIDTH / HEIGHT);
      const safeEdge = Math.max(0.18, halfW - 0.25);
      const targetX = Math.min(v.x + safeEdge, Math.max(v.x - safeEdge, data.x + edge));
      const baseScale = shot.camera.framing === "close_up" ? 0.78 : 0.94;
      prop.visible = true;
      prop.scale.setScalar(baseScale * Math.max(0.01, ramp(t, 0.05, 0.3)));
      prop.position.set(targetX, top * 0.58 + 0.05 * Math.sin(t * 3.8), z);
      prop.rotation.set(0.12 * Math.sin(t * 2.1), t * 1.35, 0);
      return;
    }
    if (shot.prop.motion === "toss") {
      const targetPos = set.trash ?? [1.18, 0.25, -0.2];
      const u = clamp((t - TOSS.from) / TOSS.seconds);
      // Slight slow-motion hang right near the apex of the toss.
      const eased = u < 0.5 ? u * (1.2 - 0.4 * u) : 0.5 + (u - 0.5) * (0.6 + 0.8 * (u - 0.5));
      const p = clamp(eased);
      const hand = model.arms[data.side === -1 ? 1 : 0].hand;
      hand.updateWorldMatrix(true, false);
      const startPos = new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld);
      prop.visible = true;
      prop.scale.setScalar(1);
      prop.position.set(
        startPos.x + (targetPos[0] - startPos.x) * p,
        startPos.y + (targetPos[1] - startPos.y) * p + 0.72 * Math.sin(p * Math.PI),
        startPos.z + (targetPos[2] - startPos.z) * p,
      );
      prop.rotation.set(p * 8.5, p * 4.2, p * 5.0);
      return;
    }
    const [x, y, z] = set.surface;
    if (shot.prop.motion === "rests") return void prop.position.set(x, y, z);
    // Comes out of the hair, falls and bounces once.
    const fall = clamp((t - FALL.from) / FALL.seconds);
    const bounce = clamp((t - FALL.from - FALL.seconds) / 0.28);
    prop.visible = t >= FALL.from;
    // It grows inside the hair before it falls, so that it does not appear in the air.
    prop.scale.setScalar(Math.max(0.01, ramp(t, FALL.from, FALL.from + 0.12)));
    const drift = ramp(fall, 0, 1);
    prop.position.set(
      data.x + (x + data.x * 0.6 - data.x) * drift,
      top - 0.1 + (y - top + 0.1) * fall * fall + 0.07 * Math.sin(bounce * Math.PI),
      0.5 + (z - 0.5) * drift,
    );
    prop.rotation.set(1.2 * (1 - drift), 0.5, 2.6 * (1 - drift));
  };

  const arrange = (t) => {
    const state = walking ? walkState(t, duration, walk) : { travel: 0, pace: 0 };
    currentScroll = walk.startOffset - state.travel;
    stage?.scroll?.(currentScroll);
    const v = view(t);
    const walkCycles = walk.walkPhase + state.travel / STRIDE_M;
    for (const { model, data } of actors) pose(model, { ...data, walkPace: state.pace, walkCycles }, t);
    if (prop) carry(t, v);
    if (move === "orbit_180") {
      const dist = camDist(v.zoom);
      const angle = -0.58 + 1.16 * ramp(t, 0, duration);
      const lookY = v.top - (HEIGHT / 2 - v.line + v.shake[1]) / v.zoom;
      camera.position.set(v.x + Math.sin(angle) * dist + v.shake[0] / v.zoom, lookY, Math.cos(angle) * dist);
      camera.lookAt(v.x, lookY, 0);
    } else if (move === "whip_pan") {
      const whip = 1 - ramp(t, 0, 0.2);
      const dir = (shot.speaker === actors[0]?.data.id ? -1 : 1) * whip;
      film(camera, { ...v, x: v.x + dir * 0.95 });
      camera.rotation.z = dir * 0.07;
    } else {
      film(camera, v);
    }
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
  };

  const draw = (t) => {
    arrange(t);
    if (!isSplit) {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, WIDTH, HEIGHT);
      renderer.render(scene, camera);
      return;
    }
    renderer.setScissorTest(true);
    const half = WIDTH / 2;
    actors.slice(0, 2).forEach((actor, idx) => {
      const punch = zooms.findLast(({ at }) => t >= at);
      const k = punch ? clamp((t - punch.at) / REACH[punch.style]) : 0;
      const z = 540 * (1 + 0.08 * ramp(t, 0, duration) + 0.12 * k);
      const y = actor.top - (HEIGHT / 2 - 590) / z;
      splitCam.position.set(actor.data.x, y, camDist(z));
      splitCam.lookAt(actor.data.x, y, 0);
      splitCam.updateMatrixWorld();
      renderer.setViewport(idx * half, 0, half, HEIGHT);
      renderer.setScissor(idx * half, 0, half, HEIGHT);
      renderer.render(scene, splitCam);
    });
    renderer.setScissorTest(false);
  };

  /**
   * For the tests, without drawing: where a face is on screen, from the eyebrows to the mouth, how open it is, how
   * much of the head is inside the frame, and whether a hand goes into somebody else.
   */
  const measure = (id, t) => {
    arrange(t);
    const { model } = actors.find(({ data }) => data.id === id);
    const box = new THREE.Box3().setFromObject(model.face, true);
    const xs = [box.min.x, box.max.x].map(
      (x) => ((new THREE.Vector3(x, box.max.y, 0.3).project(camera).x + 1) * WIDTH) / 2,
    );
    const ys = [box.min, box.max].map(
      (v) => (1 - new THREE.Vector3(camera.position.x, v.y, 0.3).project(camera).y) * (HEIGHT / 2),
    );
    const head = new THREE.Box3().setFromObject(model.head, true);
    const [from, to] = [head.min.x, head.max.x].map(
      (x) => ((new THREE.Vector3(x, target.top, 0).project(camera).x + 1) * WIDTH) / 2,
    );
    // Each part on its own: the box of a whole body would include its arms. Rounded corners do not count as touching.
    const parts = (root) => {
      const boxes = [];
      root.traverse((part) => {
        if (part.isMesh) boxes.push(new THREE.Box3().setFromObject(part, true).expandByScalar(-0.02));
      });
      return boxes;
    };
    const hands = model.arms.flatMap(({ hand }) => parts(hand));
    const others = actors
      .filter((actor) => actor.model !== model)
      .flatMap((actor) => parts(actor.model.place));
    return {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
      mouth: model.lips.scale.y,
      inside: (Math.min(to, WIDTH) - Math.max(from, 0)) / (to - from),
      clash: hands.some((hand) => others.some((other) => hand.intersectsBox(other))),
    };
  };
  const propBounds = (t) => {
    if (!prop) return null;
    arrange(t);
    const box = new THREE.Box3().setFromObject(prop, true);
    const xs = [box.min.x, box.max.x].flatMap((x) =>
      [box.min.y, box.max.y].flatMap((y) =>
        [box.min.z, box.max.z].map((z) => ((new THREE.Vector3(x, y, z).project(camera).x + 1) * WIDTH) / 2),
      ),
    );
    return { left: Math.min(...xs), right: Math.max(...xs) };
  };
  window.__story = { draw, measure, propBounds, scrollOffset: () => currentScroll, walkPace: walkPaceAt };
  window.addEventListener("hf-seek", ({ detail }) => draw(detail.time));
  draw(0);
}
