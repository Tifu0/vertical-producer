# Product principles · Vertical Studio

What the project is for and what wins when two options conflict. Confirmed by Germán on 2026-12-30. How each flow works is in [specs.md §3](specs.md#3-flows).

## Who it is for

Germán, working alone with one laptop and his AI subscriptions. His only manual work is to ask for a batch, review it and approve.

## Value

| Flow          | What it must achieve    |
| ------------- | ----------------------- |
| **Clipping**  | Monetize its accounts   |
| **Campaigns** | Bring users to his apps |
| **Stories**   | Monetize its accounts   |

## Trade-offs

- **Fewer videos, better made.** When quota is short, spend it on one good video instead of several simple ones, and discard weak variants. Some weeks will have few videos. YouTube does not monetize what looks mass-produced.
- **Views decide the style**, not personal taste. Until there are metrics (v2), start from what [specs.md](specs.md#31-clipping--mode-a--source_clip) sets for each flow.
- **One channel per flow, one codebase.** Audiences are different, so accounts, voice and style are separate. Code is shared: a flow adds only what the others cannot give it.
- **Creative freedom in stories.** Any topic, invented characters, existing aesthetics on request and parody with altered names. The limits are in [specs.md §3.6](specs.md#36-stories--mode-c--story).

## Deciding when unclear

1. The order is clipping, campaigns, stories.
2. Publishing starts only with clipping in Spanish, on the four platforms. Other flows and English wait until it works.
3. If a choice can be undone, take the one that reuses more of what exists.

## Clipping sources

Both the agent and Germán can propose creators. Either way, the permission is checked before using their videos.

## Non-goals

- Paying for anything other than the AI subscriptions.
- Publishing a video in Spanish without Germán's approval. The English version of an approved one goes out without another review, as he asked.
- A fixed topic or niche. Topic, tone, duration and audience arrive in each brief.
- Making clips for Germán's current channel. It already has its own workflow.
