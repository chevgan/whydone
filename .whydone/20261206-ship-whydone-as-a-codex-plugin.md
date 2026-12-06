---
schema: 1
id: 20261206-ship-whydone-as-a-codex-plugin
date: "2026-12-06"
slug: ship-whydone-as-a-codex-plugin
task: "Ship whydone as a Codex plugin from the same repo"
tags: [codex, plugin, agents-md, release]
files: [.codex-plugin/plugin.json, .agents/plugins/marketplace.json, codex/hooks.json, codex/skills/log/SKILL.md, codex/skills/recall/SKILL.md, scripts/build-codex-skills.mjs, scripts/check-versions.mjs, src/commands/hook-stop.ts, src/lib/marker-block.ts, src/commands/init.ts, src/commands/hide.ts, src/commands/publish.ts, src/commands/uninstall.ts, cli/whydone.mjs, .github/workflows/ci.yml, README.md, CLAUDE.md, CONTRIBUTING.md, package.json, .claude-plugin/plugin.json]
---

## What changed
- New Codex channel next to the Claude plugin: `.codex-plugin/plugin.json` points at `codex/skills/` and `codex/hooks.json`; `.agents/plugins/marketplace.json` makes the repo a Codex marketplace.
- `scripts/build-codex-skills.mjs` generates `codex/skills/` from `templates/skills/` with counted replacement rules and a forbidden-text check; `npm run build` runs it and CI fails on drift.
- `hook stop --host codex` words the nudge for Codex and takes the project dir from the hook input's `cwd`.
- `init --journal-only --agent codex` writes the marker block to `AGENTS.md` with Codex wording; `hide`, `publish` and `uninstall --purge` handle an `AGENTS.md` that carries the block.
- Version 1.5.0 in all three manifests; `check-versions` covers the Codex manifest; README, CLAUDE.md and CONTRIBUTING.md document the channel. Tests: 524 pass.

## Why / decisions
- The Claude plugin stays at the repo root because the Claude directory listing is tied to that folder; Codex gets its own subfolders, and no root `skills/` folder exists because Claude Code would load it.
- Codex does not substitute `${CLAUDE_PLUGIN_ROOT}` inside SKILL.md, so the Codex skills say `<PLUGIN_ROOT>` and explain it in a generated preamble; Codex shows the model the skill's absolute path.
- Skills are generated, not hand-copied: `templates/skills/` stays the single source, and a rule that stops matching breaks the build instead of shipping a half-converted skill.
- AGENTS.md went into this PR, not a follow-up, at the maintainer's request: without it the Codex journal bootstrap wrote a CLAUDE.md that Codex never reads.

## Alternatives rejected
- Moving the plugin into a subfolder for both hosts: breaks the existing Claude directory listing.
- Listing in the public OpenAI plugin directory: it rejects plugins with hooks, and the Stop hook is the core of whydone.

## Gotchas / risks
- Codex hooks need the user to trust them once (`/hooks` or Settings); until then the Stop hook stays silent.
- Codex sets `CLAUDE_PLUGIN_ROOT` for hooks too, but not `CLAUDE_PROJECT_DIR`.
- The Stop hook debounces by fingerprint, so a repeat test on an unchanged tree returns nothing.

## Verify-later / follow-ups
- [ ] Re-test in Codex after the merge with the installed 1.5.0: first `log` run in a fresh project creates `AGENTS.md`, not `CLAUDE.md`.
- [ ] Decide on a hook-less package for the public OpenAI plugin directory.
