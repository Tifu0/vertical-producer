import { z } from "zod";
import { modelsDir, runPython } from "../python.js";

/** Boxes in pixels of the video, twice per second. */
export const FaceSamples = z.array(
  z.strictObject({
    at: z.number(),
    faces: z.array(
      z.strictObject({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), score: z.number() }),
    ),
  }),
);
export type FaceSamples = z.infer<typeof FaceSamples>;

export async function detectFaces(
  root: string,
  file: string,
  { width, height }: { width: number; height: number },
): Promise<FaceSamples> {
  const size = ["--width", String(width), "--height", String(height)];
  try {
    return FaceSamples.parse(
      await runPython(root, "faces", [file, ...size, "--models", modelsDir(root, "yunet")]),
    );
  } catch (error) {
    throw new Error(`could not look for faces: ${(error as Error).message}`);
  }
}
