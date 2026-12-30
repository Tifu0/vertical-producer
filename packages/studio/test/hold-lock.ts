/** Proceso auxiliar de lock.test.ts: retiene el bloqueo hasta que lo matan. */
import { withHeavyLock } from "../src/lock.js";

await withHeavyLock(process.argv[2] ?? "", async () => {
  console.log("retenido");
  await new Promise((done) => setTimeout(done, 60_000));
});
