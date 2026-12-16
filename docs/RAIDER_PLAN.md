# Raider plan (habits as raiders)

DESIGNED 2026-12-01 (Fable 5.2, Claude app; Jeremy picked each step). **Build A (rules core) BUILT 2026-12-01** (`js/raiders.js`, the inventory earn log in State, `CONFIG.RAIDERS`; Sonnet 5.5): pure rules + data only, NOTHING in the game calls it yet and nothing visible changed. Builds B-E are NOT built.
Builds on the 2026-11-17 design (logged in DECISIONS 2026-11-30 "Also recorded here") and the art rules in ART_STYLE "Category characters, realistic redo".
Read with `docs/MECHANICS.md` "Habits: Positive & Negative" and "Overdue Damage", `docs/NEGATIVE_HABITS_PLAN.md`, `docs/ECONOMY.md` (held inventory) and `docs/DAILY_RECORD_PLAN.md`.

Lines marked **(Jeremy)** are his decisions. Lines marked **(proposed)** are Claude's fill-ins that he has not yet confirmed; confirm or change them before the build that uses them.

## What it is

Tasks stay zombies. **Habits become raiders**: people who come back on a schedule and test whether your defenses have slipped. A raider is never killed. She retreats, and she always comes back. A missed habit costs you an item instead of church health, and you win the item back by keeping the habit.

## Decided rules

From 2026-11-17 **(Jeremy)**:

1. Habit enemies are raiders, not zombies.
2. Raiders retreat when beaten instead of dying.
3. No randomness in any raider outcome (keeps run analysis clean).
4. A missed habit means the raider steals an item: the **most recently earned** one, until items have category tags. Then the item matching the habit's category.
5. Nothing to steal: she damages the church instead.
6. A stolen item can be won back by completing that habit.
7. Theft and recovery are logged as events.

From 2026-12-01 **(Jeremy)**:

8. **The taunt plays only when she wins** (she just stole). When the habit is completed she goes straight to the run. No "driven off" animation.
9. **Build Habit past its time:** she spends up to one hour at the church trying to break in (the two-thrust attack). At the one-hour mark she steals, taunts and runs. Completing the habit inside that hour drives her off with nothing lost.
10. **Church damage in that hour:** none while you hold an item (the theft is the penalty). With nothing to steal she damages the church the way a habit does today. **Her hits still damage the routine the habit belongs to, item held or not (Jeremy 2026-12-01, Build A: "a well built routine will get punished by the pieces that aren't working consistently"); routine damage ends at the hour mark when she steals.** Worked out in `Raiders.damageWindows`.
11. **When she is driven off she drops her loot sack** and it stays on the field where she was completed, so a past day shows at a glance how the habits went.
12. **The sack is a ground object only.** She is never drawn carrying it. A shared drop effect starts behind her body at hip height on the first run frame, falls, lands and settles, then rests as a still. Judge it in a mock beside the nurse's run; the fallback is a per-raider "drop" one-shot drawn in PixelLab (one extra animation per category, the other five untouched).
13. **Break Habit raiders hide in bushes on the right side of the lane.** Each one gets her own bush, spread out so each can be tapped. She does not park beside the church any more (supersedes the 2026-10-13 "parks idle beside the base" position).
14. **Size:** raiders show at the same scale as zombies. The "habits render smaller than tasks" rule is dropped; the look tells them apart.
15. **Win-back:** 3 completions return the item (starting value, balance process). They do not have to be in a row. A miss in between does not reset the count, but she steals your next item as well. An avoided day on a Break Habit counts as a completion.
16. **Categories without raider art yet keep their existing artwork as a placeholder** and follow the raider rules; each switches to its raider when that category is drawn.
17. **A miss still costs points on top of the theft** (Build Habit missed, Break Habit indulged), unchanged from today.
18. **Break Habit indulged with nothing to steal:** points loss only, as today, and no church damage. With an empty inventory every habit behaves exactly as it does today, and an honest "I indulged" can never end a run. Marker: the empty crate by the bush.
19. **If you use your last item mid-hour, she starts damaging the church from that moment** (Jeremy 2026-12-01): what you hold at each moment decides it, and at the hour mark with nothing to steal she simply keeps attacking as a habit does today.
20. **Goal rewards cannot be stolen** (Jeremy 2026-12-01): an Earned Sick Day (and any `notForSale` row) is never taken; she takes the newest shop-sold item instead. Stealable = a held consumable that is sold in the shop.

## Markers left on the field

One marker per habit per day, stored with the day so past days can show them **(Jeremy: the three kinds; details proposed)**.

| Marker | Means | Where it sits |
|---|---|---|
| **Loot sack** | Habit kept (completed, or Break Habit avoided) | Where she stood when completed; by her bush for a Break Habit |
| **Empty supply crate**, tipped over | Habit missed, an item was stolen | At the church where she stood; by her bush for a Break Habit |
| **Raider shield with arrows in it** (PLACEHOLDER art; the shield design is not decided) | Habit missed, nothing to steal, the church took the damage | At the church where she stood |

- **(proposed)** A marker is tappable and opens that habit's entry (for example to un-complete it), the same idea as the open "fallen zombie bodies stay on the lane" question for tasks.
- **(proposed)** Late completion on the same day after a theft: the crate stays (the item was taken), and the completion counts as 1 of the 3 win-back completions. Late completion after church damage with nothing stolen: the marker is a sack.
- **(proposed)** On the completion that returns an item, the dropped sack is the one holding it (a small item glint on the sack).

## What a raider does (animation to state)

Health nurse set, already in PixelLab: idle 8, sneak walk 8, attack 16 (two thrusts), taunt 14, run 6. Canvas 96x80, anchored by the feet, drawn facing right, flipped toward the church; the run is shown unflipped so she runs away.

**Build Habit**

| Moment | Animation | Game effect |
|---|---|---|
| Before its time | Sneak walk along the lane by due time (same position math as today) | None |
| At the church, time passed, habit open | Attack loop | Item held: no damage, one-hour clock runs. No item: church damage as today |
| Habit completed (any time before the theft) | Run + sack drop effect | Points and XP as today; sack marker |
| One-hour mark, item held | Taunt, then run | Item stolen; crate marker; theft event |
| Day closes, no item was held, never completed | Run (no taunt) | Shield marker |

**Break Habit**

| Moment | Animation | Game effect |
|---|---|---|
| All day | Idle behind her own bush, head and shoulders showing | None |
| Tempting time arrives | Bush rustles; the existing "Time's up" popup | None |
| "I indulged" | Steps out, taunt, runs off to the right | Item stolen; crate by the bush. Points loss as today (rule 17) |
| Avoided (popup or the next morning's check) | Slips away | Sack by the bush; counts toward win-back |

Carried over unchanged **(proposed)**: streak fire, the priority outline, the selected / started ground ring, ice from a running work timer, Skip Day / Sick Day / Cheat Day tokens. An excused day records no theft, leaves no marker and does not count toward win-back.

**A raider holding one of your items** shows a small item badge at her feet (the same feet-anchored overlay slot as the goal token) on every visit until it is won back. Tap her to see what she holds and how many completions are left.

## Bushes (Break Habit)

- One shared bush sprite, drawn in front of the raider. Sized so only her head and shoulders show at 2x.
- Dealt across the three ground lanes on the right side and staggered so the tap targets do not overlap.
- **(proposed)** On a narrow phone, bushes past a set number stack into one bush with a count; tapping it lists them. The number is a layout constant, to be set from a mock.
- **TO CHECK in code before Build D:** how the right edge behaves with the time slider and with the "overflow waits offscreen right" rule, so bushes never sit on top of newly spawned enemies.

## Balance numbers (THEORY; change only through the balance-tuning process)

| Number | Starting value | Note |
|---|---|---|
| Break-in time before the theft | 60 min | Reuses the existing "gets inside the base after 1 hour" point |
| Win-back completions | 3 | Not in a row |
| Church damage with nothing to steal | Today's habit damage, unchanged | 1 HP per `DAMAGE_INTERVAL_MS` from arrival |

**Known balance risk:** rule 10 means a player who always holds at least one item takes no church damage from habits at all, and a cheap item (a Medium Pushback is 10 pts) could be held as a shield. Look at this first in the tuning pass (options: a minimum item value, or the theft taking more than one cheap item).

## Data (additive only; proposed)

- **Inventory order (BUILT, Build A).** `inventory` is `{ shopItemId: heldCount }` and keeps no order, so "most recently earned" has a log: root save `inventoryLog: [{ id, at }]`, one row per held unit, oldest first. It is kept in step INSIDE `State.setPlayerInventory` (`Raiders.reconcileLog`), so every way an item arrives or leaves is covered with no call-site changes: a gain appends the newest rows, a use / loss drops the NEWEST rows of that id. `at` = ms, or `null` when unknown (an old save with no log is filled in item-id order). A new run empties it with the inventory; `startNextRun` keeps the rows of kept (`keptAcrossRuns`) items. Additive, no schema bump. Saved by `getPersistableState`, restored before the inventory.
- **Stolen items** (rules BUILT in `Raiders.addStolen / advanceWinBack / undoWinBackStep`; NOT yet stored on the habit, Build B wires it) on the habit definition: `stolen: [{ itemId, at, progress }]` (oldest first; a completion advances the oldest entry; at 3 the item returns to `inventory`).
- **Run end:** the held inventory already resets with the run, so stolen items are lost with it unless the item is `keptAcrossRuns` (those return to the player).
- **Daily record:** `raid` = `{ kept, stolen, hit, back }` counts, plus `marks: [{ habitId, kind: 'sack' | 'crate' | 'shield', x, lane }]` so past days can draw the markers. Old days have no field and read as empty.
- **Un-completing** a habit takes back that day's win-back step; if that step had returned an item, the item goes back to the raider.
- **Away from the game:** the catch-up resolves each habit by the clock alone (arrival + 60 min with no completion = theft at that time), so the result is the same whether the game was open or not.

## Art list

**Per category (raider):** the five animations above. Nothing new for the Health nurse.

**Shared, drawn once:**

| Piece | Form | Status |
|---|---|---|
| Loot sack | Still + drop effect (overlay, like the spore pop) | Shared effect PICKED for now (2026-12-01 mock); code-drawn draft in `_source/realistic/raider_shared/`, final frames to be redrawn |
| Empty supply crate | Still | To draft |
| Raider shield with arrows | Still | PLACEHOLDER until the shield design is decided |
| Bush | Still, front layer; rustle by a short strip or a CSS shake | To draft |
| Held-item badge | Small feet-anchored icon | To draft |

All shared pieces follow the art rules: muted and weathered, raiders own red and the black armor look, nothing cartoonish.

## Build order (one build per session)

- **Build A, rules core: BUILT 2026-12-01 (Sonnet 5.5).** Pure `js/raiders.js` (`reconcileLog`, `pickStolen` / `hasStealable` / `steal`, `evaluateBuildHabit` for the phase at any moment, `damageWindows` for the routine / church damage split over any stretch of time (live tick and away catch-up share it, so the result never depends on the game being open), `breakHabitOutcome`, `addStolen` / `advanceWinBack` / `undoWinBackStep` / `completionsLeft` / `returnedAtRunEnd`, `buildHabitMarker`), the inventory earn log in State, `CONFIG.RAIDERS` (`BREAK_IN_MS` 60 min, `WIN_BACK_COMPLETIONS` 3), `test/raiders.test.js` (52 tests). Nothing visible changes and no loop / damage / habit code was touched. **Build B must:** call `evaluateBuildHabit` / `damageWindows` from `js/loop.js` and the two catch-up paths in `js/damage.js` (church hit only when `churchMs`, routine hit when `routineMs`), store `stolen` and the day's `raid` step on the habit, record the theft event, and make the theft call `Raiders.steal` then `State.setPlayerInventory(result.newInventory)`.
- **Build B, Build Habit raiders:** the Health raider atlas, the behaviour table above for Build Habits, sack drop effect, taunt and run, item badge, notices.
- **Build C, markers:** sack / crate / shield on the lane, the daily record `raid` field, markers on past days, tap to open the habit.
- **Build D, Break Habit bushes:** bushes on the right, rustle, the indulged / avoided outcomes.
- **Build E:** "How Deadline works" copy, wording check, the balance-tuning pass.

## Open questions

1. **Shield design** for the nothing-to-steal marker.
2. ~~**Sack drop**~~ **PICKED FOR NOW 2026-12-01 (Jeremy, after the mock): the SHARED effect.** Mock: artifact "Sack Drop Mock" (the Health raider's real run frames + a code-drawn sack); sources `Assets/Heroes/_source/realistic/raider_shared/` (`sack_sheet_6f_20x16.png`: tumble x3, land squash, hop, rest; `dust_sheet_3f_12x6.png`). Timing: starts on her first run frame behind her hip, falls about 230 ms keeping about 90% of her run speed, skids up to 9 px, squash, one 3 px hop, squash, rest; contact shadow falls left. The fall frames are rotated / squashed copies of one drawing, so redraw them by hand (PixelLab) before wiring. Re-check against the next category's raider; the per-raider PixelLab one-shot stays the fallback.
3. ~~**Routine health**~~ **RESOLVED 2026-12-01 (Build A):** that "inside the base after 1 hour" rule was never built as a separate step: every overdue hit damages the church AND the owning routine from arrival (`js/loop.js`, `Damage.applyOfflineDamage`). Jeremy's call: a raider keeps damaging the routine (not the church) while she holds an item hostage, until she steals at the hour mark.
4. **Zombies:** goo explosion vs fall-and-stay is still open and separate from this plan.
5. **Decoy theft (raised 2026-12-16; DECISIONS 2026-12-16 (economy)):** she takes the most recently earned shop item, so a 5-pt token bought just before a miss protects a 200-pt one. Needs a rule before Build B (e.g. she takes the most valuable item, or the newest item more than a day old). The purchase undo is blocked while she is at the church for the same reason.
