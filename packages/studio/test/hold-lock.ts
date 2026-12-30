/** Helper process for lock.test.ts: holds the lock until it is killed. */
import { withHeavyLock } from "../src/lock.js";

await withHeavyLock(process.argv[2] ?? "", async () => {
  console.log("held");
  await new Promise((done) => setTimeout(done, 60_000));
});
