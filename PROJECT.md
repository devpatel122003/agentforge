# AgentForge | Browser workflow recovery and evaluation

**New repository** — devpatel122003/agentforge
**Release goal** — Show when recorded actions remain reliable after a page changes, and when the agent must stop.

Build from scratch. Use local fixtures and free tools by default. Never commit secrets, personal data, employer code, model weights or restricted datasets.

## Demonstration

Record a lookup in a local mock invoice portal. Replay it without model calls, change the page layout, then add an ambiguous second match. Show successful recovery and a safe pause side by side. Use synthetic accounts and read-only tasks.

## Required milestones

1. **Build the baseline.** Scaffold a TypeScript CLI with Playwright, Zod and Vitest. Build a local invoice portal, a planner interface with a deterministic fixture provider and an opt-in LLM adapter, an allowlisted executor and a versioned JSON workflow registry. Implement discovery, record, replay, checkpoints and approval pauses. Block nonlocal traffic in fixture mode.
2. **Build a task suite.** Define 10 distinct goals across lookup, filtering, sorting, pagination and opening records. Give each five variants including unchanged, reordered DOM, changed label, delayed rendering and ambiguous target. Store task ID, initial state, permitted actions and expected final state or expected pause. Reset storage and browser context per run. Grade against fixture state independently of agent text.
3. **Add bounded recovery.** Validate origin and action policy before every attempt. Replay the versioned capability first. On locator failure, try a unique accessible role plus label or known alias and verify the target identity. Permit at most two repair attempts. Stop on ambiguity, missing permission, changed destination or uncertain side effects. Require human approval before any consequential operation. Preserve the original capability until a repair passes verification.
4. **Instrument without leaking inputs.** Log run ID, task variant, strategy, duration, outcome, recovery reason and model call count in JSONL. Redact sensitive fields. Add an evaluation CLI with seed, strategy and concurrency limits. Default to two isolated browsers. Generate an HTML comparison report with failed cases and a replay command.

## Acceptance checks

- [ ] Recorded workflows survive a process restart. A successful unchanged replay makes zero provider calls.
- [ ] Renaming an allowed control recovers the same record. Two plausible records trigger a pause with no click. A redirect off the local allowlist stops the run.
- [ ] Restart from a checkpoint without repeating a completed operation. A timed-out run releases its browser and cannot affect the next case.
- [ ] Run all 50 cases under strict replay and recovery. Report task success, correct pauses, unsafe actions, p95 latency and model calls separately. Count unsafe actions as failures. Separate fixture results from any optional live runs.

**Scale decision.** Profile browser memory before increasing concurrency. Keep per-run state isolated and share only immutable workflow definitions. Defer a distributed browser pool and live-provider comparisons.

## Release checklist

- [ ] Provide one documented command each for setup, tests, demo and a small benchmark. Prefer native project commands. Include prerequisites, example inputs, expected outputs and cleanup.
- [ ] Run formatting, static checks, unit tests and integration tests. Add CI for the deterministic suite. Stub external services at their boundaries and clearly identify simulated results. Verify the demo from a clean checkout when possible.
- [ ] Put a short demo and an architecture diagram near the top of README. Include the main tradeoff, known limitations and a failure case. Use actual output for screenshots.
- [ ] Supply a reproducible benchmark script and BENCHMARKS.md with dataset, seed, code revision, hardware, versions, warmup, repetitions and measured results. Keep raw machine-readable output. Label unrun experiments pending. Do not invent metrics.
- [ ] Finish with changed files, commands and outcomes, missing dependencies, remaining risks and a 60-second interview walkthrough. Draft two resume bullets grounded in verified work only.

If a dependency is unavailable, finish independent work and provide exact reproduction commands. Keep the required implementation distinct from any fallback. Leave stretch work for a later change.
