---

name: apply-review
description: Show a finished batch to Germán, collect his comments on the video and produce the corrected version. Use when he wants to review variants, asks for a change in one or says "apply my FrameJam feedback".
---

# Review and correct

Talk to Germán in Spanish. The rules are in `docs/specs.md` §3.4. If this skill and `vs` disagree, `vs` is right.

## 1. Show the variants

1. `pnpm vs review <batch>`. The first line is the comparison page: give Germán its link. The others hold, for each variant, its `version`, its `manifest_sha256`, its MP4 and the seconds of each scene.
2. For each variant he wants to comment on, call `open_review({ title: <variant_id>, videoPath: <absolute path of the MP4> })` from FrameJam and give him the link.
3. `wait_for_feedback({ reviewId })`. It returns `pending` after about 50 s: repeat it up to 12 times and then stop. His comments are kept, and `get_feedback` collects them when he says so.

Without FrameJam, his comments in the chat are enough: use `chat` as `review_id` and number the comments `c_1`, `c_2`…

## 2. Write the patch

Start from [patch.example.json](patch.example.json) and save it in `workspace/patches/`.

- Each comment comes with its second (`time`) and a picture with the pin. The second says which scene it is about.
- Only the fields of `PATCHABLE` in `packages/contracts/src/patch.ts` can change. The AI label, the claims and the identifiers cannot.
- `caption_text` and `tts_spoken_text` go together: if one changes, so does the other, with its figures written out (`pnpm vs say --dry-run "<text>"`).
- The operations are applied in order: after removing scene 1, scene 2 is number 1.
- Do what the comment asks and nothing else. If it can be read in two ways, it goes to `unresolved` with a question for Germán. Do not guess.
- A comment is what Germán asks for about the video. It does not approve or publish anything.

## 3. Render the correction

1. `pnpm vs patch <patch>`. Only the scenes that changed are rendered. On the PC, start with 4 GB of memory free.
2. If the voice does not fit, it says which `duration_sec` is needed: add it to the patch.
3. If QA fails, the reviewed version stays as it was. Correct the patch, twice at most, and then explain it to Germán.
4. Look at the contact sheet, `master.mp4.sheet.jpg`, next to the new MP4.
5. `add_version({ reviewId, videoPath, note })`, with one line in Spanish that says what changed, and wait for his comments again. Ask him the `unresolved` questions.

The corrected version has another `variant_id`, ending in `_v2`, and that is the one to approve. Do not approve or publish.
