# S2-01 · `agy` quotas

Measured on 2026-12-30 on Germán's PC with `agy` 1.6.4 and `gemini-helium-medium`. The job: read a synthetic Spanish transcript of 6,000 words and return three candidate sections as JSON.

|                                                         | Default agent  | `--agent` with a minimal agent                            |
| ------------------------------------------------------- | -------------- | --------------------------------------------------------- |
| Result                                                  | Three sections | **Failed**: it did not find the file and answered nothing |
| Weekly limit used                                       | 1.00 points    | Not comparable                                            |
| 5-hour limit used                                       | 1.01 points    | Not comparable                                            |
| Input tokens in the first call, before reading the file | 15,689         | 3,000                                                     |
| Duration                                                | 18 s           | –                                                         |

**Decision:** use the default agent, with the role in the skill, as `AGENTS.md` already says. It works, and a job of this size costs about 1% of each limit.

**What is not known:** whether `--agent` still costs more in 1.6.4. The minimal agent starts with 12,700 fewer tokens, so it could cost less, but the only valid comparison needs two more jobs. It is not worth the quota now: `vs quota` corrects itself with the real cost of each batch.

Findings that affect the code:

- `agy usage --json` spends no quota. The fractions are in `command.data.groups[].buckets[]`, and there are two limits: weekly (`gemini-weekly`) and 5 hours (`gemini-5h`). Either one can run out first.
- `agy` returned `SUCCESS` and exit code 0 with an empty answer. The output has to be validated; the exit code is not enough.
- With a minimal agent, the file must be given with its full path.
- `useG1Credits` is not enabled and the credit balance is 0.
- There is no model called "Flash": the fast ones are Gemini Helium.

It is a single measurement with the Antigravity app open, so take the 1% as a guide.
