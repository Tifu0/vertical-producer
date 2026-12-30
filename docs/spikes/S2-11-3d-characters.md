# S2-11 · 3D characters

Measured on 2026-12-30 with HyperFrames 0.10.82 and Three.js 0.188.0 (MIT). The scene: 10 s at 1080×1920 and 30 fps, two characters built in code, a kitchen, three shots, captions and one light with shadows. No voice.

**Status:** the cloud part is done. The times on Germán's PC and his opinion of the look are still missing, and the decision depends on them.

## Time and memory without a GPU

Cloud container with 4 cores, `--no-browser-gpu`, two workers:

| Stretch         | Lighting                       | Seconds per second of video | Peak memory |
| --------------- | ------------------------------ | --------------------------- | ----------- |
| Whole scene     | Standard material, shadows     | 33 and 34                   | 1.5 GB      |
| Seconds 4 to 6  | Standard material, shadows     | 20                          | 1.4 GB      |
| Seconds 4 to 6  | Lambert material, same shadows | 16                          | 1.4 GB      |

A 45 s story would take about 25 minutes there. The 2D templates take 2.1 to 2.5 s per second of video on the same kind of machine.

Drawing one frame takes 0.7 to 0.9 s. Without shadows it drops to about 0.45 s, and with Lambert, no shadows and no antialiasing to 0.14 s. Shadows are the largest single cost.

## Same frames twice

- 75 frames (seconds 4 to 6.5) captured twice as PNG are **identical**, byte by byte.
- Two MP4s of the whole scene are not: 70 of the 300 decoded frames differ, all inside that same stretch, with a PSNR of about 50 dB, which cannot be seen. As the captures match, the difference most likely comes from the encoding.

A test in S2-13 should therefore compare captured frames, not MP4 hashes.

## Findings that affect the code

- `hf-seek` works as designed: the pose, the camera and the caption are pure functions of `e.detail.time`, and the CSP of `renderProject` does not get in the way.
- HyperFrames' linter rejects Three.js bundled into a classic script, because the library contains `Math.random()` and `requestAnimationFrame`. As a local ES module imported from the scene, `--strict-all` passes and the linter still applies to our code.
- The mouth opens from the start and end of each line. With the voice it can use the word times we already have.
- A character is a set of colours and pieces over a common skeleton, so its look can change without touching the script or the animation.

## Ready-made characters or our own

Provisional: **our own, built in code.** They need no license exception, the face has a mouth, eyes and eyebrows that act, and the look can be adapted when Germán asks. In exchange, each new action has to be programmed. KayKit was not tried, so this does not compare its animations.
