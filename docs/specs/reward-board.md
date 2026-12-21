# Spec: reward board (badumching fork)

## Problem
- Goals exist (goal blocks on goals pages, items link via `goalId`, src/types.ts:49), but nothing shows *why* a goal matters.
- Task-by-task motivation fails; seeing the payoff and the path keeps you going.

## 1. Reward board (per goal)
- AC-1: New fields on a goal block: target date, cover image (reuse `covers` upload), rewards list (title + one line), phases (name, status).
- AC-2: Board view of a goal: cover picture, rewards, countdown, phase progress, "you are here".
- AC-3: Phase progress = done / total of the goal's linked items in that phase; no manual bars.
- AC-4: Week header gets a slim strip: the active goal's cover, top reward, days left. Tap opens the board.
- AC-5: Each linked item shows its goal's top reward: as the goal tag's tooltip on the week, and as a visible line on the board's week list ("moves you toward: …").
- AC-6: Any number of goals, user-created; no presets. Optional starter templates (exam, cert, degree) only fill blanks.
- AC-7: Ticking the last item of a phase fires the existing celebration (src/celebration.ts).

## 2. Curriculum to week
- AC-8: Phase = list of steps under the goal (existing nested blocks).
- AC-9: Reuse workback scheduler (src/workback.ts) to spread steps back from the target date.
- AC-10: It proposes this week's steps; the person places them (keeps "nothing lands by itself").
- AC-11: Weekly review adds: progress per goal, steps missed, reschedule.

## 3. WebMCP tools (src/webmcp.ts)
- AC-12: Keep existing: get_goals, set_goal, goal_balance, goal_context, plan_goal.
- AC-13: `get_goal_board` (read-only): target date, days left, rewards, phases with progress, current phase, this week's linked items.
- AC-14: `set_goal_target`: set or clear target date and cover.
- AC-15: `add_reward` / `edit_reward` / `remove_reward`: by goal name + reward text.
- AC-16: `add_phase` / `edit_phase` / `move_phase` / `remove_phase`; steps go under a phase.
- AC-17: `set_item_phase`: put an existing step into a phase.
- AC-18: `draft_curriculum` (read-only): from goal + target date, propose phases and steps with estimates; user agrees, then `apply_curriculum` writes them (refused without agreement, like plan_goal).
- AC-19: `goal_context` and `plan_goal` gain phase awareness: proposals come from the current phase first.
- AC-20: All undoable via undo_last; tests beside src/webmcp.test.ts.

## 4. Cross-device
- AC-21: Existing sync carries it: one planner doc per user, saved locally first, pushed ~1s after edits, live updates to other devices (src/sync.ts:12).
- AC-22: Merge is three-way, per block and per field (src/merge.ts): adds survive, an edit beats a delete, newer wins a same-field clash.
- AC-23: So rewards and phases are child blocks of the goal (new block types `reward`, `phase`), never arrays on the goal block: a reward added on phone + phase renamed on laptop both survive.
- AC-24: Steps link to a phase by `phaseId` (like `goalId`), so moving a step between phases merges cleanly.
- AC-25: Target date and cover are plain fields on the goal block; a clash takes the newer.
- AC-26: Phase progress is computed, never stored, so it can't conflict.
- AC-27: Cover images reuse the `covers` bucket upload path.
- AC-28: Tests: merge cases for concurrent reward add, phase rename, step re-phase, delete vs edit.
- AC-29: Setup: own Supabase project; check older saved data loads (fields optional).

## 5. Daily use
- AC-30: Nudge: installable PWA + push at the person's own goal time, not a fixed morning.
- AC-31: Goal time = when goal work actually happens: per day, e.g. weekdays 18:30 after work, weekends 10:00; none on chosen days.
- AC-32: ~~Work hours set once; no goal pushes inside them.~~ Dropped 2026-12-21: goal times are chosen outside work already, and timed work items should remind during work.
- AC-33: Push ~15 min before goal time: "<step> (25m). 94 days to <reward>." Skipped if today's goal step is already done or the day has none.
- AC-34: Steps placed on a day can carry a time; then the nudge follows that step's time instead.
- AC-35: One push a day max per person, not per goal; snooze 1h from the notification.
- AC-36: Push needs a sender: Supabase cron + edge function with Web Push (VAPID keys); iPhone only after "Add to Home Screen".
- AC-37: Small goals: every board field optional; a goal with just a reward + date renders a compact board.
- AC-38: Habits: routines that serve a goal (`goalId`, src/types.ts:263) show on its board as "4 of 5 this week".
- AC-39: Minimum version: optional `min` text on a step ("5 flashcards"); ticking it counts as done, marked as min.
- AC-40: Today view (phone default): today's items only, each with its reward line, one-tap tick, goal strip on top.
- AC-41: End-of-day check-in: extend existing `close_day` with a 10-second "how did today go?" (great / ok / rough) and show "today moved you X% toward <reward>".
- AC-42: When: appears in the app after goal time (or from 18:00 on days without one), at the end of Today.
- AC-43: No extra push: it rides the same once-a-day limit. If the day's nudge was skipped (step already done), the check-in may take that slot ~1h after goal time.
- AC-44: Missed check-ins carry no guilt: next open offers yesterday's in one tap, then drops it.
- AC-45: Rough day: offer to move the open step to the next day with room, or its min version.
- AC-46: Check-in mood stored on the day; weekly review shows the week's pattern.
- AC-47: WebMCP: `get_today`, `set_step_min`, `check_in`; nudge time via set_preferences.

## 6. UI feel and quality
- AC-48: Follow DESIGN.md (Clean look default, accent + rimshot); new surfaces use its tokens, no new palette.
- AC-49: Board is the one loud surface; colour comes from content, as DESIGN.md requires (no decorative colour).
- AC-50: Colour sources: the goal's cover photo (full bleed, the week cover's billboard treatment) + the goal's own hue (`--goal`) as the board's ground wash, phase bars and countdown.
- AC-51: Cover tint: sample the cover's average colour to tint the board ground and reward cards without pictures; goal hue is the fallback with no image or an unreadable one.
- AC-52: Rewards are picture cards: each reward can carry its own image (the flat, the stage, the colleague chat); no image -> a tinted card in the goal hue.
- AC-53: Type: countdown and goal name follow the look's rules (Clean: Libre Caslon numeral for the countdown, Newsreader italic for the "why" lines; Modern: Host Grotesk only).
- AC-54: Progress feels earned: phase path drawn as a route with a "you are here" marker; completed phases fill with the goal hue; phase-complete fires the existing celebration.
- AC-55: Day to day it stays calm: the week strip shows only cover thumbnail + one reward + days left.
- AC-56: DESIGN.md amendment (needed): allow reward images and the board ground wash as content colour/imagery; write it as a named rule.
- AC-57: Motion: phase-complete uses existing celebration; ticks get a short spring; all off under reduced motion.
- AC-58: Quality bar: no layout shift on load, 44px targets, visible focus, light/dark/auto all checked.
- AC-59: Empty states designed (no goals, goal with no phases, quiet day), not blank.
- AC-60: Screenshot check per surface at 390, 768, 1024, 1366 widths, both themes.

## 7. iPad
- AC-61: Today: only phone (760px) and 1100px breakpoints in src/index.css; nothing tuned for tablets.
- AC-62: Landscape (1024+): two panes, goal board left, Today/week right; tick on the right updates progress on the left live.
- AC-63: Portrait (768-1024): board strip on top, week below; day cards 2 columns, not 1.
- AC-64: Split View / Slide Over (320-700): falls back to the phone layout cleanly.
- AC-65: Touch: hover-only controls already have `hover: none` fallbacks; audit new board controls the same way; drag and drop by long-press.
- AC-66: Hardware keyboard: existing command palette and shortcuts work; add shortcuts for Today, board, check-in.
- AC-67: Installed PWA: standalone display, safe-area insets, status bar colour per theme.
- AC-68: Pencil (later): scribble works in text fields by default; no special handling in v1.

## 8. Time estimates and load
- AC-69: Builds on src/capacity.ts: to-dos already take estimates ("90m", "1h30"); dayLoad sums them against an 8h day.
- AC-70: Goal total = sum of its open step estimates; unestimated steps counted and flagged ("12 steps, 3 without time").
- AC-71: Weekly goal budget: hours per week you give each goal (e.g. B1: 5h).
- AC-72: Forecast: remaining hours / weekly budget -> projected finish; board shows "on track" or "~3 weeks past target" and the budget needed to hit it.
- AC-73: Personal day capacity (default 8h, separate for weekend) replaces the fixed default.
- AC-74: Placing a step: day bar shows load; over capacity -> warning + suggested next day with room (new helper in capacity.ts; social.ts nextDayWithRoom is for social lists only).
- AC-75: Curriculum spread (workback) respects both the weekly budget and day capacity.
- AC-76: Across goals: if budgets sum past the week's free hours, say so in the weekly review.
- AC-77: Learn from actuals (later): optional "took" time on done steps to correct estimates.
- AC-78: WebMCP: `forecast_goal`, `set_goal_budget`, `set_day_capacity`; plan_goal refuses to overfill a day unless told.

## 9. Self-hosting
- AC-79: No Netlify: `npm run build` -> static `dist/`, served by our own web server (e.g. Caddy or nginx), optionally in Docker.
- AC-80: Server must send every path to index.html (what netlify.toml's redirect did today).
- AC-81: HTTPS required: install as an app, service worker and push all need it.
- AC-82: Supabase env vars (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY) are baked in at build time.
- AC-83: Add the site's URL to Supabase auth redirect URLs so magic links return to it.
- AC-84: Cache headers: long cache for hashed assets, no cache for index.html and the service worker.
- AC-85: Remove netlify.toml; add Dockerfile + server config + short deploy note in README.

## 10. Agent
- AC-86: Same tools as the person (WebMCP); in-app assistant (src/geminiLive.ts) and outside browser agents alike.
- AC-87: Rule: agent reads freely, proposes changes, writes only after the person agrees (as plan_goal does today); all undoable.
- AC-88: Check-in: assistant asks "how did today go?", saves via `check_in`, reads back progress; rough day -> proposes move or min version.
- AC-89: Nudge tap: opens Today, or the assistant if set ("Start, or swap in the 5-min version?").
- AC-90: Replanning: "I fell behind" -> reads `forecast_goal` + day loads, proposes a spread that respects capacity.
- AC-91: Curriculum: "B1 by June" -> `draft_curriculum`, shown, then `apply_curriculum` on yes.
- AC-92: Weekly review: summarises moods, progress per goal, starving goals, suggests next week's budgets.
- AC-93: Limits: acts only while the app is open; scheduled pushes come from the server, never the agent.
- AC-94: Agent never sends pushes, changes goal times or deletes goals without an explicit ask.

## 11. Journaling
- AC-95: Builds on existing journal pages (PageKind `journal`) and `add_journal_entry` (src/webmcp.ts:2137).
- AC-96: Check-in: after great / ok / rough, optional "anything to note?" line saves to that day's journal entry.
- AC-97: Entries can link to a goal by `goalId`, like items.
- AC-98: Board shows the goal's last 2-3 notes under its rewards ("reflections").
- AC-99: Weekly review: agent summarises the week's notes beside the moods.
- AC-100: Notes are journal blocks, so sync merge covers them (section 4).
- AC-101: WebMCP: `add_journal_entry` gains optional goal; `get_goal_board` returns recent notes.

## Out of scope (v1)
- Calendar changes (personal + work sync parked), multi-user goals.

## Open questions
- One "active" goal in the week strip, or rotate through all?
- Supabase: hosted (free tier) or self-hosted too?
- Default goal time before it's set: weekdays 18:30, weekends 10:00?

## Coverage

| AC | PR | Proof |
| --- | --- | --- |
| AC-68, AC-77 | later, not in v1 | n/a |
| AC-1, AC-23 | #17 | src/board.test.ts "reads target, cover, rewards and phases" |
| AC-3, AC-24, AC-26 | #17 | src/board.test.ts "computes phase progress" |
| AC-8, AC-9, AC-10 | #17 | src/board.test.ts weekSteps suite; src/webmcp.test.ts "proposes this week's steps without placing them" |
| AC-21, AC-100 | existing | src/sync.test.ts, src/merge.test.ts (generic per-block sync and journal merge) |
| AC-22, AC-25, AC-28 | #17 | src/board.test.ts "board merges" suite |
| AC-29 | #17 | src/board.test.ts "reads a goal saved before the board existed" |
| AC-12..AC-20 | #17 | src/webmcp.test.ts reward board tool suites |
| AC-27 | #18 | board reuses Cover (upload, Unsplash, reposition); data-URL pictures on any block are hosted by src/covers.ts (src/covers.test.ts) |
| AC-2, AC-6, AC-37, AC-49, AC-50, AC-52..AC-55 | #18 | observed in the running app at 1280px and 390px: board, empty board with templates, week strip |
| AC-4 | #18 | src/board.test.ts "picks the nearest upcoming target"; observed on the week |
| AC-5 | #18 | observed: board week list "moves you toward"; tag tooltip in src/components/BlockItem.tsx |
| AC-7 | #18 | src/board.test.ts finishedPhases suite |
| AC-51 | #18 | src/components/useTint.ts; amended to one sampled tint |
| AC-69..AC-74, AC-78 | #20 | src/time.test.ts; src/webmcp.test.ts "time and capacity tools"; board forecast observed |
| AC-75 | #20 (budget part) | src/time.test.ts "keeps the week proposal within the weekly budget"; day capacity is enforced when placing (plan_goal), not in the proposal |
| AC-31 (AC-32 dropped) | #20 | src/time.test.ts "goal time"; settings observed |
| AC-33, AC-36, AC-37 (chip), AC-42, AC-43, AC-44, AC-97 | #21 | src/daily.test.ts; webmcp.test.ts "daily tools"; Today screen, smallest-version tick and check-in observed |
| AC-38, AC-98, AC-40, AC-41 | #25 | board habits + notes and Today reward line observed; webmcp.test.ts "close_day check-in" |
| AC-46, AC-99 | #22 | review mood pattern and notes |
| AC-45 | partial | rough-day offer in check_in tool and assistant; UI shows a static line |
| AC-11, AC-76, AC-92, AC-99 | #22 | src/goalReview.test.ts; review panel observed (per-goal done/missed, moods, week's notes) |
| AC-57 (tick spring), AC-59 (quiet day), AC-62, AC-63, AC-64, AC-66 | #23 | observed at 1366×1024 (two panes), 820×1180 (two day columns), 390 dark; ⌥T/⌥W/⌥B |
| AC-67 | main: manifest + safe-area insets, no service worker (upstream's kill switch stays); checked by manifest in the build |
| AC-86..AC-88, AC-90, AC-91, AC-93, AC-94 | #24 | src/geminiLive.test.ts (rules name real tools, cover each flow); webmcp.test.ts "assistant limits"; outside agents get the rules via llms.txt and tool descriptions |
| AC-89 | with #10 (nudge) |
| AC-56 | #18 | DESIGN.md "The Reward Board Rule" |
