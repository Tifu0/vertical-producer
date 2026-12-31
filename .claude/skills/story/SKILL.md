---

name: story
description: Make a batch of three different vertical stories in Spanish with 3D characters, from a premise. Use when Germán asks for a story, a sketch, characters or an episode.
---

# Three stories from a premise

Talk to Germán in Spanish. The rules of the flow are in `docs/specs.md` §3.6 and §3.3. If this skill and `vs` disagree, `vs` is right.

There is no fixed theme, cast, tone or look: they come from what Germán asks for this time. The pizza story (`tests/fixtures/manifests/story-es.json`) shows the level of energy he likes. It is a reference, not a mould: do not copy its plot, its jokes, its characters or its structure.

## 1. Brief

1. Write it to `workspace/briefs/<name>.json`, starting from [brief.example.json](brief.example.json). If Germán gives no premise, propose three in one line each and let him choose.
2. `story.style` stays `null` unless he asks for one look. With `null`, each variant chooses.
3. `pnpm vs batch start <brief>`. It checks the quota and prints the batch and the three files to write. If there is no quota, tell Germán and stop.

## 2. Three different plots

Write the three plots in two sentences each before any manifest: what happens and how it ends.

- **Different stories, not versions:** aim for three endings, although `vs` only demands two. Vary also the hook, who has the upper hand, the place and, with an open style, the look. Each needs its own `hook_strategy` and first sentence.
- **First line:** the conflict, in under 3 s. No greetings or introductions.
- **Every line** adds a problem, a lie or a joke. If it can be removed, remove it. The ending changes how the beginning is understood.
- **Series:** if Germán wants the characters again, copy their entry of `cast` unchanged from the earlier manifest and give them a new plot.
- **Parody:** altered names are fine. Never the real name, logo or characters. Tell Germán if one still looks too close and let him decide.
- **Never** animals or children suffering to win views, nor a story aimed at children. Characters who flirt, live together or threaten each other as a joke are adults, and look like it.

## 3. Write the three manifests

Start from [variant.example.json](variant.example.json). For anything it does not show, search `packages/contracts/src/story.ts` instead of reading the generated JSON Schema.

- **Scene:** one line of dialogue, one voice, one camera. From 1.5 to 5 s each. As a guide, 11 to 13 lines last 30 to 35 s and the pizza story 44 s; for more, add plot, not pauses.
- **What exists:** sets in `compositions/story_3d/sets`, styles in `compositions/story_3d/styles`; actions, moods, props, hair and outfits in `story.ts`. If the best idea needs something that is not there, write the story with what there is and tell Germán what is missing. Adding it is code, with its own PR.
- **Voices:** the current engine has two in Spanish, the ones in the example, and two characters cannot share one. So two speak at most, narrator included; the others can act without a line. A narrator has `look: null` and is not among the `actors`.
- **Voice text:** `tts_spoken_text` has no digits or symbols; `pnpm vs say --dry-run "<caption>"` returns it. If the check of the voice rejects a line several times, it is usually a name that the transcription spells in another way ("Toni", "Tony"): change it only in `tts_spoken_text`.
- **Props:** a prop exists only in the scenes that name it. Repeat it in every scene where it should still be in the hand, above all if somebody asks for it.
- **Beats:** at least one per line, on the word that carries the joke, and never more than 4 s without one. At most 3 `hit` in the whole video. An emoji adds something the line does not say or makes it land; not the same one twice in a row, nor the object already in the hand. Look at what it draws: 📅 shows a date in English, and 👉 points right, away from whoever stands on the left. Keep two zooms of one line at least 1 s apart: closer, the jump back looks like a bounce.
- **Camera:** alternate framings. `close_up` for reactions and lies, `medium` for two people talking, `wide` for arriving, leaving or changing place.
- **Acting:** the mood of whoever listens matters as much as that of whoever speaks. `falls` brings a prop out of a character's hair: use it once.
- **Music:** `pnpm vs vault list --mood <mood>` lists the tracks. Give each variant a different one, with `music_ducking`, and add `background_music` to `ai_facts`.
- **Copy:** a different text for each platform, without links on X and without telling the ending.
- **AI label:** write the facts in `ai_facts`; `vs` says which labels they require.

## 4. Check, render and look

1. `pnpm vs batch validate <batch>` until it has no problems. It is free: fix the JSON, never the contract.
2. `pnpm vs batch render <batch>`, only with 4 GB of memory free on the PC. The voices come first, and if one does not fit nothing is drawn: it says the `duration_sec` that each scene needs. Change it there and repeat: the voices already made are kept. Leave 0.35 to 0.5 s after each voice, not more. After three QA failures the batch stops: explain to Germán what fails and do not open another one to get around it.
3. Look at the contact sheet of each variant, `workspace/renders/<variant_id>/v1/master.mp4.sheet.jpg`. A covered face, a weak start or two variants that look the same are fixed by editing the manifest and rendering again.
4. `pnpm vs batch finish <batch>`. It records the quota used and closes the variants to changes.

## 5. Hand over

Tell Germán, in a few lines: the path of each MP4, its plot in one sentence, its duration, the QA warnings and which one you would choose and why. Do not approve or publish.
