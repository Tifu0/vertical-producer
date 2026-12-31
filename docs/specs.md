# Technical specification · Vertical Studio v1

Starting research: [RESEARCH_REPORT.md](RESEARCH_REPORT.md) (in Spanish). When this document and the report contradict each other, this document wins.

**What goes here:** only what cannot be understood by reading the code: decisions, reasons, platform rules and what happens when something fails. The fields, types, tables and transitions are in [`packages/contracts`](../packages/contracts) and are not repeated. If a section becomes evident in the code, it is deleted in the same PR.

## 1. Decisions that shape everything else

| #   | Decision                                                                                                                                                                       | Reason                                                                                                                                                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Extra cost €0.** Only the AI subscriptions are paid for.                                                                                                                     | Germán's decision. Rules out the X API, ElevenLabs, Replicate, the VPS, Workers Paid and paid bridges.                                                                                                                                                                                                                                       |
| D2  | **X is published from your browser.** `vs` prepares the MP4 and the text; the agent uploads and publishes them with you present (§7.6). Germán accepts the risk of suspension. | Each post through the API costs [$0.015 and there is no free tier](https://docs.x.com/x-api/getting-started/pricing.md).                                                                                                                                                                                                                     |
| D3  | **TikTok uses Inbox with an app in Sandbox**; if it does not work, the agent uploads it from your browser (§7.6).                                                              | The [review guidelines](https://developers.tiktok.com/doc/app-review-guidelines) reject apps "for private or personal use", so we do not count on approval. The [Sandbox](https://developers.tiktok.com/docs/en/add-a-sandbox) allows up to 10 own accounts without review. **Unverified:** that Sandbox delivers Inbox drafts (task S4-01). |
| D4  | **YouTube is always uploaded from the PC** with `status.publishAt`.                                                                                                            | Google runs the schedule. It uses no cloud.                                                                                                                                                                                                                                                                                                  |
| D5  | **Instagram and TikTok can go out from the cloud**, and from the PC without it (§7.4): both download the video from a URL, without binary streaming in Workers.                | [`PULL_FROM_URL` in Inbox](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) and `video_url` on Instagram.                                                                                                                                                                                                       |
| D6  | **Free subdomain `*.workers.dev`.** The Worker serves the MP4s from R2.                                                                                                        | There is no own domain.                                                                                                                                                                                                                                                                                                                      |
| D7  | **If the cloud fails, the PC publishes** with the same code and the same lease.                                                                                                | Germán's decision. See §7.4.                                                                                                                                                                                                                                                                                                                 |
| D8  | **GSAP forbidden.** Animation with CSS, WAAPI, Anime.js (MIT) and lottie-web (MIT).                                                                                            | Its [license](https://gsap.com/community/standard-license/) is not MIT/Apache/BSD. Possible exception through the process in [SECURITY_AND_COMPLIANCE.md §3.7](SECURITY_AND_COMPLIANCE.md#37-software-and-model-licenses).                                                                                                                   |
| D9  | **The AI label is decided per platform and per criterion**, not by the fact of having used AI.                                                                                 | Germán's decision. See §6.                                                                                                                                                                                                                                                                                                                   |
| D10 | **Spanish first on the four platforms; English only when worthwhile.** No English clipping with Spanish audio.                                                                 | Germán's decision (re-aligned 2026-12-31): reuse winners only where language matches expectations (dubbing required for Mode A EN).                                                                                                                                                                                                          |
| D11 | **Recorded voiceovers first in v1, plus a local voice-cloning spike.** ZONOS3-Mini stays only as a provisional fallback/draft engine.                                          | Germán's decision (2026-12-31): ZONOS3-Mini catalogue voices sound robotic and lack documented origin/permission.                                                                                                                                                                                                                            |
| D12 | **Native Windows first.** WSL2 only for what does not work on Windows. Docker is not needed in v1.                                                                             | FFmpeg, NVENC, Playwright and the agents already work on Windows. With 16 GB of RAM and 60 GB free, Docker takes resources away.                                                                                                                                                                                                             |

### Corrections to the report

| The report proposes                      | Here                                        | Reason                                                                                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kokoro-onnx` as fallback TTS            | Forbidden                                   | Version 0.7.0 depends on `phonemizer` (GPL-3.0) and `espeakng-loader`.                                                                                                                                    |
| Adapting `reframe_v2.py` from OpenShorts | Only as a reference for ideas               | Its `requirements.txt` installs `ultralytics` (YOLO), which is AGPL-3.0. The `cloud/` folder has another license.                                                                                         |
| `sns-auto-uploader` as an MIT reference  | Discarded                                   | We have not found a `LICENSE` file in the repository.                                                                                                                                                     |
| `pycaps` for captions                    | Out of v1                                   | HyperFrames already renders captions with CSS, and maintaining two engines duplicates work. If it is taken up again: install from GitHub by SHA, because the `pycaps` on PyPI is **a different package**. |
| WhisperX                                 | `faster-whisper` 1.2.1                      | It is already installed on the PC and returns timings per word. Needs `av<19`.                                                                                                                            |
| PySceneDetect and OpenCV                 | FFmpeg's scene filter and `onnxruntime`     | PySceneDetect needs OpenCV, whose PyPI package bundles the FFmpeg libraries (LGPL). `onnxruntime` already comes with faster-whisper.                                                                      |
| LR-ASD from day one                      | Conditional task (S2-08)                    | It only helps with several speakers. The channel's recordings are of one person with screen and camera.                                                                                                   |
| One-pass loudnorm, H.264 level 4.1       | Two passes, level 4.2, without _edit lists_ | Instagram [requires MP4 without _edit lists_](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media) and 1080×1920 at 60 fps exceeds level 4.1.             |
| Docker for HyperFrames                   | Local render                                | D12.                                                                                                                                                                                                      |
| Wan 2.2, MuseTalk                        | Out of v1                                   | They do not fit in 4 GB of VRAM.                                                                                                                                                                          |

### Reference hardware

Windows 11 Home, Ryzen 5 7535HS (6 cores), 16 GB of RAM, RTX 3050 Laptop with **4 GB of VRAM**, 60 GB free on disk. Two invariants follow:

- **One heavy job at a time** (ASR, TTS, music or render), with a single-process lock.
- **40 GB cap** for `workspace/` and models. `vs doctor` warns from 32 GB and the heavy commands refuse to start with less than 10 GB free on disk.

## 2. The four planes

```mermaid
flowchart LR
  G[Germán] --> A[Agent: Claude Code / Antigravity / Codex]
  A -->|proposes JSON| V[vs CLI: validates and runs]
  V --> F[Local factory: ASR, TTS, HyperFrames, FFmpeg, QA]
  F --> H[Review: batch_compare.html + FrameJam]
  H -->|pins| A
  H -->|approval| P[Publisher]
  P --> YT[YouTube: from the PC]
  P --> C[Cloudflare: Worker + D1 + R2]
  C --> IG[Instagram]
  C --> TT[TikTok Inbox]
  P --> M[X: Germán's browser]
```

1. **Direction.** The agent writes JSON and runs `vs`. It never calls FFmpeg, the social APIs or the database directly. `vs` does not invoke LLMs: it is deterministic. That way there are no automated subscription sessions outside a session of yours.
2. **Local factory.** Turns a valid `VariantManifest` into an MP4 and a `QAReport`.
3. **Human review.** Three variants, pins and approval.
4. **Publishing.** A single TypeScript package, `packages/publisher`, which runs in the Worker and on the PC.

### Where each piece of data lives

| Database                                                 | Tables                                                   | Who writes                             |
| -------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------- |
| Local SQLite (`workspace/studio.db`)                     | `profiles`, `campaigns`, `content_batches`, `variants`   | `vs`                                   |
| `workspace/publish.db` or, once connected, Cloudflare D1 | `social_accounts`, `publish_jobs`, `analytics_snapshots` | `vs` (when queueing) and the publisher |

**Cloudflare is optional.** Until `vs cloud connect`, the accounts and the queue live in `workspace/publish.db`, with the same migrations, and the PC publishes everything while it is on. Connecting moves both tables to D1 and sets the local file aside, so there is never a second queue that could publish again.

Each table has a single owner and is not replicated. `publish_jobs.variant_id` points to the local database without a foreign key; the payload is self-sufficient, so the Worker never needs the local database.

## 3. Flows

What each flow is for and their order are in [PRODUCT.md](PRODUCT.md). Everything after the manifest (render, QA, review, localization, publishing) is shared, and a flow only adds what the others cannot give it.

| Flow          | Starts from                                      | Mode              | Status / section                           |
| ------------- | ------------------------------------------------ | ----------------- | ------------------------------------------ |
| **Campaigns** | An app, a website or a product                   | B · `zero_source` | Code ready · §3.2                          |
| **Stories**   | A script with a cast of 3D (or planned 2D) chars | C · `story`       | 3D ready; 2D planned · §3.6                |
| **Clipping**  | A long video, his or a creator's                 | A · `source_clip` | Code ready; more automation planned · §3.1 |

Each flow has its own `profile`, with its accounts, voice and style. While English has no accounts (or `derived_locales` excludes `en`), §3.5 generates no English versions.

### 3.1 Clipping · Mode A · `source_clip`

1. `vs ingest <path|url> --rights own|licensed|permission`. Without `--rights` there is no ingest. A local path is read in read-only mode and is not copied, so moving or editing the original forces another ingest. A URL is downloaded once with `yt-dlp`. Everything is stored in `workspace/sources/<sha256>`.
2. `faster-whisper` times every word. Videos over 30 min: 1200 s chunks with 60 s of overlap, joined at the longest pause of the overlap, where a small timing difference cannot repeat or lose a word. Whisper `small` skips whole sentences of long recordings (5 of 111 in the test) and stretches words back over pauses. Silero, which comes with faster-whisper, says where there is a voice: any stretch of more than 1.5 s without words is transcribed again, and no word starts before its voice. **Measured** on the PC with a clean synthetic voice; with noise or several people the threshold may need another value.
3. FFmpeg marks the shot changes. YuNet (MIT) locates the faces at 2 fps, on `onnxruntime`.
4. The agent reads **only the transcript**, in the `outline-N.json` files: one line per sentence with its time, up to 40 KB per file. It proposes three sections with different angles. If a cut is ambiguous, it requests `vs sheet <sha256> --at 12.5` (or `--in` and `--out` for a whole section), which returns a PNG contact sheet.
5. `vs render` cuts, reframes and adds captions.

Layouts (`layout`): `face_track`, `split_v` (two stacked areas), `screen_over_cam` (screen on top, camera below) and `blur_fit`. `crops` gives the area of each part, in pixels of the original: first the screen or upper part, then the camera. In `face_track` a single area limits where the face is looked for. A dual 3840×1080 recording always needs them: detection does not tell the screen from the camera.

The captions of a clip are photographed from the same templates with transparency and FFmpeg places them over the video. Rendering the whole clip in the browser would take several minutes per variant. They go at the bottom of the safe area, except in `split_v` and `screen_over_cam`, where they go over the seam: at the bottom they would cover the eyes.

A cut that splits a word stops `vs render` before rendering and says which seconds are valid: the approved duration is never changed silently.

**Retention editing (S2-09).** A clip that is only cut and captioned is not the goal: the edit must hold attention and add something. The agent proposes the edits from the transcript and `vs` applies them: long pauses removed (`cuts`), zooms on the key sentence (`zooms`: `punch`, slow `push` or `hit`, with a shake and a flash), figures and emojis that jump in when they are spoken (`popups`), highlighted words (`key_words`), sound effects (`sfx`) and a hook title for the first 3 s (`hook_title`). The times of `cuts`, `zooms`, `inserts` and `popups` are seconds of the source, like `in_sec`, so they come straight from the transcript; those of `sfx` count from the start of the finished scene. `vs pauses <sha256> --in 10 --out 40` lists the pauses of a section, taken from the voice detector and the level of the sound, not from the gaps between words, because Whisper misses some words and stretches others. With loud music or several voices there may be none. `inserts` fill the screen for 1 to 3 s with an image, a figure or a bar chart while the voice and the captions go on; behind a figure or a chart the video continues, out of focus. A chart looks like a fact, so every number in it must be in the caption, which is what is said. Each fast zoom, insert and popup brings its own sound, so `sfx` is only for the rest. Germán wants many effects (2026-12-30), but `hit` loses its force if it is used more than two or three times in a clip. Only `face_track` can zoom: in the stacked layouts it would cut across the seam. More than 4 s without a visual change is a QA warning, not a failure. The pace is the one in §8.3. The criterion is views, so until there are metrics (v2) the starting point is zooms, animated captions and sound effects. Gameplay below the video is an option of the brief, off by default.

**Where the videos come from.** Mainly long videos and streams by popular creators, and also Germán's own. The clips of his current channel stay out: that channel has its own workflow. Three rules follow from using someone else's video:

- **A basis for each source.** `--rights licensed` or `permission` with a note that can be checked: the creator's clipping programme or their written permission. That a video is public, or that the platform has a clip button, is not a basis. The permission only covers what belongs to the creator, so a section with third-party music or someone else's broadcast is avoided.
- **Permission is not enough to monetize.** YouTube applies its [reused content rule](https://support.google.com/youtube/answer/1311392?hl=en) even with the author's permission and asks for a meaningful difference, such as commentary or substantive editing. Instagram [stops recommending accounts](https://creators.instagram.com/blog/rewarding-original-creators-on-instagram) that mostly repost, and does not count borders, subtitles or a credit. So with `rights` other than `own`, each clip adds context that is not in the original: a card or a voiceover.
- **Isolated accounts.** With three active copyright strikes YouTube can [terminate the channel and those linked to it](https://support.google.com/youtube/answer/2814000?hl=en). The clipping channel uses a Google account separate from the one of Germán's current channel. That reduces the risk; it does not remove it.

### 3.2 Campaigns · Mode B · `zero_source`

1. `vs inspect <repo|url>` extracts facts with deterministic code to `product_facts.json`: name, description, colours, fonts, screenshots and visible texts. Everything is marked as untrusted. The texts are the ones a person would see: Chrome opens the README and the HTML without scripts or network and discards what the CSS hides. What looks like an order to an agent, a credential or an email is not copied: only its file and the count remain in `dropped`, and the agent must tell Germán. An app that builds its texts with JavaScript only contributes its README and metadata; for that case, `vs inspect <url>` opens it running.
2. `vs capture <flow> --brief <json>` follows a journey of up to 16 steps with Playwright at 390×844 with `deviceScaleFactor: 3`, only on URLs allowed in the brief and with demo data. It takes photos, not video: they stay sharp when zooming in, always render the same and adapt to the voice. `app_mockup` draws the finger, the zoom and the change of screen, so the app's own transitions are not seen. `capture.json` holds the `media_assets` and the `taps` of each theme, ready to copy into the scene. The agent adds `cues`, the phrase of the caption that goes with each tap, so that the screen changes when the voice says it, and can add `focus`, the point of the last photo where the camera ends. If the app loads its data after opening, a `wait` step says which element to wait for; without it, the photo could show the loading screen.
3. The agent chooses an archetype and writes three manifests. Each claim about the product must cite an entry in `allowed_claims`.
4. TTS, music from the local bank, CC0 SFX and render.

**General advertising (S2-10)** is the same flow without an app to open: `product.kind = "topic"`, with images supplied by Germán (in `workspace/images`) or stock. The rule about claims does not relax: any brief that sells something needs `allowed_claims`, not only `app_promo`. A brief sells unless it says `sells: false`, which only a topic can. Two templates serve it: `broll_kinetic`, large text over photos, and `comparison`, two columns whose rows appear when they are spoken. A table looks like a fact, so its figures must be in the caption, as in the inserts of a clip.

**Stock photos** come from [Openverse](https://openverse.org), and only those with a CC0 license. Pexels and Pixabay, which the plan named, need an account and a key, and their licenses are not on our list; Openverse needs neither for low use and gives up to [20 results per search](https://make.wordpress.org/openverse/2022/06/17/mitigating-out-of-terms-api-usage/). Without an account it allows 10 searches a day (seen in its answers on 2026-12-31). `vs stock search` only asks for tall photos and keeps each search for 24 h, and `vs stock add` stores the photo with its license, without which QA fails. The size is measured in the file, because StockSnap and rawpixel give a smaller copy than Openverse announces. CC0 only covers the rights of the photographer: a recognizable person or a brand in the photo keeps theirs, so the agent avoids both. The license is the one that Openverse declares, and it can be wrong. An app that needs to sign in also enters this way, with screenshots supplied by Germán.

### 3.3 Minimum difference between variants

The three variants of a batch must differ in `hook_strategy`, and at least two must differ in `visual_archetype` (Mode B) or in the source section (Mode A). In Mode C at least two must differ in the plot, not only in the wording. `vs batch validate` checks it. Two stories have the same plot when both the premise and the ending share half of their words, the same measure as with the approved ones (§3.6).

A label is easy to change, so the first sentence (or the hook title of a clip) must differ too. Two sections are different when they share less than half of the shorter one. Whether the archetype matches what is seen is not measured: the skill asks for it and the reviewer sees it.

### 3.4 Review

Target workflow (re-aligned 2026-12-31): propose three **ideas/scripts or fast drafts** first so Germán picks the winner before spending full render time, voice and QA on all three variants (with an optional second render for side-by-side comparison). `vs batch render <batch> --only <slots>` and `vs batch finish <batch> --only <slots>` let a batch render and review only the chosen slot(s) while still validating all three distinct concepts.

1. `vs review <batch>` checks that each MP4 is still the one that passed QA, generates `batch_compare.html` (three columns, no server or external resources) and returns the paths of the MP4s.
2. The agent opens each variant with `open_review({ title, videoPath })` and waits with `wait_for_feedback({ reviewId })`. That call returns `pending` after ~50 s; it is repeated up to 12 times and then stops.
3. The agent translates the pins into a `ReviewPatch`. A comment it cannot translate goes to `unresolved` and it asks you; it does not make it up.
4. `vs patch` applies the patch, renders only the affected scenes, joins again and runs the full QA. If it fails, the reviewed version stays. Then, `add_version({ reviewId, videoPath, note })`.
5. `vs approve <variant>` asks for your confirmation (§3.1 of `SECURITY_AND_COMPLIANCE.md`).

### 3.5 Localization into English

When the winner is approved and English is worthwhile for that flow (`derived_locales` includes `en` and there is an active `en` account), `vs localize <variant> <json>` creates a derived variant. Without the JSON, it prints the path of each text; the agent returns them in English. Only texts and voices can change: the picture stays the approved one. `vs` rejects it if any text that is seen or heard is missing.

| Source | What changes in the English version                                                                                                                                        |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mode B | On-screen texts, English voice and copy. The duration of each scene is recalculated with the new audio.                                                                    |
| Mode C | One English voice per character. **Current limitation:** `narrate.ts` only configures one English voice (`VOICES.en`), so multi-speaker stories need a second voice first. |
| Mode A | **Held until dubbing exists** (re-aligned 2026-12-31). Do not ship English captions over Spanish audio.                                                                    |

The derived version goes through the full QA and is a `winner` without another approval, as Germán asked; queueing it still asks him, like any `vs publish`. It is only generated if there is an active account with `locale = 'en'`, so as not to spend quota on something unpublishable. `--hold` keeps it waiting if you want to see it first, and then `vs approve` closes it. The same MP4 is never uploaded to two accounts on the same platform.

### 3.6 Stories · Mode C · `story`

Sample: `vs render tests/fixtures/manifests/story-es.json`.

1. The agent writes a script from a premise and the tone set in the brief: a cast, a place and lines of dialogue or narration. Each line is one scene of the manifest, so it has one voice and one camera and can be corrected without touching the others. It says who speaks, what they do and what the camera shows. A speaker who is not in the shot is a narrator.
2. Each character has its own voice, never shared with another in the same video, and a fixed model and personality in a **cast** that is reused between videos. Recurring characters are what turns loose videos into a series.
3. The scenes are drawn with [Three.js](https://github.com/mrdoob/three.js) (MIT) inside a HyperFrames template. HyperFrames [asks for each frame by its time](https://hyperframes.heygen.com/concepts/frame-adapters) through the `hf-seek` event, so the animation is calculated from the time and never from a clock.
4. The agent marks the **beats** of each line: a phrase of the caption and what happens when it is spoken. The camera jumps closer to whoever speaks (`punch`, or `hit` with a shake and a flash), a figure or an emoji jumps in, or both. They use the same effects and sounds as the clips (§3.1). Without one more than 4 s pass without a change and QA warns; `hit` loses its force above two or three per video.
5. The rest is the common path: voice, captions, music, QA and review.

**3D scenes render with the GPU if there is one.** On the reference PC it takes about 3 s per second of video, against 23 without it ([S2-11](spikes/S2-11-3d-characters.md)). The frames repeat exactly on the same machine, but not between a machine with a GPU and one without.

**Why 3D in the browser and not generated video.** Video models do not fit in 4 GB of VRAM, paid ones are ruled out by D1 and a character changes from one shot to the next. With models the character is always the same, a line can be corrected without redoing the rest and it costs nothing. In exchange, only the actions in the animation library exist.

**Characters are invented, and their look is interchangeable.** A **style** groups models, sets, palette and light. The script and the cast do not know which one is used, so the same story can be drawn in another style if Germán asks for it. The brief can fix the style; if it does not, each variant of the batch chooses its own. That is why the cast describes looks in neutral terms (height, hair, outfit, colours) and each style decides proportions, material, outline and light. A new style, set or prop is a new file or entry in `compositions/story_3d`, without touching the stories already written.

**The camera is placed from the heads, not by hand.** The captions take a strip at the top of the safe area, and each framing leaves the faces between that strip and the app buttons, whatever the height or the hairstyle. In a close-up the captions may cover hair, never the face. Optional `camera.move` (`track_back`, `whip_pan`, `orbit_180`, `split`) adds dynamic parallax or a dual-camera vertical split screen without changing the default `static` framing. Styles (`soft_blocks`, `ink_toon`, `cinema_3d`), sets (`kitchen`, `street`, `sunset_street`, whose avenue tiles scroll smoothly during `track_back` or `walk_forward`), holographic/tossed prop motions (`float`, `toss`), and beat popup tones (`yellow`, `red`, `blue`) stay reusable across stories.

**Imitation and parody are allowed; copying the brand is not.** A style may recall a known aesthetic, and a story may parody a brand with an altered name. What it never uses is the real name, the logo, the original characters or models exported from another product. Example: the [Roblox guidelines](https://en.help.roblox.com/hc/articles/115001708126) do not allow its name, logo or classic avatars in commercial content without a license agreement. A parody can still receive a claim, so the agent points out the ones that resemble the original too closely and Germán decides. This is not legal advice.

**Limits set by the platforms:**

- **Repetition.** YouTube [does not monetize](https://support.google.com/youtube/answer/1311392?hl=en) templated storylines, nor characters "put in the same situation over and over again with the same outcome". `vs render` compares the premise and the ending of a new story with those of the approved ones and refuses it if both repeat, even reworded. It compares words in common, so a paraphrase with none in common gets through: the reviewer is the last filter. A series with a different plot in each video is allowed.
- **Distress as bait.** Since July 2026 it [removes from its partner programme](https://techcrunch.com/2026/07/20/youtube-clarifies-policies-around-ai-slop-and-upsetting-videos/) channels dedicated to upsetting or manipulating the viewer, with or without AI. Drama is fine; animals or children suffering to win views are not.
- **Children.** Cartoon characters and stories are among the [factors that make a video "made for kids"](https://support.google.com/youtube/answer/9528076?hl=en-GB), although none decides on its own. The contract sets `made_for_kids` to `false`, so stories are written for a general audience. A story really aimed at children cannot be published without changing that field first.
- **AI label.** The current table (§6) already covers it: unrealistic animation with a generic voice is labelled on Instagram and TikTok, not on YouTube.

## 4. Contracts

The source is Zod. `S1-02` generates the JSON Schemas that Python validates with. The rules that cross fields only exist in Zod, so **every JSON goes through `vs` before reaching Python**.

| Contract          | File                                                   | What is not evident                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CampaignBrief`   | [`brief.ts`](../packages/contracts/src/brief.ts)       | A promotion requires `allowed_claims`: that is what stops the agent from inventing advantages of a product.                                                                            |
| `VariantManifest` | [`manifest.ts`](../packages/contracts/src/manifest.ts) | `clip` scenes keep their original audio and therefore carry `tts_spoken_text: null`. In the rest, the spoken text does not allow digits, because voice models fail when reading dates. |
| `QAReport`        | [`qa.ts`](../packages/contracts/src/qa.ts)             | The 22 checks must be present. A check that has not run is an invalid report, not a pass.                                                                                              |
| `ReviewPatch`     | [`patch.ts`](../packages/contracts/src/patch.ts)       | Closed list of editable fields. A comment can never change the AI label, the identifiers or the volume.                                                                                |
| `PublishJob`      | [`publish.ts`](../packages/contracts/src/publish.ts)   | The payload is self-sufficient. The idempotency key does not include the time: rescheduling does not allow publishing twice.                                                           |

## 5. Databases

Migrations in [`packages/contracts/migrations`](../packages/contracts/migrations), one folder per database. Dates are ISO-8601 text in UTC and JSON is validated with Zod before writing. A version of a variant is never overwritten: the next one is inserted, so that v2 can also learn from what was discarded.

## 6. AI labelling

The **facts** (`ai_facts`) are always recorded and `decideDisclosure` infers the label for each platform. You can add a label by hand; the contract prevents removing a required one.

| Fact                                | YouTube | Instagram | TikTok  |  X  | EU visible notice |
| ----------------------------------- | :-----: | :-------: | :-----: | :-: | :---------------: |
| Script, titles or copy              |    –    |     –     |    –    |  –  |         –         |
| Unrealistic graphics or animation   |    –    |     –     |    –    |  –  |         –         |
| Instrumental background music       |    –    |     –     |    –    |  –  |         –         |
| Generated music as the main focus   |   Yes   |     –     |    –    |  –  |         –         |
| Song with a generated voice         |    –    |    Yes    |   Yes   |  –  |         –         |
| **Generic TTS voiceover**           |    –    |  **Yes**  | **Yes** |  –  |         –         |
| Clone of your own voice             |    –    |    Yes    |   Yes   |  –  |        Yes        |
| Realistic scene that never happened |   Yes   |    Yes    |   Yes   | Yes |        Yes        |
| Altered real event or place         |   Yes   |    Yes    |   Yes   | Yes |        Yes        |
| Altered real person                 |   Yes   |    Yes    |   Yes   | Yes |        Yes        |

Where each column comes from:

- **[YouTube](https://support.google.com/youtube/answer/14328491?hl=en):** asks to declare manipulated real people, altered events or places, realistic scenes that never happened, and music as the main focus. It exempts scripts, titles, captions, unrealistic animation and the clone of one's own voice. **It does not mention generic TTS voiceover**; we leave it unlabelled because it fits none of the cases.
- **[Instagram](https://help.instagram.com/761121959519495):** asks to label photorealistic video or realistic-sounding audio, and gives as an example a reel with "a realistic AI voiceover".
- **[TikTok](https://support.tiktok.com/en/using-tiktok/creating-videos/ai-generated-content):** asks to label all AI content with realistic images, audio or video.
- **X:** we have not found a general rule. The requirement we located affects [videos of armed conflicts](https://www.engadget.com/social-media/x-to-require-ai-labels-on-armed-conflict-videos-from-paid-creators-citing-times-of-war-183631400.html). We apply a prudent criterion.
- **[AI Act, art. 50(4)](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50):** requires a notice for _deepfakes_, which according to the [Commission](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act) resemble something existing and would pass as authentic. We interpret that a generic voice is not one; the Commission does not clarify it expressly. This is not legal advice.

The music rows for Instagram and TikTok are also our interpretation. The criteria are reviewed every quarter (recurring task in `IMPLEMENTATION_PLAN.md`).

| Platform     | How it is applied                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| YouTube      | `status.containsSyntheticMedia` = `disclosure.youtube`                                                                                                                                                                   |
| Instagram    | `is_ai_generated` = `disclosure.instagram` when creating the container ([available since June 2026](https://developers.facebook.com/documentation/instagram-platform/changelog))                                         |
| TikTok Inbox | The [endpoint reference](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) does not include `is_aigc`. The publishing notice asks you to turn on "AI-generated content" in **More options**. |
| X            | Checkbox in the assisted publishing list.                                                                                                                                                                                |
| EU notice    | Text visible in the video from the first second, in addition to the native label.                                                                                                                                        |

## 7. State machines

The transitions are in [`states.ts`](../packages/contracts/src/states.ts) as data. Any other throws an error. Only the conditions the table does not express are explained here.

### 7.1 Batches and variants

- `generating → in_review`: `vs batch finish`, with the selected variants (`--only`, default all three) in `ready_review` whose manifests have not changed since they were rendered.
- While the batch is `generating`, a variant is corrected in its own row and keeps version 1, also if it had already passed QA: nobody has reviewed it yet. Versions start with the review.
- The third QA failure of the batch, adding up its three variants, stops it: `vs` renders nothing more in it and the agent tells you. An error before the QA, such as a narration that does not fit, does not count.
- `in_review → approved`: the winner moves to `winner` and the others to `rejected` in the same transaction.
- `ready_review → superseded`: applying a patch inserts version N+1. Versions are not overwritten.
- `draft → winner` is only valid for a derived version with its original in `winner` and QA passed. `vs` checks that condition; the transition table cannot express it.

### 7.2 Publishing jobs

| Platform  | Path                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| YouTube   | `queued → preparing` (opens the resumable upload and stores the session) `→ processing` (uploads) `→ published` (uploaded as private with `publishAt`) |
| Instagram | `queued → preparing` (creates the container 20 min before) `→ processing` (waits for `FINISHED`) `→ publishing` (at the exact time) `→ published`      |
| TikTok    | `queued → preparing → processing → inbox_sent`. Moves to `published` with `vs publish done <job>`                                                      |
| X         | `queued → manual_pending → published` with `vs publish done <job> --url …`                                                                             |

On YouTube, `published_at` is the scheduled time: Google makes the video public by itself. If the scheduled time has passed when the upload starts, it is published at once; a job that is more than 24 h late fails, because that moment is gone.

`vs publish cancel` works until the platform has the video, and on Instagram until the last step. `vs publish pause --all` stops every account.

**Claiming a job** is a single SQL statement ([`queue.ts`](../packages/contracts/src/queue.ts)). If it returns no row, another runner has it.

The Worker's cron runs every minute and advances **one step of one job** per run, to respect the 10 ms of CPU of the free plan. [Waiting on the network does not count as CPU](https://developers.cloudflare.com/workers/platform/limits).

### 7.3 Errors

| Class       | Examples                                           | Response                                                                      |
| ----------- | -------------------------------------------------- | ----------------------------------------------------------------------------- |
| `transient` | 429, 5xx, network down before sending              | Retry with `backoffMs`, respecting `Retry-After`. After 6 attempts, `failed`. |
| `auth`      | `invalid_grant`, revoked token                     | Account to `needs_reauth`. Its jobs do not use up attempts and wait.          |
| `permanent` | Video rejected, permission missing                 | `failed` without retry.                                                       |
| `ambiguous` | The publish order was sent and no response arrived | `needs_check`. **Never retried blindly.**                                     |

To leave `needs_check` the platform is queried: the container's `status_code` on Instagram, the status of the `publish_id` on TikTok and the resumable session on YouTube. If it cannot be confirmed, you decide. We prefer an unpublished video to a duplicated one.

Limits checked before claiming: 50 Instagram posts in 24 h (the documentation cites 50 and 100; we use the lower) and 5 pending drafts on TikTok.

### 7.4 Local fallback

`vs publish run` runs the same adapters on the PC, against the local queue or against D1 through its REST API. With `--local` it also takes the jobs of the Worker, once nobody holds their lease. With `--wait` it stays until the queue is empty.

| What fails                          | What happens                                                                                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The Worker                          | The PC changes `executor` to `local` and claims with the same lease. No risk of duplicates.                                                                              |
| R2, or you do not want to enable it | TikTok receives the file from the PC with `FILE_UPLOAD`. Instagram downloads it through a temporary `cloudflared` tunnel, which only serves that video.                  |
| D1                                  | The rotating tokens are not touched and nothing goes out. Whatever cannot wait is posted by hand from `workspace/renders`, and closed with `vs publish done` afterwards. |
| The PC is off                       | Instagram and TikTok continue. YouTube is already scheduled at Google.                                                                                                   |

### 7.5 OAuth tokens

AES-256-GCM encryption with WebCrypto. Format `v1.<iv>.<data>`, with `account_id|field` as authenticated data, so that a token cannot be moved to another row.

**Connecting an account.** There is no OAuth route in the cloud. YouTube and TikTok return to a temporary server on the PC, `http://127.0.0.1:<port>/callback/`, with a single-use `state` and PKCE (TikTok wants the challenge in hexadecimal). Instagram accepts no local address, so its 60-day token is generated in the panel of the Meta app and typed, hidden, into `vs accounts connect`. Secrets are only asked for in a terminal: an agent cannot see them or answer.

Renewal:

1. Obtain `refresh_lease_until` with an update conditional on `token_version`. If there is no row, wait and reread.
2. Call the platform.
3. In **a single statement**: `prev_refresh_token_enc = refresh_token_enc`, new tokens, `token_version + 1`, lease released.
4. If the process dies between 2 and 3, the current token is tried, then the previous one and, if both fail, `needs_reauth`.

| Platform  | When to renew                                                                   | Permissions requested from v1                                                                            |
| --------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| YouTube   | On use. OAuth app in _Production_, because in _Testing_ it expires after 7 days | `youtube.upload`, `youtube.readonly`, `yt-analytics.readonly`                                            |
| Instagram | Less than 14 of the 60 days left                                                | `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_insights`   |
| TikTok    | Less than 2 h left, according to `expires_in`                                   | `user.info.basic`, `video.upload`. v2 will need `video.list` and `user.info.stats`, and connecting again |

### 7.6 Uploading with the browser

This is the resort when there is no free API or its friction is excessive. The agent does it in a session with you, with your Chrome and your signed-in session, following the `/publish` skill. There is no code, bots, proxies or disguised browsers. The job remains `manual_pending` and is closed with `vs publish done`.

| Network            | Used?                     | Reason                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube, Instagram | Not needed                | The official API is free.                                                                                                                                                                                                                                                                                                                             |
| TikTok             | **Yes, if Sandbox fails** | Its [community guidelines](https://www.tiktok.com/community-guidelines/integrity-authenticity/) cite automation to operate accounts in bulk, spread commercial content at high volume, inflate engagement or evade penalties. They do not mention uploading your own video. We have not been able to read its terms of service, so some risk remains. |
| X                  | **Yes, risk accepted**    | Its [rules](https://help.x.com/en/rules-and-policies/x-automation) forbid automating the website without the API and warn of "permanent suspension". Germán accepted it on 2026-12-30. At any warning from X this route stops being used and he publishes by hand.                                                                                    |

Limits: one video at a time, with you present and with your confirmation before pressing publish. If a captcha, a verification or a platform warning appears, the agent stops and leaves it to you. It does not try to solve it.

## 8. Render and audio

### 8.1 Composition

- HyperFrames pinned at `0.10.82`, with `HYPERFRAMES_NO_TELEMETRY=1`. Only `lint`, `check`, `preview`, `snapshot` and `render` are used. `publish`, `share`, `cloud`, `add` and its own TTS and music functions are forbidden: `hyperframes doctor` suggests Kokoro and MusicGen, which are on the blocklist.
- Compositions carry `data-no-timeline` on the root and animate with CSS, WAAPI or Anime.js. **Verified:** such a composition passes `lint` without warnings and renders its 60 frames at 1080×1920.
- The npm package brings copies of GSAP in its `vendor` folder. We do not load them; a test blocks any request or reference to GSAP during the render.
- Rendering is per scene, with a cache keyed by the hash of scene + template + assets + HyperFrames version. A patch therefore only repeats what changes.
- Local fonts with an OFL license, expressly authorized in the license policy. No network requests during the render: HyperFrames downloads on its own the URLs it finds in the project, so the texts travel escaped in `data.js` and the page carries a CSP that only allows its local server.
- Text size is adjusted after the font loads. `window.__hf.buildReady` holds the capture until then.

### 8.2 Safe area

1080×1920 canvas. Top margin 269 px, bottom 672, left 65 and right 120. That leaves a usable area of 895×979 px. The right margin goes up from 65 to 120 px compared with the report because it is the one you already use on your channel.

Every text, logo or piece of data carries `data-safe`. QA measures the box of each `data-safe` element with Playwright every 0.25 s and fails if it leaves the area. Video and backgrounds may fill the whole canvas.

### 8.3 Starting creative rules

They come from what was learned on your channel and can be adjusted per profile: hook spoken and visible at 0–1 s, proof or data between seconds 3 and 8, a visual change every 4 s at most, captions of 3–5 words on two lines and a single call to action.

### 8.4 Voice

- Engine: ZONOS3-Mini with its ggml server on the CPU, only on `127.0.0.1`. Measured on the reference PC: 0.53 s of compute per second of audio, 2 GB of RAM and 2.5% wrong words in Spanish (0.9% in English). The GPU gains little and gets occupied. Installation in [tools/zonos3](../tools/zonos3/README.md).
- Qwen3-TTS 0.6B is discarded: 3.57 s per second of audio with the GPU, with sentences above the 4 s limit, and its dependencies would need license exceptions.
- The voices from ZONOS3-Mini are provisional and **sound robotic to Germán**. `vs say --from <wav> [--lang en]` ingests a short voiceover recorded by Germán (path inside `workspace/` or `assets/`), trims pauses longer than 0.35 s, and caches the cleaned WAV and word timings from the same Whisper worker while evaluating a local voice-cloning model that fits in 4 GB VRAM / CPU. The engine is changed with another `TtsEngine`; a recording comes in as WAV and uses the same transcription to get the timings.
- **Unclear:** the ZONOS3-Mini catalogue does not say who recorded the voices or with what permission.
- The normalizer turns dates, amounts, percentages, acronyms and versions into words in both languages. The contract rejects any digit in `tts_spoken_text`.
- Pauses longer than 0.35 s are cut down to that before the take is transcribed: the model stops for up to 1.5 s after a full stop. The change goes into the cache key, so voices are generated again once and `duration_sec` may have to be shortened.
- Each take is transcribed again and compared with the text. More than 10% different words: another take, up to three. On the third, an error: a voiceover that does not say the script is not published. A name, which is any word with a capital, may be heard with another spelling or in pieces, because Whisper writes brands as it can; the pronunciation of a name is judged by whoever reviews.
- Transcription uses faster-whisper without PyAV, because its package includes x264 and x265 (GPL). The system FFmpeg decodes the audio.

### 8.5 Music and effects

- ACE-Step 1.5 (MIT) only generates the **bank**, never inside a batch. [acestep.cpp](../tools/acestep/README.md) is used with Vulkan, because PyTorch with CUDA includes proprietary libraries. Measured on the reference PC: 21 to 30 s per 60 s track and 2.5 GB of GPU memory.
- **Each user has their own bank**, in `workspace/music` and outside Git, with its own `licenses.json`. There is no backup and CI cannot check the tracks: the QA of each video does.
- **Entering the bank:** the user listens to the tracks and `vs vault add` checks what can be measured: duration, trailing silence, volume and spoken voice.
- **Detecting voice is not fully reliable.** Whisper invents text over music, so only what it hears with confidence counts. It was measured with spoken voice; choirs and humming depend on listening.
- Each asset in `assets/` has its entry in `assets/licenses.json`: origin, license, hash and date. Without an entry, QA fails.
- Original music reduces the risk of Content ID claims, but does not eliminate it.
- _Ducking_ with `sidechaincompress`, 30 ms micro-fades at each cut. Before mixing, the voice is brought to -16 LUFS and the music to -24, and the voice takes about another 10 dB off it. That way the balance does not depend on how each file arrives.
- The manifest sets the duration of each scene. If the voiceover does not fit, `vs render` fails before rendering and says what `duration_sec` each scene needs.
- The captions come from `caption_text` and the transcription only provides the timings. In `captions` and `app_mockup` each word also stands out when it is spoken.
- `vs render` adds the sound of each gesture of `app_mockup`, and of the zoom to `focus`, by itself. They are not in the manifest, because their moment depends on the voice. They come from `assets/sfx`, whose licenses CI checks.

### 8.6 Master

Two passes. The first measures; the second normalizes with those values:

```bash
ffmpeg -i mix.mp4 -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null -

ffmpeg -y -i mix.mp4 \
  -vf "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p" \
  -c:v libx264 -profile:v high -level:v 4.2 -crf 18 -maxrate 14M -bufsize 28M -g 60 -bf 0 -flags +cgop \
  -c:a aac -b:a 128k -ar 48000 -ac 2 \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$I:measured_TP=$TP:measured_LRA=$LRA:measured_thresh=$TH:offset=$OFF:linear=true" \
  -use_editlist 0 -movflags +faststart master.mp4
```

**Verified** with FFmpeg 6.1 and a test signal: -16.0 LUFS, `moov` before `mdat` and zero _edit lists_. Repeated on the PC with FFmpeg 9.1. NVENC is only used for drafts; the master always comes from `libx264`.

`-bf 0` is necessary: without _edit lists_, B-frames delay the video 67 ms behind the audio at 30 fps.

The first frame lasts 21 ms longer, to match the AAC encoder delay that an edit list would hide. That is why a 30 fps master reads as 29.97 fps on short videos; sound and image stay in sync.

### 8.7 QA thresholds

| Check             | Fails if                                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| Format            | Not 1080×1920, H.264 High, `yuv420p`, 48 kHz AAC or 23–60 fps                                         |
| Duration and size | Outside 3–180 s, or ≥ 300 MB                                                                          |
| Container         | `moov` after `mdat`, or there is any `elst`                                                           |
| Loudness          | Outside -16 ± 1 LUFS, or true peak > -1.0 dBTP                                                        |
| Black             | ≥ 0.3 s in a row                                                                                      |
| Frozen            | ≥ 2.5 s, except a scene with `template_vars.allow_static`                                             |
| Silence           | ≥ 1.2 s below -45 dB; warning from 0.7 s                                                              |
| Content           | Element outside the safe area, banned word, unbacked claim, unlicensed asset or inconsistent AI label |

- The banned words and allowed claims come from the brief. Without it, the word check stays at a warning and any cited claim fails.
- Music and effects can only come from `assets/` or from the user's bank. Captures in `workspace/` are covered by the rights declared in the brief.
- A manifest with missing or extra fields generates no report: the command fails and says which ones.

## 9. Cloud Worker

| Route                         | Function                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------- |
| `GET /`, `/privacy`, `/terms` | Public pages the platforms ask for                                                      |
| `GET\|HEAD /m/<token>.mp4`    | Serves the MP4 from R2 with `Range`, without redirects and with `X-Robots-Tag: noindex` |
| `GET /m/tiktok<code>.txt`     | The code with which TikTok verifies the prefix, if it is set                            |
| `scheduled()` every minute    | Advances one step of the queue                                                          |
| `scheduled()` every day       | Renews tokens and deletes from R2 what is already published                             |

There is no public route to queue or read jobs, nor to receive OAuth codes (§7.5). The daily renewal is only for Instagram: the others renew on use. `vs` writes to D1 and R2 with a Cloudflare token limited to those two resources.

**R2 at €0:** the free tier is [10 GB a month](https://developers.cloudflare.com/r2/pricing/), but enabling it [usually requires a card or PayPal](https://dev.to/yeagoo/cloudflare-r2-hands-on-guide-set-up-free-10gb-storage-zero-egress-object-storage-and-325n) and overage is billed. That is why `vs` refuses to upload if the total would exceed 5 GB, the Worker deletes each video 24 h after publishing and the bucket expires everything after 7 days.

## 10. What remains to be verified

Each point has a task that resolves it before building on top.

| Unknown                                                                         | Task  | If it fails                                     |
| ------------------------------------------------------------------------------- | ----- | ----------------------------------------------- |
| ACE-Step in 4 GB                                                                | S1-10 | Generate on CPU at night, or a CC0 bank         |
| Quota cost per batch and the `--agent` bug in `agy` 1.6.4                       | S2-01 | Default agent and roles in the skill            |
| TikTok Sandbox + Inbox + `workers.dev` prefix                                   | S4-01 | `FILE_UPLOAD` from the PC; then, browser (§7.6) |
| Instagram with standard access on own account                                   | S4-06 | Assisted                                        |
| Whether Reels accept `is_ai_generated`: Meta lists it for containers in general | S4-06 | Label it by hand in the app                     |
| 10 ms of Worker CPU                                                             | S4-02 | Move that step to the PC                        |
| Local voice cloning that fits in 4 GB VRAM / CPU with permissive license        | Spike | Stay on recorded WAV voiceovers                 |
| Exact `agy` settings key/file location for `useG1Credits`                       | S2-02 | `vs doctor` warns when it cannot verify it      |
