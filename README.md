# Vertical Studio

Pipeline to create, review and publish vertical videos (9:16) on YouTube Shorts, Instagram Reels, TikTok and X. It covers three flows: campaigns for apps and products, clipping of long videos, and scripted stories with 3D characters. An agent proposes three variants, you approve one and the system publishes it.

Under construction. It already renders videos from a manifest; what is done and what is left is in the [plan](docs/IMPLEMENTATION_PLAN.md).

## Getting started

You need Node 22.19 or later, pnpm, uv and FFmpeg in `PATH`.

```bash
pnpm install
pnpm verify
```

## Documentation

| File                                                               | Purpose                                                   |
| ------------------------------------------------------------------ | --------------------------------------------------------- |
| [AGENTS.md](AGENTS.md)                                             | Working rules for the agent                               |
| [docs/PRODUCT.md](docs/PRODUCT.md)                                 | Goals, priorities and what is left out                    |
| [docs/specs.md](docs/specs.md)                                     | Decisions and rules that cannot be inferred from the code |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)         | Tasks and acceptance criteria                             |
| [docs/SECURITY_AND_COMPLIANCE.md](docs/SECURITY_AND_COMPLIANCE.md) | Threats, licenses and AI labelling                        |
