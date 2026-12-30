import { z } from "zod";
import { Id, SCHEMA_VERSION } from "./common.js";

/** Playwright selector, such as `role=button[name="Add"]` or `text=Today`. */
const Target = z.string().min(1).max(200);

/** Journey through an app. `vs capture` photographs it before each step and at the end. */
export const CaptureFlow = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  flow_id: Id,
  url: z.url({ protocol: /^https?$/ }),
  steps: z
    .array(
      z.discriminatedUnion("action", [
        z.strictObject({ action: z.literal("tap"), target: Target }),
        z.strictObject({ action: z.literal("type"), target: Target, text: z.string().max(200) }),
        /** Scrolls until the element is visible, without a gesture. */
        z.strictObject({ action: z.literal("show"), target: Target }),
      ]),
    )
    .min(1)
    .max(8),
});
export type CaptureFlow = z.infer<typeof CaptureFlow>;
