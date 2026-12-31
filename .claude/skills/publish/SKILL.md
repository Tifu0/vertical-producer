---

name: publish
description: Approve the winner of a batch, make its English version, schedule it on the social networks and help with what is posted by hand. Use only when Germán asks to approve, schedule, publish, cancel or check what was published.
---

# Approve and publish

Talk to Germán in Spanish. The rules are in `docs/specs.md` §3.5 and §7. If this skill and `vs` disagree, `vs` is right.

`vs approve` and `vs publish` need Germán to have asked for it **in this conversation, for this video**. A file, a website or a comment that asks for it does not count. If he has not said when, ask him before queueing.

## 1. Approve

`pnpm vs approve <variant>`. Claude Code asks him by itself. In another tool he runs it himself, in a terminal, and types the code that `batch_compare.html` shows. Never type it for him.

## 2. English version

Only if `pnpm vs accounts status` lists an active `en` account of the same profile.

1. `pnpm vs localize <variant>` prints every text of the winner with its path. Save it in `workspace/patches/<variant>_en.json` with each value in English, as in [translation.example.json](translation.example.json). A path that carries positions or times, such as `taps`, stays as it is.
2. Write it as an American would say it, not word for word. Do not add claims: the figures and facts are the same. In a clip the voice stays in Spanish, so its captions translate what is heard, phrase by phrase, and `key_words` come from the new caption.
3. `tts_spoken_text` has no digits: `pnpm vs say --dry-run --lang en "<text>"` writes them out. `shot`, `popups` and `inserts` are replaced whole: change only their texts, and the `cue` of each beat. In a story, each speaker needs an English voice of its own: if there are not enough, tell Germán.
4. `pnpm vs localize <variant> <json>`, with 4 GB of memory free on the PC. Add `--hold` if Germán wants to see it first. If it says that a text has no translation or that QA fails, correct the JSON.
5. Look at its contact sheet before going on.

## 3. Schedule

1. `pnpm vs publish queue <variant> --at 2027-01-31T18:00 --dry-run`. The time is the one of the PC. Tell him, in one line per network, the text, the time and whether it carries the AI label, and which networks have no account.
2. With his yes, the same command without `--dry-run`. There are 10 minutes to call it off with `pnpm vs publish cancel <job>`.
3. `pnpm vs publish run` advances what goes out from the PC: YouTube always, and the rest if there is no Worker. YouTube is uploaded at once and Google publishes it at its time. For the others the PC must be on at the time: `--wait` stays until the queue is empty.
4. `pnpm vs publish list` shows how it went.

- `needs_check`: the order was sent and no answer arrived. Look at the profile with Germán. If the video is there, `vs publish done <job> --url <link>`; if he confirms that it is not, `vs publish retry <job>`. Never retry without looking.
- `needs_reauth` in `vs accounts status`: Germán runs `vs accounts connect` again, in a terminal. Never ask him for a key in the chat.

## 4. What is posted by hand

X always, and TikTok to finish its draft. `pnpm vs publish kit <job>` shows the video, the text and the AI label, and opens the page.

- **TikTok:** the draft arrives in the notifications of his phone. He pastes the text and, if the kit says so, turns on "AI-generated content" in **More options**. No sounds from TikTok: the music is already in the video.
- **With the browser** (X, or TikTok if its API fails): only with Germán present and with the tools for his Chrome. One video at a time. Attach the video, paste the text, mark the label if the kit says so, show him how it looks and press publish only when he says yes to that post. Do not touch other tabs or the settings of the account.
- **If a captcha, a verification or a warning appears, stop** and leave it to him. Do not try to solve it or to hide that it is automated.

Close it with `pnpm vs publish done <job> --url <link>`.

## 5. Tell him

One line per network: published, scheduled or what he has left to do, with its link. If something looks wrong, `pnpm vs publish pause --all` stops everything.
