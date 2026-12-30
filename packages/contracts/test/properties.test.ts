import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  AiFact,
  assertTransition,
  BATCH,
  backoffMs,
  decideDisclosure,
  JOB,
  MAX_ATTEMPTS,
  VARIANT,
} from "../src/index.js";

const machines = { batch: BATCH, variante: VARIANT, trabajo: JOB } as const;
const FINAL = { batch: ["approved", "discarded"], variante: ["winner"], trabajo: ["published", "cancelled"] };

describe.each(Object.entries(machines))("%s", (name, machine) => {
  const states = Object.keys(machine);

  test("ninguna secuencia de eventos sale de un estado final", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...states), { maxLength: 30 }), (events) => {
        let state = states[0] as string;
        let finished: string | undefined;
        for (const next of events) {
          try {
            assertTransition(machine, state, next);
            state = next;
          } catch {
            // Un evento no permitido no cambia el estado.
          }
          if (FINAL[name as keyof typeof FINAL].includes(state)) finished ??= state;
          if (finished) expect(state).toBe(finished);
        }
      }),
    );
  });

  test("todo estado es alcanzable desde el inicial", () => {
    const seen = new Set([states[0]]);
    for (const s of seen)
      for (const t of machine[s as keyof typeof machine] as readonly string[]) seen.add(t);
    expect([...seen].sort()).toEqual([...states].sort());
  });
});

test("ampliar los hechos de IA nunca quita una etiqueta", () => {
  const facts = fc.subarray([...AiFact.options]);
  fc.assert(
    fc.property(facts, facts, (a, b) => {
      const before = decideDisclosure(a);
      const after = decideDisclosure([...a, ...b]);
      for (const key of Object.keys(before) as (keyof typeof before)[])
        if (before[key]) expect(after[key]).toBe(true);
    }),
  );
});

test("la espera entre intentos queda entre 48 s y 72 min", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: MAX_ATTEMPTS }),
      fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
      (attempt, rnd) => {
        const ms = backoffMs(attempt, rnd);
        expect(ms).toBeGreaterThanOrEqual(48_000);
        expect(ms).toBeLessThanOrEqual(72 * 60_000);
      },
    ),
  );
});
