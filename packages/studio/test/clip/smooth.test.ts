import * as fc from "fast-check";
import { expect, test } from "vitest";
import { cameraPath, positionAt } from "../../src/clip/smooth.js";

const region = { x: 0, y: 0, w: 1920, h: 1080 };
const face = (x: number, w = 200) => ({ x, y: 300, w, h: w, score: 0.9 });
const every = (n: number, x: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ at: i / 2, faces: [face(x(i))] }));
const range = { start: 0, end: 10 };

test("the face never leaves the frame, however it moves", () => {
  fc.assert(
    fc.property(fc.array(fc.integer({ min: 0, max: 1720 }), { minLength: 20, maxLength: 20 }), (xs) => {
      const samples = every(20, (i) => xs[i] ?? 0);
      const view = cameraPath(samples, [], range, region);
      for (const [i, x] of xs.entries()) {
        const at = positionAt(view.path, i / 2).x;
        expect(at).toBeLessThanOrEqual(x + 1);
        expect(at + view.w).toBeGreaterThanOrEqual(x + 200 - 1);
        expect(at).toBeGreaterThanOrEqual(0);
        expect(at + view.w).toBeLessThanOrEqual(1920);
      }
    }),
  );
});

test("if the person barely moves, the camera stays still", () => {
  const view = cameraPath(
    every(20, (i) => 800 + (i % 2) * 60),
    [],
    range,
    region,
  );
  expect(new Set(view.path.map((k) => k.x)).size).toBe(1);
});

test("tracking restarts at each shot change, without panning between shots", () => {
  const view = cameraPath(
    every(20, (i) => (i < 10 ? 100 : 1500)),
    [4.8],
    range,
    region,
  );
  expect(positionAt(view.path, 4.79).x).toBe(positionAt(view.path, 0).x);
  expect(positionAt(view.path, 4.81).x).toBe(positionAt(view.path, 9.9).x);
});

test("with two people it stays with the same one", () => {
  const samples = every(20, () => 300).map((s, i) => ({
    ...s,
    faces: [...s.faces, face(1500, i % 2 ? 210 : 190)],
  }));
  const view = cameraPath(samples, [], range, region);
  expect(new Set(view.path.map((k) => k.x)).size).toBe(1);
});

test("without a face it centres, and faces outside the chosen area do not count", () => {
  const center = Math.round((1920 - 1080 * (9 / 16)) / 2);
  expect(Math.abs(positionAt(cameraPath([], [], range, region).path, 3).x - center)).toBeLessThanOrEqual(1);
  const left = { ...region, w: 960 };
  const view = cameraPath(
    every(20, () => 1500),
    [],
    range,
    left,
  );
  expect(positionAt(view.path, 3).x + view.w).toBeLessThanOrEqual(960);
});

test("a vertical area is followed up and down", () => {
  const tall = { x: 0, y: 0, w: 1080, h: 2400 };
  const samples = [{ at: 0, faces: [{ x: 400, y: 2000, w: 200, h: 200, score: 0.9 }] }];
  const view = cameraPath(samples, [], range, tall);
  expect([view.w, view.h]).toEqual([1080, 1920]);
  expect(positionAt(view.path, 0)).toMatchObject({ x: 0, y: 480 });
});
