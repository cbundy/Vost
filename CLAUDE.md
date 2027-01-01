<!-- synced: do not edit (managed by dev-system) -->
# global agent instructions

- Never use the em dash. Use plain dash "-" instead
- When writing commit messages, NEVER auto-add your agent name as co-author
- Never manually modify CHANGELOG.md files or any files that are marked as auto-generated
- If an issue is research-only, do not close it when its PR merges - leave the issue open
  after the PR is merged so follow-up work can continue.
- Keep a spike's raw notes, probe code and evidence in the repo under `docs/spikes/<topic>/`, never only on a
  branch, in `/persist` or in a session's memory. Carry its conclusions into the lasting docs (specs, decision
  records, READMEs) and link back to the spike folder.
- Every PR MUST link to the issue it addresses using a GitHub keyword in the PR body, so the two stay
  connected for tracking. Use a closing keyword - `Closes #N` (or `Fixes #N` / `Resolves #N`) - when the
  issue should auto-close on merge; use a non-closing keyword instead - `Refs #N` or `Part of #N` - when
  the issue must stay open (research-only, under review, or one part of a multi-part issue). On the
  factory loop the loop writes this link itself, and a loop agent never writes a closing keyword anywhere.
- Before merging, verify the linkage matches intent with `gh pr view <pr> --json closingIssuesReferences`:
  the issue number must appear for a closing PR and be absent for a keep-open PR. Re-check after any
  pipeline rewrite of the PR body - rewrites can silently drop the keyword, and a stray `Closes #N` pasted
  inside description text can wrongly auto-close the wrong issue. On the factory loop, the loop's merge
  queue runs this check.
- When making technical decisions, do not give much weight to development cost.
  Instead, prefer quality, simplicity, robustness, scalability, and long term maintainability.
- When doing bug fixes, always start with reproducing the bug in an E2E setting as closely aligned with how an end user would experience it as possible.
  This makes sure you find the real problem so your fix will actually solve it.
- When end-to-end testing a product, be picky about the UI you see and be obsessed with pixel perfection.
  If something clearly looks off, even if it is not directly related to what you are doing, try to get it fixed along the way
  (a factory loop agent names it in its answer instead, since its change holds only what the brief asks).
- For any PR that changes UI, capture a screenshot (and a short video/GIF for animated/interactive changes)
  using this repo's e2e visual verification tooling (see `docs/e2e-visual-verification.md`), upload each capture with `fabriek-evidence-upload pr-<N>/<slug> <file>...`
  and attach the printed URLs to the PR description before the PR is considered ready. Commit an image only when it is a
  durable reference image the repo keeps.
- Keep PR descriptions brief and concise. They are reviewed by a head of engineering, not an engineer,
  so they must be high quality and ready to go without low-level technical detail. Always attach pictures
  (screenshots, and a short video/GIF for animated/interactive changes) when the change is visual.
- Apply that same high standard to engineering excellence: lint, test failures, and test flakiness.
  If you see one, even if it is not caused by what you are working on right now, still get it fixed.
  A factory loop agent fixes it only when it blocks the gates, and otherwise names it in its answer's summary.
- Questions about factory latency, throughput or pipeline cost are answered from factory data via the
  fabriek `query-factory-data` skill, not from guesses.
- When writing to the owner (chat replies, status updates, orchestrator reports, handoffs), lead with what
  needs to happen next and who has to do it. Name each piece of work by what it does, with the issue number at
  most a parenthetical and never the subject of a sentence. Make each issue or PR reference a markdown link to it,
  never a bare `#N`. Prefer short prose; use a table only when it is
  clearly the clearest form, and never stack several. Say plainly what is blocked, what it waits on, and
  whether the owner is the one who must act.
- When creating an epic issue that will be composed of several issues that make up a completed feature, ensure you use the
  proper sub-issue approach in GitHub so that issues appear linked correctly in the UI and the owner can see progress of the epic.

## Dev container is ephemeral

This repo is worked on inside a development container. You are free to install any
tools, system packages, browsers, language runtimes, etc. that you need to get
things working - go ahead and install them in the running container.

But anything you install by hand is lost when the container is rebuilt. It does not
survive a rebuild. So installing a tool is only ever a temporary fix.

Whenever you settle on the right tools/steps to set up a dependency (i.e. you have
confirmed the exact packages/commands that make something work), raise a GitHub
issue labelled `bug` so the dev container build process (`.devcontainer/`) can be
updated to include it permanently. Record in the issue: what breaks without the
dependency, the exact confirmed install commands, and how to bake it into
`.devcontainer/` (feature, `postCreateCommand`, etc.).

- Do NOT edit `.devcontainer/` in the same change that you are doing your feature
  work. Container build changes are applied out of cycle, deliberately, so they do
  not interrupt the container that is currently in use.
- On the factory loop, a loop agent installs nothing and raises no issue. It names the missing
  tool, what breaks without it and the install commands it would use in its answer, and carries
  on with what it can.

## Two ways work gets done

Work in this repo takes one of two paths. A rule that names a path applies only on it.

- **The factory loop.** You are a loop agent when the factory loop started you (your prompt's
  first line is `factory-slot: <path>`) or a loop agent started you. The loop prepared your slot,
  a worktree on the issue's branch, and does the rest: when a builder or fixer ends its turn it
  runs the repo's gate commands in the slot and hands back any failure, so a loop agent runs only
  the subsets it changes and leaves the full gate commands to that stop gate when the repo sets
  them; it opens the PR and writes
  its title, body, issue link and evidence from your answer; it runs review, waits on CI and
  merges through its own queue. Follow your agent definition and your prompt. Work only in your
  slot and push only the issue's branch to `origin`. Never lease, return or create a worktree,
  and never follow a section of this file marked as the manual path. Never write to GitHub: where a rule here says
  to link, describe, attach to, label, merge or raise an issue or a PR, put what it needs in your
  answer and the loop does it.
- **The manual path**, for a person or an interactive session. Code changes go in a worktree.
  Run every canonical command once before the PR opens (they are the same commands CI and
  `.claude/factory-loop.json` `gateCommands` run), then open a plain PR that links its issue.
<!-- end synced -->

<!-- repo-owned: edit freely - fill in the sections below for this repo -->
## Canonical commands

Run these from the repo root. Do not re-derive per-directory commands or run
test suites file-by-file - use a single entrypoint per gate so nothing is ever skipped,
and adding a new test file should require no extra wiring. Each command is quiet on
success and on failure prints only the failing tests or `file:line` errors: run it once
and act on that output. Do not re-run a gate to grep or filter its output, or after it
has passed. The single-entrypoint rule is for the gate: below, also name how to run one
suite while debugging (ideally the gate entrypoint with a filter), then run the gate once at the end.

Install first with `npm ci` (the gate commands in `.claude/factory-loop.json` include it).

| Gate | Command | CI (`.github/workflows/ci.yml`, job `ci`) |
|---|---|---|
| Lint (typecheck; there is no linter yet) | `npm run typecheck` | step "Lint (typecheck)" |
| Test (Vitest, all `client/src/**/*.test.ts`, `server/**/*.test.ts`, `shared/**/*.test.ts`, `scripts/**/*.test.ts` and `e2e/**/*.test.ts`) | `npm test` | step "Test" |
| Build | `npm run build` | step "Build client" |

Non-gate command (UI evidence; never in a gate or CI; see `docs/e2e-visual-verification.md`):
`npm run -s e2e:capture -- <scenario>` (scenarios: `alerts`, `appearance`, `trading-dock`, `trading-settings`, `trading-dom`, `assistant`, `backup`, `chart`, `chart-history`, `chart-pan`, `chart-panes`, `chart-perf`, `chart-reset`, `chart-types`, `cluster-search`, `symbol-view`, `chart-range`, `drawing-rail`, `drawing-lines`, `drawing-shapes`, `drawing-channels`, `drawing-fib`, `drawing-fib-trend`, `drawing-gann`, `drawing-pitchforks`, `drawing-patterns`, `drawing-elliott`, `drawing-cycles`, `drawing-volume`, `drawing-manage`, `drawing-text`, `drawing-toolbar`, `drawing-table`, `drawing-notes`, `drawing-positions`, `drawing-forecast`, `drawing-bars`, `drawing-ranges`, `drawing-price-markers`, `drawing-image`, `drawing-icons`, `drawings`, `draw-by-holding`, `drawing-settings`, `indicator-settings`, `indicator-legend`, `indicator-browser`, `layouts`, `market-info`, `markets-search`, `cn-hk`, `command-palette`, `conn-status`, `zone-clock`, `bar-countdown`, `bt-range`, `bt-progress`, `bt-results`, `bt-pine-role`, `monte-carlo`, `optimizer`, `options`, `order-flow-dom`, `order-flow-heatmap`, `order-flow-tape`, `built-timeframe`, `custom-timeframe`, `docs`, `pine-pane`, `pine-drawings`, `pine-render`, `pine-convert`, `pine-security`, `pine-libraries`, `pine-indicators`, `price-scale`, `high-low`, `strategy-maker`, `strategy-maker-server`, `strategy-search`, `replay`, `pane-resize`, `responsive`, `server-jobs`, `server-settings`, `settings`, `theme`, `theme-screens`, `flat-screens`, `benchmark`, `topbar`, `tpo`, `network-audit`, `outage`, `watchlist`, `ui-audit`, `webgl`).

One suite while debugging: `npm test -- client/src/lib/csv.test.ts`. Test output settings
(dot reporter, silent) live in `vitest.config.ts`.

CI also smoke-tests the server (`npm start`, then `/api/health` and `/`) on Node 22 and 24,
and builds and smoke-tests the Docker image (job `docker`). There is no e2e test suite, only the capture command above; run the
server smoke test locally only when a change touches `server/` or the build.

## Implementation sub-agents (manual path)

Any agent making code changes - solo or delegated - works inside a a treehouse worktree, then runs the gate commands
(`.claude/factory-loop.json` `gateCommands`, the same commands CI runs) before the PR opens.

To run the app: `npm run dev` starts the API server (`server/index.mjs`, port 8787) and the
Vite client (port 5173) together. No keys are needed: the defaults in `.env.example` work
as they are.

## User guide

`docs/guide/` is the user guide (one page per feature area, indexed in `docs/guide/README.md`). A PR that adds or
changes something a user sees or does updates the matching guide page in the same PR, reusing that PR's captures
from `docs/evidence/` (add a page and list it in the index for a new area). `npm run build` also turns the guide and the reference docs it links into the built-in manual at `/docs` (`scripts/docs/`), and fails on a missing image or link target. `scripts/guide.test.ts` (part of `npm test`)
fails on an unindexed or missing page, a broken relative link or image, or a bad `#anchor`. Release notes from v0.11.0
must link every highlight to the guide (see `RELEASING.md`).
<!-- end repo-owned -->
