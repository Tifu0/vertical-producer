# S2-11 · 3D characters

Measured on 2026-12-30 with HyperFrames 0.10.82 and Three.js 0.188.0 (MIT). The scene: 10 s at 1080×1920 and 30 fps, two characters built in code, a kitchen, three shots, captions and one light with shadows. No voice.

**Result:** with the GPU of Germán's PC it takes 2.5 to 3.1 s per second of video, about the same as a 2D template: around two minutes for a 45 s story. Without the GPU it is 8 times slower. Germán's opinion of the look is still missing.

## Germán's PC

Ryzen 5 7535HS, 16 GB of RAM, RTX 3050 with 4 GB, on mains power and with his usual programs open:

| Stretch        | Lighting                       | GPU | Seconds per second of video | Lowest free RAM |
| -------------- | ------------------------------ | --- | --------------------------- | --------------- |
| Whole scene    | Standard material, shadows     | Yes | 2.5 and 3.1                 | 0.07 GB         |
| Whole scene    | Standard material, shadows     | No  | 23                          | 0.07 GB         |
| Seconds 4 to 6 | Standard material, shadows     | No  | 27                          | 0.52 GB         |
| Seconds 4 to 6 | Lambert material, same shadows | No  | 20                          | 0.36 GB         |

- Chrome uses the RTX 3050 on its own, with a peak of 829 MiB of VRAM and 26% of use. There is room for more detail.
- **RAM is the limit.** Less than 2 GB was free before each run and HyperFrames opened up to five capture processes. No run failed, but nothing was left over.

## Cloud, without a GPU

Container with 4 cores, `--no-browser-gpu`, two workers:

| Stretch        | Lighting                       | Seconds per second of video | Peak memory |
| -------------- | ------------------------------ | --------------------------- | ----------- |
| Whole scene    | Standard material, shadows     | 33 and 34                   | 1.5 GB      |
| Seconds 4 to 6 | Standard material, shadows     | 20                          | 1.4 GB      |
| Seconds 4 to 6 | Lambert material, same shadows | 16                          | 1.4 GB      |

A 45 s story would take about 25 minutes there. The 2D templates take 2.1 to 2.5 s per second of video on the same kind of machine.

Drawing one frame takes 0.7 to 0.9 s. Without shadows it drops to about 0.45 s, and with Lambert, no shadows and no antialiasing to 0.14 s. Shadows are the largest single cost.

## Same frames twice

- With the GPU of the PC, 30 frames captured twice are identical and two MP4s of the whole scene have the same hash.
- With and without the GPU the picture is not identical: 47 dB of PSNR between both MP4s of the same stretch.
- In the cloud, 75 frames (seconds 4 to 6.5) captured twice as PNG are **identical**, byte by byte.
- In the cloud, two MP4s of the whole scene are not: 70 of the 300 decoded frames differ, all inside that same stretch, with a PSNR of about 50 dB, which cannot be seen. As the captures match, the difference most likely comes from the encoding.

A test in S2-13 should therefore compare captured frames, not MP4 hashes.

## Findings that affect the code

- `renderProject` forces `--no-browser-gpu` so that every machine gives the same frames. The 3D template needs the GPU, so S2-13 has to allow it for that template and add the GPU to the cache key.
- It is worth limiting the capture processes of 3D scenes when little RAM is free. Not measured.
- `hf-seek` works as designed: the pose, the camera and the caption are pure functions of `e.detail.time`, and the CSP of `renderProject` does not get in the way.
- HyperFrames' linter rejects Three.js bundled into a classic script, because the library contains `Math.random()` and `requestAnimationFrame`. As a local ES module imported from the scene, `--strict-all` passes and the linter still applies to our code.
- The mouth opens from the start and end of each line. With the voice it can use the word times we already have.
- A character is a set of colours and pieces over a common skeleton, so its look can change without touching the script or the animation.

## Ready-made characters or our own

**Our own, built in code.** Provisional until Germán judges the sample. They need no license exception, the face has a mouth, eyes and eyebrows that act, and the look can be adapted when Germán asks. In exchange, each new action has to be programmed. KayKit was not tried, so this does not compare its animations.
