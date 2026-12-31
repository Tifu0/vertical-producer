# Implementation plan · Vertical Studio

Four sprints for v1. The contracts and thresholds are in [specs.md](specs.md); the working rules, in [AGENTS.md](../AGENTS.md).

**How to read it.** Each task is a PR that the agent merges once the tests pass, deleting the branch afterwards ([rules](../AGENTS.md#commits-and-prs)). "Before" lists the tests written first, in red. "Done" is the objective check. **[PC]** means it must be run on your laptop. **[You]** means it needs an action from you, detailed in [External setup](#external-setup).

**Order of risk.** Tasks marked ⚗️ are short experiments that resolve an unknown. Their deliverable is a note in `docs/spikes/` with the measurement and the decision, not production code.

```mermaid
flowchart LR
  S1[Sprint 1: a manifest produces a valid MP4] --> S2[Sprint 2: a brief produces 3 variants]
  S2 --> S3[Sprint 3: review and approval]
  S3 --> S4[Sprint 4: publishing]
  S4 --> V2[v2: analytics]
  T[TikTok and Meta sign-up] -.-> S4
```

## Status · v1 closed as a functional MVP (2026-12-31)

Germán closed v1 with its code complete: three variants per batch, comparison, corrections, approval, English version and publishing. What has **not** been tried for real:

| Pending                                                                | Task           | When                                                             |
| ---------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------- |
| Publishing on any network, and the whole path from a batch to the post | S4-01 to S4-09 | When the first account exists                                    |
| The English version of a real video                                    | S3-04          | When an English account makes sense (not Mode A without dubbing) |
| The question of `vs approve` in Claude Code, `agy` and Codex           | S3-05          | With the first video that is approved                            |
| Comments on the video itself                                           | S3-02          | Optional, its steps are written                                  |
| Photos and new templates of the campaigns                              | S2-10          | Checked on the PC from 2027-01-01                                |
| Clips with full-screen inserts reviewed by Germán                      | S2-15          | Pending Germán's review                                          |

Until then, only the simulated platforms of the tests have been used.

## Post-audit alignment & hardening (2026-12-31)

Confirmed with Germán after the full audit and alignment interview:

1. **Docs re-alignment** · Done (`#41`): `agy` runs all production batches, Claude Code handles repo code; ideas/drafts reviewed before full renders; no English clipping without dubbing; short recorded voiceovers in v1 plus a local voice-cloning spike; stories cover 3D and planned 2D high-energy formats.
2. **Quota, doctor, disk guard and batch discard** · Done (`#42`): prevent zero-cost batches from poisoning `vs quota --plan`, add `useG1Credits`/free RAM/lock checks to `vs doctor`, enforce the 10 GB disk minimum in heavy commands, and add `vs batch discard`.
3. **Publisher safety & efficiency** · Done (`#43`): safe `rotateKey`, `executor`-scoped `resolveLost`, deduplicated R2 upload with safe ordering, `staleMedia` after `--local`, `inbox_sent_at` column (`cloud/0002`), Instagram `assertReady()` after `EXPIRED`, `tunnel.ts` parity with `media.ts`, streamed uploads instead of buffering whole MP4s in RAM.
4. **Localization, patch & clip cache integrity** · Done (`#45`): lock `vs localize` `TEXTS` to texts/voices only, honor `brief.derived_locales`, check `briefProblems` before TTS, surface held `en` variants in `vs review`, re-run `batchProblems` in `vs patch`, allow `/story/style` in `PATCHABLE`, check cached clip audio atomically.
5. **Content compliance & real-timestamp QA** · Done (`#47`): enforce `ai_facts` for stories, tighten claim and insert-number validation, and run `safe_zone`/`visual_pace` with real TTS/Whisper word timestamps.
6. **Workflow speed & aligned features**:
   - Done (`#48`): resident Python Whisper worker and cached LUFS.
   - Done (`#49`): `vs fit` and `vs gc`.
   - Done (this PR): `vs say --from <wav>` recorded voiceover ingestion and `vs batch render|finish --only <slots>`.
   - Remaining **[PC] [You]**: local voice-cloning spike (4 GB VRAM / CPU), 2D high-energy stories, and more automated clipping.

---

## Sprint 1 · Contracts and local factory

**Goal:** `vs render tests/fixtures/manifests/demo-es.json` generates an MP4 that passes the 22 checks.

### S1-01 · Monorepo base · Done

- **Includes:** pnpm, strict TypeScript, Vitest, Biome, `knip`, `jscpd`, our own rules (`scripts/repo-rules.ts`) and CI on Windows and Linux.
- **Change:** `pyproject.toml` and its checks are created in S1-09, with the first Python module. Before that it would only be configuration without code.

### S1-02 · Contracts and states · Done

- **Includes:** Zod schemas, state machines, generated JSON Schemas and property tests with `fast-check`.
- **Check:** CI regenerates the JSON Schemas and fails if they do not match the stored ones.

### S1-03 · Local database and minimal CLI · Done

- **Includes:** `vs db migrate` and `vs doctor [--json]`, with migrations in one transaction and the database protected against newer versions.
- **Change:** each piece is created with its first real use. The heavy job lock and safe paths move to S1-05; cleaning external text, to S2-03.

### S1-04 · License policy in CI · Done

- **Includes:** `config/license-policy.json` and `pnpm licenses:check`: installed licenses, blocked names in `pnpm-lock.yaml`, GSAP in compositions, and assets without an entry or with another hash.
- **Pending in other tasks:** PyPI with `uv.lock` (S1-09), `gitleaks` and vulnerabilities (S4-03), and `THIRD_PARTY_NOTICES.md` when the first third-party code is copied.

### S1-05 · Master and measurement · Done

- **Depends on:** S1-03.
- **Files:** `packages/studio/src/master/{measure,encode}.ts`, `packages/studio/src/lock.ts` and safe paths in `paths.ts`.
- **Change:** `mix.ts` moves to S1-12, the first time there is voice and music to mix.
- **Reference:** recipe in `specs.md` §8.6. Mixing ideas from [FableCut](https://github.com/ronak-create/FableCut) (MIT) and [ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) (MIT), without copying code.
- **Before:** two processes cannot hold the lock at once; a path with `..` or a symbolic link is rejected; clips created with `lavfi`: very quiet, very loud, mono and 44.1 kHz audio; 16:9 and 4:3 video; MP4 box parser with `moov` at the end and with `elst`.
- **Done:** all come out at -16 ± 1 LUFS, 1080×1920, `moov` first and without _edit lists_. **[PC]** repeated with FFmpeg 9.1.

### S1-06 · Rendering with HyperFrames without GSAP · Done

- **Depends on:** S1-02, S1-04.
- **Files:** `packages/studio/src/render/{compile,scene-cache,hyperframes}.ts`, `compositions/{captions,kinetic_hook,app_mockup}/index.html`, `compositions/shared/`, `assets/fonts/`.
- **Change:** fonts live in `assets/` so CI checks their license and hash.
- **Reference:** [hyperframes](https://github.com/heygen-com/hyperframes) 0.10.82 (Apache-2.0): `lint` and `render`, root with `data-no-timeline`. Anime.js and lottie-web (MIT) only if a template needs them.
- **Before:** the text `<img onerror=…>` appears as text; no network or GSAP requests; changing a scene only invalidates that scene; two identical renders produce the same frames.
- **Done:** `hyperframes lint` without warnings and three templates rendered. **[PC]** measure render seconds per second of video and write it down. In the cloud, 2.1–2.5 s; on the PC, 6.4–7.3 s with Chrome open.

### S1-07 · Spoken text normalizer · Done

- **Includes:** `vs say --dry-run [--lang en] "<text>"`, rules for Spanish and English, and property tests: the output always satisfies `SpokenText` or there is a clear error.
- **Known limit:** gender is inferred from the next word («21 fotos» → «veintiuna fotos») with ending rules and a short list. If it fails on a word, it is added to the list with its case.

### S1-08 · Choosing the voice · Done

- **Result:** ZONOS3-Mini on CPU. Measurements and rejected options in `specs.md` §8.4.

### S1-09 · TTS adapter · Done

- **Includes:** `vs say "…"` returns the WAV and the timings per word, with cache, up to three takes and a transcription check. Python comes in with `uv`, `ruff`, `pytest` and license control.
- **Change:** faster-whisper is installed without PyAV, which includes GPL code.

### S1-10 · Music and effects bank · Done

- **Includes:** `vs vault list --mood upbeat --bpm 110-125` and `vs vault add`. Each user has their bank in `workspace/music`, outside Git; Germán's starts with the 17 tracks he accepted.
- **Change:** the generator is acestep.cpp instead of the PyTorch version. Sound effects are not included yet: they are added with the first template that uses them.

### S1-11 · Preliminary QA · Done

- **Depends on:** S1-05, S1-06.
- **Files:** `packages/studio/src/qa/{index,check,container,loudness,frames,safe-zone,content,sheet}.ts`, `packages/studio/src/commands/qa.ts`.
- **Reference:** checklist from [ai-clipper](https://github.com/Mocdew/ai-clipper) (MIT). FFmpeg filters `blackdetect`, `freezedetect`, `silencedetect` and `ebur128`.
- **Before:** one defective video for each of the 22 checks, which must fail **only** on that one, and one correct video.
- **Done:** `vs qa <mp4> --manifest <json> [--brief <json>]` returns a valid `QAReport` and exit code 1 if it fails.

### S1-12 · Sprint close · Done

- **Includes:** `vs render <manifest> [--brief <json>]`, from the manifest to the master and its `qa.json` in `workspace/renders/<variant>/v<version>/`.
- **Measured on the reference PC:** 107–111 s for an 18.5 s video with real voice and no cache; 13 s with voice and scenes cached. The cache of that video takes 7 MB and its master 5.8 MB.
- **Known limit:** without a brief, the banned words check only warns. `demo-es.json` has no music, because each user's bank is outside Git.

---

## Sprint 2 · The three flows

**Goal:** a long video, a campaign brief and a story premise each produce three different variants with QA passed.

| Flow ([specs §3](specs.md#3-flows)) | Tasks                                       | Already works                           |
| ----------------------------------- | ------------------------------------------- | --------------------------------------- |
| **1 · Campaigns**                   | S2-04, S2-06, S2-10                         | Demo of an app without sign-in          |
| **2 · Clipping**                    | S2-03, S2-05, S2-09, S2-15, S2-08 if needed | See each task                           |
| **3 · Stories**                     | S2-11 to S2-14                              | Voice, captions and music from a script |
| **Shared**                          | S2-01, S2-02, S2-07                         | Quota calculation                       |

Order set by Germán: clipping, campaigns, stories. The S2-11 experiment can go ahead at any time, because it depends on nothing.

### S2-01 · ⚗️ `agy` quotas · [PC] · Done

- **Experiment:** store the real output of `agy usage --json` as a test case; measure `remaining_fraction` before and after the same job with the default agent and with `--agent`, on version 1.6.4.
- **Done:** [note](spikes/S2-01-agy-quota.md): 1% of each limit per 6,000-word job with the default agent, which stays. The `--agent` run failed and was not repeated, to save quota.

### S2-02 · `vs quota` · Done

- **Depends on:** S2-01.
- **Files:** `packages/studio/src/quota.ts`.
- **Before:** unexpected format, `agy` missing, 25% reserve, median with fewer than five batches.
- **Done:** `vs quota --plan` answers how many batches fit. When in doubt it answers zero. Until there are five real batches, each missing one counts as 5%. S2-07 writes `quota_json` with the limits before and after.

### S2-03 · Ingest (Mode A) · Done

- **Depends on:** S1-09.
- **Files:** `packages/studio/src/ingest/{index,download,chunks,outline,probe,faces}.ts`, `python/vs_media/faces.py`.
- **Reference:** chunking from [AI-Youtube-Shorts-Generator](https://github.com/Anil-matcha/AI-Youtube-Shorts-Generator) (MIT: 1200 s with 60 s of overlap); YuNet from [opencv_zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) (MIT).
- **Before:** `sanitize` removes invisible, control and direction characters; without `--rights` it does not start; the original keeps its hash; the second ingest uses the cache; a word in the overlap is not duplicated.
- **Done:** **[PC]** a 20 min video transcribed, with the time written down: 3 min 33 s on 2026-12-30, before adding the second listen (about 10 s more), and 1.2 GB of memory. There are two copies of yt-dlp on the PC: `vs doctor` must use the most recent one and warn.

### S2-04 · Safe product inspection (Mode B) · Done

- **Includes:** `vs inspect <folder>` writes `workspace/products/<app>/product_facts.json` and copies up to eight images. `sanitize.ts` holds the cleaning and the detection of orders and credentials, shared with S2-03.
- **Reference:** method from [brag](https://github.com/latent-spaces/brag) (MIT): extract colours, texts and value proposition from the project itself. No code or assets are copied.
- **Known limit:** in a folder, the texts that the app builds with JavaScript are not seen. `vs inspect <url>`, added in S2-06, reads the running app.

### S2-05 · Cutting and reframing · Done

- **Depends on:** S2-03, S1-06.
- **Files:** `packages/studio/src/clip/{layout,smooth,cut}.ts`.
- **Reference:** ideas from [AutoClip](https://github.com/zhouxiaoka/autoclip) (MIT): framing rules per shot and caption limits per sentence. From [OpenShorts](https://github.com/mutonby/openshorts) (MIT), only the concept of the layouts; its module depends on `ultralytics`.
- **Before:** the face does not leave the frame; tracking restarts at each shot change; no cut splits a word; 30 ms micro-fade.
- **Done:** the four layouts on test videos, including a dual 3840×1080. **[PC]** a 57 s clip of a real 20 min video rendered in 89 s (2026-12-30).

### S2-06 · App capture · Done

- **Includes:** `vs capture <flow> --brief <json>`, `vs inspect <url>` and the gestures of `app_mockup`. `tests/fixtures/app` has a demo app and its three-step flow, checked in light and dark at 1080×1920. After Germán's first review it gained camera punches, a colour change and a sound on each tap, and captions word by word.
- **Reference:** 390×844 format from [claude-remotion-editor](https://github.com/ytrofr/claude-remotion-editor) (MIT). The gestures are our own, because that project depends on Remotion.
- **Known limit:** dark mode follows `prefers-color-scheme` or, if the app has its own switch, the value it keeps in `localStorage` (`theme_storage`). Apps that need to sign in are not supported.

### S2-07 · Batches and skills

- **Depends on:** S2-02, S2-06, S2-09.
- **Files:** `packages/studio/src/commands/batch.ts`, `packages/studio/src/batch/check.ts`, `.claude/skills/{vertical-batch,app-promo}/`.
- **Reference:** token savings from [video-use](https://github.com/browser-use/video-use) (MIT).
- **Before:** three identical variants are rejected; a third QA failure stops the batch; an unbacked claim is rejected; a clip of someone else's video without added context is rejected (S2-09 left it undone).
- **Done:** **[PC] [You]** three variants from a real long video and three from a real app. Record the quota used per batch.
- **Measured on 2026-12-31:** three clips rendered in 6 min 9 s and three app videos in about 6 min, without any QA failure and never less than 3.9 GB of memory free. Claude did all the work, so the `agy` limits did not change: what a batch costs when `agy` shortlists is still unknown.

### S2-08 · Active speaker (only if needed)

- **Condition:** there is a real video with two or more people and face tracking chooses wrongly for more than 5% of the time.
- **Reference:** [LR-ASD](https://github.com/Junhua-Liao/LR-ASD) (MIT). First, check the license of the weights and of its face detector.
- **Done:** it drops below 5% on that video. If the condition is not met, it is closed without doing it.

### S2-09 · Retention editing (Clipping) · Done

- **Depends on:** S2-05.
- **Files:** `packages/contracts/src/manifest.ts`, `packages/studio/src/clip/{edits,zoom,cut}.ts`, `packages/studio/src/commands/pauses.ts`, `packages/studio/src/qa/pace.ts`, `compositions/clip_captions/`.
- **Before:** removing a pause does not cut a word or desynchronize the captions; a zoom does not take the face out of the frame; more than 4 s without a visual change gives a warning; with `rights` other than `own`, a clip without added context is rejected.
- **Done:** Germán preferred the edited clip and chose the level with more effects: in a 54 s clip, 14 zooms (3 hits) and 10 popups, 2.6 s at most without a change. Full-screen pictures come in S2-15. Gameplay below the video is left for a later PR, if he asks for it.

### S2-15 · Full-screen inserts (Clipping)

- **Depends on:** S2-09.
- **Files:** `compositions/clip_insert/`, `packages/studio/src/clip/{edits,render}.ts`, `packages/contracts/src/manifest.ts`.
- **Before:** a number that is not in the caption is rejected; an insert covers exactly its frames, also after a removed pause; an image without its license record fails QA.
- **Done:** **[PC]** the same clip with three figures and a chart taken from the video, rendered in 222 s. The background is the blurred video, chosen by the agent: Germán has seen no version yet and can ask for the plain blue one.

### S2-10 · General advertising (Campaigns)

- **Depends on:** S2-07.
- **Files:** `packages/contracts/src/brief.ts`, `compositions/{broll_kinetic,comparison}/`, `packages/studio/src/campaign/stock.ts`, `.claude/skills/app-promo/SKILL.md`.
- **Reference:** Openverse, only CC0, with a 24 h cache. It replaces Pexels and Pixabay, which need an account and a key.
- **Before:** a brief that sells something without `allowed_claims` is rejected, whatever its `objective`; stock without its license record fails QA; an image supplied by hand does not need a capture.
- **Done:** three variants for a product that is not an app, with at least two different archetypes.

### S2-11 · ⚗️ 3D characters · [PC] · Done

- **Experiment:** one HyperFrames scene with Three.js, two animated characters, a set and one camera cut. Measure seconds of render per second of video and memory, with and without a GPU, and check that rendering twice gives the same frames.
- **Material:** [KayKit Adventurers](https://kaylousberg.itch.io/kaykit-adventurers) (CC0, glTF, with animations), without adding it to Git.
- **Done:** note with the measurement, a 10 s sample for Germán to judge the look, and a decision: ready-made CC0 characters or our own built in code.

### S2-12 · Script, cast and voices (Stories) · Done

- **Depends on:** S2-11.
- **Files:** `packages/contracts/src/{brief,manifest,common,story}.ts`, a migration that accepts the `story` mode, `packages/studio/src/audio/`.
- **Before:** a line by a character outside the cast is rejected; two characters in one video use two voices; an unknown action is rejected; a story that repeats the premise and the ending of a published one is rejected; the same script compiles with two different styles.
- **Change to the contract:** today a manifest has a single voice. It becomes one per speaker; the videos already made remain valid.
- **Done:** a two-character script produces its audio with the right voice on each line.

### S2-13 · 3D scenes (Stories) · Done

- **Depends on:** S2-12.
- **Files:** `compositions/story_3d/`, `packages/studio/src/render/compile.ts`.
- **Before:** the same frame is identical in any order; the mouth moves only while its character speaks; captions do not cover the face of the speaker.
- **Change:** the characters are built in code (S2-11), so there are no model files and no license exception to approve.
- **Done:** a 45 s story with two characters, two sets and QA passed.

### S2-14 · Story batches (Stories) · Done

- **Depends on:** S2-07, S2-13.
- **Files:** `.claude/skills/story/`, `packages/studio/src/batch/check.ts`, `packages/studio/src/commands/batch.ts`.
- **Before:** three variants with the same plot are rejected.
- **Done:** **[PC] [You]** three variants from one premise of yours. Record the quota used.
- **Measured on 2026-12-31:** three stories of 30 to 35 s from one premise passed QA at the first attempt, in about 13 min: 4 of voices and 8 of render, and never less than 1.7 GB of memory free. Claude did all the work, so the `agy` limits did not change.

---

## Sprint 3 · Review and approval

**Goal:** three variants, two pins from you, a corrected v2 and a winner with an English version, with less than 5 minutes of your time.

### S3-01 · Comparison · Done

- **Includes:** `vs review <batch>` leaves `batch_compare.html` with the three variants in columns: hook, duration, QA warnings and AI label per network. It also prints what a `ReviewPatch` needs about each one.

### S3-02 · Comments on the video with FrameJam · After the MVP · [PC] [You]

Meanwhile, `/apply-review` works from comments in the chat, and it already says how to use FrameJam. [FrameJam](https://github.com/moritzkremb/framejam) 0.7.0 is MIT.

**Already checked:** in the cloud, a pin sent through its API reached the agent with its second, its text and its frame. On the PC, its server started and the review page opened.

**Steps:**

1. Add `.mcp.json`. On Windows it goes through `cmd`, because `npx` is not a program that can be opened directly; this form has not been tried yet.

   ```json
   {
     "mcpServers": {
       "framejam": {
         "command": "cmd",
         "args": ["/c", "npx", "-y", "framejam@0.7.0", "--stdio"],
         "env": {
           "FRAMEJAM_NO_UPDATE_CHECK": "1",
           "FRAMEJAM_CATALOG_URL": "off"
         }
       }
     }
   }
   ```

2. Add to the traps of [SECURITY §3.7](SECURITY_AND_COMPLIANCE.md#37-software-and-model-licenses) that FrameJam installs GSAP for its own page. It runs as a separate program, outside the lockfile, and none of it enters a video.
3. On the PC, open a finished batch with `/apply-review`. You place one pin on a video, first from Claude Code and then from Antigravity.
4. Follow that pin to the end: `vs patch` renders the next version and `add_version` shows it in the same review.

**Done:** the pin reaches the agent with its second and its frame in both tools. If one of them fails, that tool keeps using the chat.

### S3-03 · Applying patches · Done

- **Includes:** `vs patch <json>`. The corrected version is a new variant, `…_v2`, and the reviewed one is only replaced when the new one passes QA.

### S3-04 · Localization into English · Done, except on the PC

- **Includes:** `vs localize <variant> [<json> [--hold]]`. Each voiced scene lasts what its new voice needs; a clip keeps its audio and its times.
- **Missing:** **[PC]** the winner of a real batch, with QA passed. A story needs a second English voice, chosen by ear.

### S3-05 · Approval · Done, except on the PC

- **Includes:** `vs approve <variant>` and the `ask` rules of `.claude/settings.json`. Outside Claude Code it asks for the code that the comparison page shows next to each video.
- **Missing:** **[PC] [You]** the sprint goal, timed, and the question of `vs approve` seen in Claude Code, `agy` and Codex.

---

## Sprint 4 · Publishing

**Goal:** one approval publishes on YouTube and Instagram, leaves the draft on TikTok and publishes on X from your browser. The first real use is clipping in Spanish; English is added when its accounts exist.

### S4-01 · ⚗️ TikTok in Sandbox · [You]

- **Experiment:** app in Sandbox with your account as a test user. Check in order: verification of the prefix `https://<worker>.workers.dev/m/`, `PULL_FROM_URL`, `FILE_UPLOAD`, the draft appearing, publishing publicly from the phone, and the `video.list` and `user.info.stats` permissions.
- **Done:** note with real responses and a decision: `tiktok_inbox` or upload with the browser (`specs.md` §7.6).

### S4-02 · Worker and storage · Code done, optional · [You]

- **Includes:** `workers/publisher`, `vs cloud connect` and `vs cloud secrets`. Its [README](../workers/publisher/README.md) has the steps. Wrangler is not a dependency of the project, because it brings an LGPL library: it runs with `npx`.
- **Change:** v1 works without it (`specs.md` §2).
- **Missing:** **[You]** the account. A 100 MB MP4 that downloads whole and in ranges from outside, and the CPU of each step below 10 ms.

### S4-03 · Tokens · Done

- **Includes:** `vs accounts connect`, `vs accounts status` and `vs keys rotate`.

### S4-04 · Queue · Done

- **Includes:** `vs publish queue`, `run`, `list`, `cancel`, `done`, `retry`, `pause` and `resume`. The chaos test kills the process at each step, over the local file and both connections to D1, and nothing is published twice.

### S4-05 · YouTube · Code done · [You]

- **Missing:** a scheduled private video appears in Studio as a Short, with the correct time and label.

### S4-06 · Instagram · Code done · [You]

- **Missing:** a Reel published on time, with the tunnel or with the Worker, and whether `is_ai_generated` reaches it.

### S4-07 · TikTok and assisted kit · Code done · [You]

- **Includes:** `vs publish kit` and the `/publish` skill.
- **Missing:** a draft in your inbox or, if Sandbox fails, a video uploaded by the agent from your browser and confirmed by you.

### S4-08 · Local fallback · Code done · [PC]

- **Includes:** `vs publish run [--local] [--wait]`, with `cloudflared` (Apache-2.0) installed separately.
- **Missing:** with the Worker disabled, a real job goes out from the PC without duplicating.

### S4-09 · End-to-end test · [PC] [You]

- **Depends on:** everything above.
- **Done:** one clip in Spanish goes all the way on the four platforms. The other flows and English repeat this test when their accounts are opened. Each job has its `remote_post_id`, spending is €0 and the four documents are corrected with what was learned.

---

## External setup

None of this is code. I will tell you when each block is due. **Never paste keys in the chat:** you enter them yourself in `vs accounts` or on the platform's website.

### During sprint 1

- [ ] Free up space until there are about 80 GB free. 60 is enough to start.
- [ ] Install pnpm.

### During sprint 2 (for the first real test)

- [ ] Choose a long video for Mode A, yours or from a creator who allows clips, and an app with a demo section for Mode B.
- [ ] One or two reference videos per flow, to get the style right.
- [ ] A premise for the first story.

### Before sprint 4

Only the accounts for clipping in Spanish. Those of the other flows and of English are created when that one works.

**Google / YouTube**

- [ ] New Google Cloud project, separate from the one you use for your channel. YouTube Data API v3 and YouTube Analytics API enabled.
- [ ] External OAuth screen in **Production**. An unverified app warning will appear, which is normal for personal use.
- [ ] Desktop-type OAuth client.
- [ ] A new channel for clipping in Spanish, in a Google account separate from the one of your current channel ([reason](specs.md#31-clipping--mode-a--source_clip)).

**Instagram**

- [ ] An account for clipping in Spanish, converted to Creator or Business (free).
- [ ] App in Meta for Developers with "Instagram API with Instagram Login". Add your accounts with a role in the app.
- [ ] Generate the token of the account in the panel of the app. `vs accounts connect instagram` asks for it.
- [ ] Without the Worker: `winget install Cloudflare.cloudflared`. It needs no account.

**TikTok**

- [ ] An account for clipping in Spanish.
- [ ] App in TikTok for Developers with Login Kit and Content Posting API, in **Sandbox**, with your accounts as test users.
- [ ] Redirect address of Login Kit for desktop: `http://127.0.0.1:*/callback/`.
- [ ] Only with the Worker: verify its URL prefix.

**X**

- [ ] An account for clipping in Spanish. No developer account is needed. It should be a new account for this purpose: X may suspend it for automating its website.

**Cloudflare, optional.** Only for publishing on Instagram and TikTok with the PC off. Steps in the [README of the Worker](../workers/publisher/README.md).

- [ ] Free account and `workers.dev` subdomain. Choose a neutral name, because it will be public.
- [ ] Enable R2. It usually asks for a card or PayPal even though it does not charge within the free tier.
- [ ] API token limited to the D1 and the bucket.

---

## Maintenance

| When      | What                                                                        |
| --------- | --------------------------------------------------------------------------- |
| Weekly    | `vs doctor` and `vs accounts status`                                        |
| Monthly   | Update yt-dlp and dependencies in a PR; repeat the render test              |
| Quarterly | Review AI labelling criteria, Cloudflare free limits and TikTok permissions |

---

## Moving to v2 · Analytics and learning

### What v1 leaves connected

| Piece                                                                  | What it will be for                                 |
| ---------------------------------------------------------------------- | --------------------------------------------------- |
| `hook_strategy`, `visual_archetype`, `locale` and `creative_tags_json` | Comparing creative decisions                        |
| Rejected variants, versions and patches                                | Learning from what you discard too                  |
| `remote_post_id` per account                                           | Matching metrics with videos                        |
| Read permissions requested from day one, except on TikTok              | Avoiding empty charts and reconnections             |
| `analytics_snapshots` with `metric_schema_version`                     | Not mixing series if a platform changes a metric    |
| `attribution_code`                                                     | Measuring sign-ups or installs                      |
| `quota_json` per batch                                                 | Knowing which format gives the most per quota spent |

### Stages

1. **Capture.** The cron takes metrics at 1, 6, 24, 72 and 168 hours and then every week, on YouTube, Instagram and, if Sandbox allows it, TikTok. On X, by hand: reading through the API is paid.
2. **Report.** `vs report` compares by platform, language and duration, with the sample size visible. It never compares platforms with each other.
3. **Learnings.** A file of hypotheses with the status "on trial", "confirmed" or "discarded". You approve changes to the skills.
4. **Assisted proposal.** Two variants follow what works and one explores. No optimization with fewer than 20 videos per platform.
5. **Your cloned voice**, with a blind comparison against the catalogue one.

**Condition to start:** 20 published videos and four weeks without duplicates or token failures.
