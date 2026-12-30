import { z } from "zod";
import { Id, SCHEMA_VERSION } from "./common.js";

/** Playwright selector, such as `role=button[name="Add"]` or `text=Today`. */
const Target = z.string().min(1).max(200);

/** Journey through an app. `vs capture` photographs it before each step and at the end. */
export const CaptureFlow = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  flow_id: Id,
  url: z.url({ protocol: /^https?$/ }),
  /** For apps with their own light and dark switch: the value they keep in localStorage. */
  theme_storage: z
    .strictObject({ key: z.string().min(1).max(100), light: z.string().max(100), dark: z.string().max(100) })
    .optional(),
  steps: z
    .array(
      z.discriminatedUnion("action", [
        z.strictObject({ action: z.literal("tap"), target: Target }),
        z.strictObject({ action: z.literal("type"), target: Target, text: z.string().max(200) }),
        /** Scrolls until the element is visible, without a gesture. */
        z.strictObject({ action: z.literal("show"), target: Target }),
        /** Waits until the element appears, without a photo: for apps that load their data after opening. */
        z.strictObject({ action: z.literal("wait"), target: Target }),
      ]),
    )
    .min(1)
    .max(16),
});
export type CaptureFlow = z.infer<typeof CaptureFlow>;
