# Product principles · Vertical Studio

What the project is for and what wins when two options conflict. Confirmed by Germán on 2026-12-30 and re-aligned after the 2026-12-31 audit. How each flow works is in [specs.md §3](specs.md#3-flows).

## Who it is for

Germán, working alone with one laptop and his AI subscriptions. His only manual work is to ask for a batch by category, review and approve.

## Value

Comfortable, high-quality vertical video generation at €0 extra cost across three categories:

| Flow          | What it must achieve                                              |
| ------------- | ----------------------------------------------------------------- |
| **Campaigns** | Bring users to his apps and websites                              |
| **Stories**   | Monetize its accounts with high-energy 3D or 2D AI stories        |
| **Clipping**  | Monetize its accounts with automated clipping of long videos      |

## Trade-offs

- **Ideas and drafts first, fewer final renders.** Review three pitches/scripts (or fast drafts) before spending full render time, voice and QA on the chosen variant (plus an alternative if comparing). Some weeks will have few videos. YouTube does not monetize what looks mass-produced.
- **Views decide the style**, not personal taste. Until there are metrics (v2), start from what [specs.md](specs.md#31-clipping--mode-a--source_clip) sets for each flow.
- **One channel per flow, one codebase.** Audiences are different, so accounts, voice and style are separate. Code is shared: a flow adds only what the others cannot give it.
- **Creative freedom in stories.** Any topic, invented characters, existing aesthetics on request and parody with altered names. Both 3D (implemented) and 2D (planned) styles fit. The limits are in [specs.md §3.6](specs.md#36-stories--mode-c--story).
- **Own voice over robotic defaults.** Record short voiceovers (15–30 s) in v1 while evaluating a local voice-cloning model that fits on this PC, instead of shipping robotic catalogue voices with unclear origin.
- **Production runs on `agy`.** Antigravity (`agy`) handles video production batches; Claude Code is reserved for repository code changes.

## Deciding when unclear

1. Prioritize comfort, quality and €0 extra across the three categories without building speculative v2 infrastructure first.
2. Publishing starts in Spanish on the four platforms (YouTube, Instagram, TikTok and X assisted in browser). English is added only when worthwhile; clipping is not localized into English while keeping Spanish audio.
3. If a choice can be undone, take the one that reuses more of what exists.

## Clipping sources

Both the agent and Germán can propose creators. Either way, the permission is checked before using their videos.

## Non-goals

- Paying for anything other than the AI subscriptions.
- Publishing a video in Spanish without Germán's approval. The English version of an approved one goes out without another review, as he asked, once English makes sense for that flow.
- Publishing English clipping videos that keep Spanish audio.
- A fixed topic or niche. Topic, tone, duration and audience arrive in each brief.
- Making clips for Germán's current channel. It already has its own workflow.
