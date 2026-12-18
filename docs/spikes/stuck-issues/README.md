# Why the other open issues are stuck

Spike for [#516](https://github.com/cbundy/Vost/issues/516). Research only: no app code changes, and no GitHub write was made. The issue stays open for the follow-up actions below.

## Status on 2026-12-18 (every open issue)

Re-checked at 2026-12-18T10:20Z for the author's follow-up question on [#516](https://github.com/cbundy/Vost/issues/516): what is wrong with every open issue, and why is it not finished. This change makes no GitHub write.

**What must happen next, and who does it.** The owner (or the loop, on the owner's word) takes one GitHub action: re-point [#509](https://github.com/cbundy/Vost/issues/509)'s blocked-by link and its open wait ("issue #507 must be closed") from epic [#507](https://github.com/cbundy/Vost/issues/507) to [#511](https://github.com/cbundy/Vost/issues/511), which is closed, and clear the `factory:waiting` label. After that the chain runs by itself: #509 builds, then [#512](https://github.com/cbundy/Vost/issues/512) (blocked only by #509 once #511 is closed), which lets epic #507 close, which frees epic [#493](https://github.com/cbundy/Vost/issues/493) and [#495](https://github.com/cbundy/Vost/issues/495), and then epic [#490](https://github.com/cbundy/Vost/issues/490) can close.

**Nothing changed since 2026-12-15.** Evidence in [raw/factory-state-2026-12-18.json](raw/factory-state-2026-12-18.json):

- #495, #509 and #512 are still `queued` since 2026-12-14T17:41Z (5318 minutes, about 3.7 days), all `claimable: false, why: blocked`, with 1 free slot.
- The stuck view is still `"stuck": []`, because the `queued` rule is still null.
- `coder-vost-orchestrator-loop` last wrote an event at 2026-12-14T12:42Z, yet #509 still shows it as holder with a lapsed lease (until 2026-12-14T14:37Z). Only `coder-vost-loop` is active.
- On GitHub #509 still has labels `ready, factory:waiting` and is blocked by #507; #512 is blocked by #509 ([raw/issue-509-2026-12-18.txt](raw/issue-509-2026-12-18.txt), [raw/issue-512-2026-12-18.txt](raw/issue-512-2026-12-18.txt)).

| Issue | State, time in state | Children | Waits on | Why it is not finished |
|---|---|---|---|---|
| [#490](https://github.com/cbundy/Vost/issues/490) Themes | Epic, not in the queue | Closed: #491, #492, #494. Open: #493, #495 | Its open children | #493 and #495 are open, and both sit behind the cycle |
| [#493](https://github.com/cbundy/Vost/issues/493) App frame layout | Epic, not in the queue | Closed: #506, #508. Open: #507, #509 (and #512 through #507) | Its open children | Closes only when #507, #509 and #512 close |
| [#495](https://github.com/cbundy/Vost/issues/495) Theme on remaining screens | `queued`, 5318 min, blocked | none | Epic #493 (open); #494 is closed | Inherits the cycle |
| [#507](https://github.com/cbundy/Vost/issues/507) Top bar | Epic, not in the queue | Closed: #511. Open: #512 | #512 | Split on 2026-12-11; closes only when #512 closes |
| [#509](https://github.com/cbundy/Vost/issues/509) Side rail, panel, dock | `queued`, 5318 min, blocked, lease lapsed | none | Epic #507 (link and wait) | The cycle: #507 needs #512, which needs #509. Its reason for waiting (the top area) is met by closed #511 |
| [#512](https://github.com/cbundy/Vost/issues/512) Footer bar | `queued`, 5318 min, blocked | none | #509 (open); #511 is closed | Cannot start before #509 finishes |
| [#516](https://github.com/cbundy/Vost/issues/516) Stuck (this report) | `building`, since 2026-12-18T10:17Z | none | Nothing | Research only. Stays open for the follow-ups below |

The 2026-12-15 follow-up table below is still valid. Follow-up (a) is not done yet. For (b) to (e) no dev-system issue exists yet; whether to raise one is still the owner's choice.

### Method for 2026-12-18

| Command (all run 2026-12-18 at 10:20Z, after merging `origin/main` at v0.23.1) | Output |
|---|---|
| `timeout 60 fabriek-factory-state --repo cbundy/Vost --format json` | [raw/factory-state-2026-12-18.json](raw/factory-state-2026-12-18.json) |
| `callum-flow-issue-read --list --state open`, and `--issues 491,492,494,506,508,511` for the closed children | [raw/open-issues-2026-12-18.txt](raw/open-issues-2026-12-18.txt) |
| `callum-flow-issue-read <N> --comments` for 490, 493, 495, 507, 509, 512 | `raw/issue-<N>-2026-12-18.txt` (for example [#490](raw/issue-490-2026-12-18.txt)) |

If the state moves after that time, this section still describes the state at its own run time.

## Findings of 2026-12-15

## Summary

Three issues are queued and none can ever start, because they wait on each other in a loop:

- #509 waits on epic #507 (an explicit wait plus a blocked-by link).
- Epic #507 closes only when its children close, and one child is #512.
- #512 is blocked by #509.

#495 is blocked by epic #493, which holds #507, #509 and #512, so it sits behind the same loop. The factory's stuck view shows "none" because `queued` has no stuck rule and the loop is not detected.

The wait that started it is already satisfied: its stated reason is the top area, which #511 delivered (merged as #514, commit 9bfd3d7 on `origin/main`).

## Method

State at 2026-12-15T10:33Z to 10:34Z. Every command below was run by the builder; output is in [raw/](raw/).

| Command | Output |
|---|---|
| `timeout 60 fabriek-factory-state --repo cbundy/Vost --format json` (10:33:50Z) | [raw/factory-state.json](raw/factory-state.json) |
| `callum-flow-issue-read <N> --comments` for 493, 495, 507, 509, 511, 512, 516 | [raw/issue-N.txt](raw/) |
| `dev-query --factory -c "<sql>"`, one per file, SQL at the top of each | [q1](raw/q1-event-types.txt) event counts, [q2](raw/q2-transitions.txt) transitions per issue, [q3](raw/q3-issue-state.txt) live state, [q4](raw/q4-stuck-rules.txt) stuck rules, [q5](raw/q5-devices.txt) devices, [q6](raw/q6-queue-snapshots.txt) queue snapshots |

Note: in `factory.event_log` the repo is spelled `cbundy/Vost`; in `factory.issue_state` it is `cbundy/vost`.

If the state changes after those times, this report still describes the state at its own run time.

## The dependency cycle

```
#495 -- blocked by --> epic #493 (holds #507, #509, #512)
                              |
        #509 --(wait + blocked by)--> epic #507 --(closes when children close)--> #512
         ^                                                                          |
         +-------------------------- #512 blocked by #509 <-------------------------+
```

Timeline (UTC, all 2026-12-11 unless noted; [q2](raw/q2-transitions.txt)):

| Time | Event |
|---|---|
| 11:09 | #507 and #509 claimed by `coder-vost-orchestrator-loop`; both go to designing by 11:11 |
| 11:14:12 | #509 designer pauses it: `designing -> waiting` |
| 11:14:15 | [Wait comment on #509](https://github.com/cbundy/Vost/issues/509#issuecomment-7618621427): "issue #507 must be closed on GitHub". Reason given: the top area, footer and dock rows are built by the top-bar part #507 |
| 11:15:31 | [#507 is split](https://github.com/cbundy/Vost/issues/507#issuecomment-7618650384) into #511 (top area) and #512 (footer). The footer waits for #511 and for #509 |
| 11:15:43 | The factory records #507 as `closed` (reason `split`), but on GitHub #507 stays open as an epic |
| 11:54 | #511 merged (PR #514); #511 closed |
| 12-14 17:40 | #509 lease expired and requeued; 17:41 #495, #509, #512 all `ready`, then `queued` |

The wait on #507 was written a minute before the split. After the split, "#507 closed" means "#511 and #512 closed", so #509 now waits on its own dependent #512. Its stated reason (the top area must exist) is met by #511, which is closed.

## Per issue

| Issue | State, time in state | Blocked or waiting on | Root cause |
|---|---|---|---|
| [#509](https://github.com/cbundy/Vost/issues/509) side rail, panel, dock | `queued`, 1012 min (since 2026-12-14T17:41Z); labels `ready`, `factory:waiting`; lease lapsed | Blocked by #507 (open epic); open wait "issue #507 must be closed" | The cycle. #507 closes only after #512, which is blocked by #509 |
| [#512](https://github.com/cbundy/Vost/issues/512) footer bar | `queued`, 1012 min; label `ready` | Blocked by #509 (open); #511 is closed | The cycle: #509 cannot finish before it starts |
| [#495](https://github.com/cbundy/Vost/issues/495) theme across remaining screens | `queued`, 1012 min; label `ready` | Blocked by epic #493 (open); #494 is closed | Inherits the cycle: #493 closes only when #507, #509 and #512 close |

All three show `claimable: false, why: blocked` in the queue snapshot at 10:27Z ([factory-state.json](raw/factory-state.json), [q6](raw/q6-queue-snapshots.txt)), with 1 free slot and no owner queue controls set. The only other live issue is #516 (this one), `building`, which is moving.

## Why the stuck view said "none"

- `queued` has no stuck rule: [q4](raw/q4-stuck-rules.txt) shows a null limit for `queued`, `reviewing`, `fixing` and `waiting`, so `stuck: []` in factory-state and `stuck = f` in [q3](raw/q3-issue-state.txt) even at 1012 minutes.
- Nothing detects a blocked-by or wait cycle, or a wait on an epic that contains the waiter's own dependents.
- `#509` still carries the `factory:waiting` label while `queued`, so even the label does not say what it waits on.

## Secondary causes found

- Orchestrator device lapsed: `coder-vost-orchestrator-loop` wrote its last event at 2026-12-14T12:42Z ([q5](raw/q5-devices.txt)). Its claims on #509 and #516 expired (leases ended 14:37Z; expiry comments at 17:40Z on [#509](https://github.com/cbundy/Vost/issues/509) and #516). `coder-vost-loop` took over, requeued them, and the factory state still shows #509's lease as lapsed. This did not cause the cycle (it was in place from 2026-12-11) but it cost about a day: the cycle was never re-evaluated.
- #516 itself parked on an unanswered question from 2026-12-12T16:08Z, was requeued on lease expiry, parked again at 2026-12-14T17:47Z, and resumed only on 2026-12-15T10:27Z ([q2](raw/q2-transitions.txt)), about 66 hours from the first park. The parked rule is 30 minutes ([q4](raw/q4-stuck-rules.txt)) and the owner was not notified in a way that got an answer.

## Proposed follow-ups

| # | Action | Who |
|---|---|---|
| a | Break the cycle for Vost: change #509's blocked-by link and its wait from epic #507 to #511 (closed), and drop the `factory:waiting` label if it stays. #509 then becomes claimable, #512 follows it, then #493 and #495 | Owner or the loop, on GitHub. Not done by this change |
| b | Loop guard in the factory (dev-system): refuse or flag a wait or blocked-by link that points at an epic containing the waiter's own dependents (or any cycle), including after a split rewrites the graph | Owner decides whether to raise a dev-system issue; loop code change |
| c | Add a stuck rule for issues long `queued` and `blocked` (today `queued` is null), naming the blocker and flagging a cycle | Same dev-system issue |
| d | Re-check waits when an epic is split: a wait set on the parent before the split should be re-pointed at the child that satisfies its reason | Same dev-system issue |
| e | Alert when a loop device (here the orchestrator) goes silent while it holds claims | Same dev-system issue, owner decision |

None of these is decided here; they are owner choices made after this report.
