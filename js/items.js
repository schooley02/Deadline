/**
 * Items — task/habit completion lifecycle (Milestone 2 extraction, session 10,
 * 2026-07-18).
 *
 * RESCOPED SESSION: this was never part of the 11-session UI extraction plan
 * (docs/UI_EXTRACTION_PLAN.md covers DOM-rendering clusters A-G only). A fresh
 * Grep during session 10's planning found ~700-800 lines of core game logic
 * still sitting directly in script.js that no prior session had touched —
 * this is `items.js`/`state.js` scope from docs/ARCHITECTURE.md's target
 * layout. Jeremy's call: extract now rather than defer, split across three
 * sessions (see ROADMAP.md) to keep the one-system-per-session rule. This is
 * session 10's slice — the most self-contained of the three (touches
 * activeItems/completedItems/player stats only, no game-loop timing).
 *
 * Extracted: `createTaskItemData`, `completeItem`, `removeItem`,
 * `uncompleteItem`, `markAsOverdue`, `recomputeOverdueStateAfterEdit`.
 * These six call each other directly (module-internal) where the original
 * code did — e.g. `completeItem`'s fade-out setTimeout calls `removeItem`,
 * `uncompleteItem` and `recomputeOverdueStateAfterEdit` both call
 * `markAsOverdue`.
 *
 * DEPENDENCY NOTES:
 * - `activeItems` is a plain reference — matches agendaListDeps()'s
 *   established "stable binding" precedent (session 6-7), even though it's
 *   reassigned on new-game reset.
 * - `completedItems`/`definedHabits` are GETTERS — both are REASSIGNED
 *   elsewhere in script.js (new-game reset, restoreGameState), matching the
 *   precedent from agendaList.js part 2 / routineViews.js.
 * - `gameIsOver` is a GETTER (`isGameOver: () => gameIsOver`) for the same
 *   reason js/spawning.js and js/ui/agendaList.js use one: this module's
 *   effects (e.g. completeItem bailing out) must see live state, not a
 *   snapshot from when the deps object was built.
 * - `playerXP`/`playerPoints` get accessor pairs (getPlayerXP/setPlayerXP,
 *   getPlayerPoints/setPlayerPoints) rather than plain values, following
 *   js/damage.js's precedent for script.js-owned state that a module needs
 *   to WRITE (baseHealth/gameIsOver there; playerXP/playerPoints here) —
 *   ownership stays in script.js, this module just gets read/write access.
 * - `gameScreenWidth`/`baseWidth`/`enemyWidth`/`habitEnemyWidth` are plain
 *   values rebuilt fresh in script.js's itemsDeps() on every call, matching
 *   js/damage.js's damageDeps() comment: these aren't resolved until
 *   initGame() runs, so a deps object built once at module-load time would
 *   be stale.
 * - `Habits` (applyHabitCompletion/applyHabitUncompletion/applyHabitOverdue)
 *   and `CONFIG` (HABIT_RATE_WINDOW/MIN_SAMPLE/TIERS — the rate-based bonus,
 *   session 16) are called as bare stable globals — both are fully-extracted
 *   modules guaranteed loaded first, matching the CONFIG/Clock/Modal/Routines
 *   convention elsewhere in js/. `habitStreakBonusThreshold` still arrives via
 *   deps but is now VISUAL-only (the high-streak/on-fire class), not points.
 * - Everything else (handleEnemyClick, createListItem, sortAndRenderActiveList,
 *   resetAllSubTaskCheckboxes, updateTaskCountDisplay, renderCompletedItems,
 *   updatePlayerDisplays, checkPlayerLevelUp, saveGame,
 *   calculateTimelineXWithClustering, getSubTaskClusterOffset,
 *   getItemTopPosition) arrives as plain function-reference deps — all are
 *   still script.js-scoped (many are themselves thin wrappers over other
 *   already-extracted modules).
 *
 * FLAGGED, NOT FIXED: `uncompleteItem` hand-builds the enemy sprite DOM
 * element (classes, dimensions, click handler) instead of reusing
 * `Spawning.addItemToGame`/`resolveEnemyVisual`, which already do this
 * correctly and are the only other place this construction happens. This is
 * pre-existing duplication, extracted verbatim — consolidating it is a
 * separate, real refactor (behavior-risk: `addItemToGame` pushes into
 * activeItems itself, which `uncompleteItem` also does manually, so
 * reconciling the two needs its own careful session), not bundled into this
 * code-motion extraction. See docs/DECISIONS.md.
 */
const Items = (() => {

    // [P1-DATA-005] session 27/28 — the single canonical definition of "this
    // item is a negative-habit lurker": never advances, never goes overdue,
    // never damages the base (see docs/NEGATIVE_HABITS_PLAN.md sub-session 2a,
    // DECISIONS.md session 26's A2 model). markAsOverdue below uses it
    // directly (same file, no cross-module reference needed); js/loop.js and
    // js/damage.js — which load BEFORE this file and can't reference `Items`
    // as a bare global at definition time, plus have their own pure-function/
    // deps-only conventions — receive it as an injected `isNonThreatening`
    // collaborator (see loopDeps()/damageDeps() in script.js) rather than
    // duplicating the check, so there is still exactly one implementation.
    // KO ghosts (2026-10-25, docs/DESIGN_QUESTIONS_KO_EDIT_TIMER.md): a KO'd
    // routine's items stay as inert, completable ghosts (`item.koGhost`). They
    // ride this same seam, so they never go overdue, never damage the base or
    // routine (live loop + both catch-up paths), record no miss, and are
    // excluded from the time-slider preview — one definition, no new guards.
    function isNonThreatening(item) {
        return (item.type === 'habit' && item.isNegative === true) || item.koGhost === true;
    }

    // DOM half of the ghost look (2026-10-25): fade class + 💤 badge on the
    // canvas sprite, fade class on the agenda row, and no overdue styling while
    // a ghost. Idempotent; call after flipping `item.koGhost` either way, and
    // after (re)building an element for a restored ghost. A reviving
    // non-lurker also drops the parked-idle class it picked up as a ghost.
    function syncGhostLook(item) {
        const on = item.koGhost === true;
        const el = item.element;
        if (el && el.classList) {
            el.classList.toggle('ko-ghost', on);
            const existing = el.querySelector ? el.querySelector(':scope > .ko-ghost-badge') : null;
            if (on && !existing && typeof document !== 'undefined') {
                const badge = document.createElement('span');
                badge.className = 'ko-ghost-badge';
                badge.textContent = '\u{1F4A4}';
                el.appendChild(badge);
            } else if (!on && existing) {
                existing.remove();
            }
            if (on) el.classList.remove('enemy-at-base');
            if (!on && !isNonThreatening(item)) el.classList.remove('lurker-parked');
        }
        const row = item.listItemElement;
        if (row && row.classList) {
            row.classList.toggle('ko-ghost-list-item', on);
            if (on) row.classList.remove('overdue-list-item');
        }
    }

    // Points a ghost completion pays (CONFIG.KO_GHOST_POINTS_FACTOR; XP and the
    // habit success occurrence are unchanged). Non-ghosts pass through.
    function ghostAdjustedPoints(item, points) {
        if (!item || item.koGhost !== true) return points;
        return Math.round(points * CONFIG.KO_GHOST_POINTS_FACTOR);
    }

    // --- Frozen routine slots ("Frozen routine slots + recovery" ticket,
    // sub-session 1, 2026-07-19; see js/frozenSlots.js + docs/ROUTINES.md).
    //
    // Both helpers are no-ops for a standalone negative habit
    // (habitDef.routineId == null) — there's no routine to freeze, and debt
    // + streak already punish a standalone lapse. `deps.definedRoutines` is
    // OPTIONAL — existing deps objects (and every pre-existing test) that
    // don't build one simply see no routine and no-op, matching the
    // "collaborator omitted -> inline equivalent" precedent js/damage.js set
    // in session 28 rather than requiring every call site to be touched.
    function findOwningRoutine(habitDef, deps) {
        if (!habitDef || habitDef.routineId == null) return null;
        const definedRoutines = typeof deps.definedRoutines === 'function' ? deps.definedRoutines() : [];
        return (definedRoutines || []).find(r => r.id === habitDef.routineId) || null;
    }

    // Call after recording a FAILURE (indulged) occurrence for a negative
    // habit — checks whether it just hit the freeze threshold and, if so,
    // sets the owning routine's frozenState. A routine that's already frozen
    // (by this habit or another) is left alone — freezing doesn't "stack" or
    // reset frozenAt, and (per the guard below) never re-fires the notice.
    //
    // Sub-session 3 (2026-07-19): `deps.onRoutineFrozen(routine, habitDef)` is
    // an OPTIONAL notification collaborator, called exactly once on the
    // unfrozen -> frozen transition (never while already frozen, since the
    // guard above returns before this point on every subsequent call). Same
    // "no-op if the deps collaborator is omitted" precedent as
    // `deps.definedRoutines` itself — existing tests that don't pass it are
    // unaffected.
    function maybeFreezeRoutine(habitDef, deps) {
        if (!habitDef.isNegative) return;
        const routine = findOwningRoutine(habitDef, deps);
        if (!routine || routine.frozenState) return;
        if (FrozenSlots.shouldFreeze(habitDef.occurrenceHistory, CONFIG.FREEZE_THRESHOLD_DAYS)) {
            routine.frozenState = FrozenSlots.buildFrozenState(habitDef.id, new Date());
            if (typeof deps.onRoutineFrozen === 'function') {
                deps.onRoutineFrozen(routine, habitDef);
            }
        }
    }

    // [P2-UI-009] session 59: call after a habit definition's streak has
    // just been updated by a LIVE player action (completeItem, or the
    // check-in "avoided" outcome) — never from the silent restore-time
    // auto-resolve path (settleStaleRecurringInstance), which stays quiet by
    // simply not calling this, same as it already skips onRoutineFrozen-style
    // notices. Habits.crossedStreakThreshold does the actual pure detection;
    // this is just the deps-collaborator dispatch, mirroring
    // deps.onRoutineFrozen above (optional — omitted in tests, no-op).
    function notifyStreakMilestone(habitDef, oldStreak, deps) {
        if (typeof deps.onStreakMilestone !== 'function') return;
        const crossed = Habits.crossedStreakThreshold(
            oldStreak, habitDef.streak,
            [CONFIG.HABIT_STREAK_BONUS_THRESHOLD, CONFIG.HABIT_STREAK_STRONG_THRESHOLD]
        );
        if (crossed == null) return;
        const tier = crossed >= CONFIG.HABIT_STREAK_STRONG_THRESHOLD ? 'blazing' : 'fire';
        deps.onStreakMilestone(habitDef.name, habitDef.streak, tier, habitDef.category); // category: its zombie shows in the notice (2026-11-09)
    }

    // Call after recording a SUCCESS (avoided) occurrence for a negative
    // habit — recovery path 2 (docs/ROUTINES.md): checks whether it just hit
    // the avoidance-recovery threshold and, if so, clears frozenState. Only
    // clears a freeze that THIS habit caused — a routine frozen by a
    // DIFFERENT negative habit it owns is untouched (that habit has its own
    // recovery to earn).
    function maybeRecoverRoutine(habitDef, deps) {
        if (!habitDef.isNegative) return;
        const routine = findOwningRoutine(habitDef, deps);
        if (!routine || !routine.frozenState || routine.frozenState.frozenBy !== habitDef.id) return;
        if (FrozenSlots.shouldRecoverByAvoidance(habitDef.occurrenceHistory, CONFIG.RECOVERY_AVOIDED_DAYS)) {
            routine.frozenState = null;
        }
    }

    // --- Hero/routine XP ([P1-UI-006] sub-session 1, 2026-07-19 session 41;
    // js/heroes.js + docs/HEROES_PLAN.md). A routine earns XP when a member
    // item completes; frozen/inactive routines earn nothing
    // (FrozenSlots.isRoutineSuspended — the session-36 "no XP while frozen"
    // no-op finally has something to suspend). Heroes + FrozenSlots called as
    // bare stable globals, `deps.definedRoutines` optional (no-op when
    // omitted), matching this module's existing conventions.

    // The routine that owns an ITEM (not just a habit def): habit instances
    // via habitDef.routineId (findOwningRoutine), routine-task instances via
    // taskDefinitionIds membership. Standalone items -> null.
    function findRoutineForItem(item, deps) {
        if (item.type === 'habit') {
            const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
            return habitDef ? findOwningRoutine(habitDef, deps) : null;
        }
        if (item.type === 'task' && item.definitionId != null) {
            const definedRoutines = typeof deps.definedRoutines === 'function' ? deps.definedRoutines() : [];
            return (definedRoutines || []).find(r => (r.taskDefinitionIds || []).includes(item.definitionId)) || null;
        }
        return null;
    }

    // Routine TASK occurrence history (High school v2 step 0, 2026-10-31,
    // Jeremy: "anything inside a routine, habit or task, should count toward
    // the stars rating"). A routine task definition keeps the same
    // { date, success } occurrenceHistory a habit does, written at the same
    // moments: a MISS when the instance goes overdue (markAsOverdue) or is
    // still undone at rollover with no entry yet (settleStaleRecurringInstance),
    // a SUCCESS on completion (a late completion overwrites that day's miss,
    // the habit rule), and the day's entry removed on uncompletion. Keyed to
    // the instance's originalDueDate. Trimmed to CONFIG.HERO_STAR_RATE_WINDOW
    // (the only reader is Heroes.completionRate). `deps.definedTasks` is an
    // optional getter (script.js passes window.definedTasks); omitted -> no-op.
    function routineTaskDefFor(item, deps) {
        if (!item || item.type !== 'task' || item.definitionId == null || item.parentId) return null;
        if (typeof deps.definedTasks !== 'function') return null;
        return (deps.definedTasks() || []).find(def => def.id === item.definitionId) || null;
    }

    function recordRoutineTaskOccurrence(item, success, deps) {
        const taskDef = routineTaskDefFor(item, deps);
        if (!taskDef || !item.originalDueDate) return;
        taskDef.occurrenceHistory = Habits.recordOccurrence(
            taskDef.occurrenceHistory, Habits.toOccurrenceDate(item.originalDueDate), success,
            CONFIG.HERO_STAR_RATE_WINDOW
        );
    }

    function removeRoutineTaskOccurrence(item, deps) {
        const taskDef = routineTaskDefFor(item, deps);
        if (!taskDef || !item.originalDueDate || !Array.isArray(taskDef.occurrenceHistory)) return;
        taskDef.occurrenceHistory = Habits.removeOccurrence(
            taskDef.occurrenceHistory, Habits.toOccurrenceDate(item.originalDueDate)
        );
    }

    function hasRoutineTaskOccurrence(item, deps) {
        const taskDef = routineTaskDefFor(item, deps);
        if (!taskDef || !item.originalDueDate) return false;
        const dateStr = Habits.toOccurrenceDate(item.originalDueDate);
        return (taskDef.occurrenceHistory || []).some(o => o && o.date === dateStr);
    }

    // Award routine XP for a routine-owned completion, STAMPING the awarded
    // amount on the item (`item.routineXpAwarded` — persists wholesale like
    // every other item field) so refundRoutineXpForItem can mirror it
    // EXACTLY. The stamp, not a re-check of current conditions, is what the
    // refund trusts — otherwise a freeze/deactivation between complete and
    // uncomplete would break refund symmetry, the same asymmetry class as
    // the old streak-bonus refund bug (see DECISIONS.md 2026-07-18).
    function awardRoutineXpForItem(item, deps) {
        const routine = findRoutineForItem(item, deps);
        if (!routine || FrozenSlots.isRoutineSuspended(routine)) return;
        const amount = Heroes.xpAmountFor(item.type, CONFIG);
        const result = Heroes.applyXpDelta(routine.xp || 0, amount, CONFIG.ROUTINE_LEVEL_XP_THRESHOLDS);
        routine.xp = result.xp;
        routine.level = result.level;
        item.routineXpAwarded = amount;
        // [P2-UI-013] session 62: also stamp WHICH routine earned it, so the
        // refund stays symmetric even if the definition is transferred to
        // another routine between complete and uncomplete (findRoutineForItem
        // re-resolves at refund time and would otherwise debit the NEW owner,
        // which never earned this XP). Additive field, no schema bump —
        // absent on pre-existing stamps, with a findRoutineForItem fallback
        // in refundRoutineXpForItem.
        item.routineXpRoutineId = routine.id;
        // Level-up FX (hero sub-session 5): optional, DOM-free collaborator (same pattern as onRoutineKo).
        if (result.leveledUp && typeof deps.onRoutineLevelUp === 'function') deps.onRoutineLevelUp(routine);
    }

    // Reverse a prior award off the stamp — unconditional (no suspension
    // check; see awardRoutineXpForItem). No stamp = nothing was awarded
    // (standalone item, or completed while frozen) = nothing to refund.
    function refundRoutineXpForItem(item, deps) {
        const amount = item.routineXpAwarded;
        if (!amount) return;
        // Prefer the earning routine's id stamped at award time ([P2-UI-013]
        // session 62) — see awardRoutineXpForItem. Fall back to re-resolving
        // ownership for stamps written before the id existed.
        const stampedRoutineId = item.routineXpRoutineId;
        delete item.routineXpAwarded;
        delete item.routineXpRoutineId;
        const definedRoutines = typeof deps.definedRoutines === 'function' ? (deps.definedRoutines() || []) : [];
        const routine = (stampedRoutineId && definedRoutines.find(r => r.id === stampedRoutineId))
            || findRoutineForItem(item, deps);
        if (!routine) return;
        const result = Heroes.applyXpDelta(routine.xp || 0, -amount, CONFIG.ROUTINE_LEVEL_XP_THRESHOLDS);
        routine.xp = result.xp;
        routine.level = result.level;
    }

    // Award for the two habit-def-only completion sites (check-in 'avoided',
    // rollover auto-avoid) — no item survives those paths and neither can
    // ever be un-done, so there's nothing to stamp.
    function awardRoutineXpForHabitDef(habitDef, deps) {
        const routine = findOwningRoutine(habitDef, deps);
        if (!routine || FrozenSlots.isRoutineSuspended(routine)) return;
        const result = Heroes.applyXpDelta(routine.xp || 0, Heroes.xpAmountFor('habit', CONFIG), CONFIG.ROUTINE_LEVEL_XP_THRESHOLDS);
        routine.xp = result.xp;
        routine.level = result.level;
        if (result.leveledUp && typeof deps.onRoutineLevelUp === 'function') deps.onRoutineLevelUp(routine);
    }

    // --- Routine health damage + KO ([P1-UI-006] sub-session 2, 2026-07-19;
    // see docs/HEROES_PLAN.md fork 2). The base-damage tick path (live loop +
    // both catch-up paths in js/damage.js/js/loop.js) also damages the
    // breaching item's owning routine — same findRoutineForItem lookup the
    // XP wiring above uses, so standalone items (no owning routine) are
    // unaffected. Damage.js/Loop.js load BEFORE this file and can't
    // reference Items as a bare global, so THEY receive this as an injected
    // `damageRoutineForItem` collaborator (isNonThreatening precedent);
    // js/loop.js itself loads AFTER items.js and calls it directly.
    //
    // At 0 health the routine is knocked out: `koState` is set, it's
    // auto-deactivated (decided in-session: reuse `clearActiveInstancesForRoutine`
    // directly rather than `Routines.toggleRoutineActive` — the toggle
    // wrapper's slot-limit alert/spawn-generation concerns don't apply to an
    // automatic KO, and the recall is the actual "existing machinery" the
    // plan asks to reuse), and a one-time notice fires
    // (`deps.onRoutineKo`, optional, `onRoutineFrozen` precedent). The
    // `routine.koState` guard makes this idempotent — a routine already KO'd
    // can't be damaged or re-KO'd again (its members were just recalled, so
    // in practice nothing should fire again same-tick, but belt-and-suspenders
    // matches the frozen-routine "don't re-notify" guard).
    //
    // Decided in-session (see DECISIONS.md): offline/live-gap catch-up damage
    // CAN KO a routine, same as it can damage the base — the per-item
    // lifetime cap already bounds how much any single item can contribute,
    // so there's no unbounded-punishment risk from being away a long time.
    function damageRoutineForItem(item, amount, deps) {
        const routine = findRoutineForItem(item, deps);
        if (!routine || routine.koState) return;

        const currentHealth = (typeof routine.health === 'number') ? routine.health : CONFIG.ROUTINE_MAX_HEALTH;
        routine.health = Heroes.applyRoutineDamage(currentHealth, amount);

        // Hurt FX ([P1-UI-006] sub-session 5): optional, DOM-free — fires
        // on every real damage tick, including the one that KOs. Same
        // optional-collaborator pattern as onRoutineKo below.
        if (typeof deps.onRoutineDamaged === 'function') deps.onRoutineDamaged(routine);

        if (Heroes.shouldKo(routine.health)) {
            routine.koState = { koAt: Date.now() };
            routine.isActive = false;
            // KO ghosts (2026-10-25): the routine's items STAY as inert
            // completable ghosts instead of being recalled. Falls back to the
            // old pure removal when the ghost collaborator isn't supplied
            // (older deps objects / tests).
            if (typeof deps.ghostifyActiveInstancesForRoutine === 'function') {
                deps.ghostifyActiveInstancesForRoutine(routine.id);
            } else if (typeof deps.clearActiveInstancesForRoutine === 'function') {
                deps.clearActiveInstancesForRoutine(routine.id);
            }
            recordDaily(deps, 'ko', {}); // daily record (D2)
            if (typeof deps.onRoutineKo === 'function') {
                deps.onRoutineKo(routine);
            }
        }
    }

    // --- Run-history damage attribution (Run history sub-session 2,
    // 2026-07-19 session 53; docs/RUN_HISTORY_PLAN.md). Same shape as
    // damageRoutineForItem immediately above (this precedent), reusing the
    // same findRoutineForItem lookup so blame rows carry the correct
    // routineId. Damage.js/loop.js receive this as an injected
    // `recordRunDamage` collaborator (optional -> no-op, matching every
    // other collaborator in this file); loop.js itself loads AFTER items.js
    // and can call it directly.
    // Daily record seam (D2, 2026-10-27, docs/DAILY_RECORD_PLAN.md). `recordDaily`
    // is an OPTIONAL collaborator (script.js wires State.bumpToday), tolerated
    // when absent like every other optional dep so old test deps keep working.
    // kind: 'lurker' = a negative habit (avoided = a win but not a "done" item).
    // Late for the Clock tower: it went overdue, or it was pushed back inside its last 4 hours
    // (`item.pushedLate`, set by the pushback handlers; grace and calm moves never set it).
    function dailyIsLate(item) {
        return item.isOverdue === true || item.pushedLate === true;
    }
    function dailyKindFor(item) {
        if (item.type === 'habit') return item.isNegative === true ? 'lurker' : 'habit';
        return item.parentId ? 'subtask' : 'task';
    }
    function recordDaily(deps, event, payload) {
        if (deps && typeof deps.recordDaily === 'function') deps.recordDaily(event, payload);
    }
    // Daily record v9 (priority slots): does this completed / un-completed task count toward a priority set of three?
    function dailyTakesPrioritySlot(item, deps) {
        try {
            return typeof PrioritySlots !== 'undefined' && PrioritySlots.takesSlot(item, priorityParentOf(item, deps));
        } catch (err) { return false; }
    }
    // Momentum Build A (2026-11-11, daily record v14): a priority finish only DEFENDS the night when the task was at least
    // CONFIG.MOMENTUM.MIN_PRIORITY_AGE_MS old when it was finished (a task made and finished within minutes does not). Only meaningful with
    // `pri`; an item with no creation time (an older save) counts.
    function dailyPriorityQualifies(item, atMs) {
        try {
            if (typeof Momentum === 'undefined') return true;
            const min = (typeof CONFIG !== 'undefined' && CONFIG.MOMENTUM) ? CONFIG.MOMENTUM.MIN_PRIORITY_AGE_MS : undefined;
            return Momentum.priorityQualifies(item && item.creationTime, atMs, min);
        } catch (err) { return true; }
    }
    // Habit Goals Build 3 (2026-11-01): the optional "How much?" of an Amount goal rides on the answered entry as
    // `goalActual`. A Time goal's How much? is the logged time (plan Decision 14), so it never lands here. Only a valid,
    // non-negative number is kept; anything else leaves the entry untouched.
    function applyGoalActual(entry, habitDef, opts) {
        if (!entry || !opts || typeof opts.actual !== 'number' || !Number.isFinite(opts.actual) || opts.actual < 0) return;
        const goal = Habits.goalOf(entry.goal ? entry : habitDef);
        if (goal.type === 'amount') entry.goalActual = Math.round(opts.actual * 100) / 100;
    }
    // Daily record v5: one goal entry per answered habit that has a goal. `met` is the player's own answer (done / Resisted =
    // true, Slipped = false), never computed from the number. The instance's own goal wins, else the habit definition's.
    function recordGoalAnswer(entry, habitDef, met, deps) {
        if (typeof GoalCheck === 'undefined' || !habitDef) return;
        const goal = Habits.goalOf(entry && entry.goal ? entry : habitDef);
        const rec = GoalCheck.goalRecord(goal, met, GoalCheck.actualFor(entry, goal));
        if (rec) recordDaily(deps, 'goal', Object.assign({ habitId: habitDef.id }, rec));
    }
    // Routine id for the daily record's attendance tally (village High school, 2026-10-30). null = a standalone item,
    // or the lookup deps are unavailable. Never throws: a stats lookup must not break a completion or a tick.
    // Goals Build A (2026-11-05, docs/GOALS_PLAN.md): a finished (+1) or un-finished (-1) task / habit tells the player's goals, which
    // count it toward any linked target. `deps.onGoalProgress` is OPTIONAL (script.js wires State.applyGoalCompletion); item fields
    // `goalId` / `goalTargetId` mark a one-off task made by a goal's linked target, the routine / habit ids reach recurring links.
    function goalProgress(item, deps, dir) {
        if (!deps || typeof deps.onGoalProgress !== 'function') return;
        try {
            deps.onGoalProgress({
                goalId: item.goalId != null ? item.goalId : null,
                goalTargetId: item.goalTargetId != null ? item.goalTargetId : null,
                type: item.type,
                definitionId: item.definitionId != null ? item.definitionId : null,
                routineId: dailyRoutineId(item, deps),
            }, dir);
        } catch (e) { console.error('Deadline: goal progress failed', e); }
    }
    function dailyRoutineId(item, deps) {
        try {
            const routine = findRoutineForItem(item, deps);
            return routine ? routine.id : null;
        } catch (e) { return null; }
    }
    function dailyRoutineIdForDef(habitDef, deps) {
        try {
            const routine = findOwningRoutine(habitDef, deps);
            return routine ? routine.id : null;
        } catch (e) { return null; }
    }

    function recordRunDamageForItem(item, amount, nowMs, deps) {
        if (typeof deps.getCurrentRunStats !== 'function') return;
        const routine = findRoutineForItem(item, deps);
        RunStats.recordDamage(
            deps.getCurrentRunStats(), item, amount, nowMs, routine ? routine.id : null
        );
    }

    // Optional START time (2026-11-01, Jeremy). The form's Start box is a time of day on the
    // same date as the due date. Returns a Date, or null when blank/invalid/not strictly
    // before the (final) due time -- null means "no work window", i.e. the old behaviour.
    function resolveStartDateTime(dueDateStr, startTimeStr, dueDateTime) {
        if (!dueDateStr || !startTimeStr || !(dueDateTime instanceof Date) || isNaN(dueDateTime.getTime())) return null;
        const start = new Date(`${dueDateStr}T${startTimeStr}`);
        if (isNaN(start.getTime()) || start.getTime() >= dueDateTime.getTime()) return null;
        return start;
    }

    // "Anytime" tasks (2026-11-02, Jeremy; DECISIONS 2026-11-02 night): a task due by 11:59 PM on its date, the same
    // time an Anytime habit uses. `item.anytime === true` (absent = false, additive, no schema bump). It only means
    // anything while the due time is exactly 23:59, so a later move that lands anywhere else drops it.
    const ANYTIME_DUE_TIME = '23:59';
    function isAnytimeTask(item) {
        return !!item && item.type === 'task' && item.anytime === true;
    }
    function isAnytimeDueTime(date) {
        return date instanceof Date && !isNaN(date.getTime()) && date.getHours() === 23 && date.getMinutes() === 59;
    }
    // Call after ANY due-time change: keeps the flag only while the due time is still 23:59.
    function syncAnytimeFlag(item) {
        if (item && item.anytime === true && !isAnytimeDueTime(item.dueDateTime)) delete item.anytime;
        return item;
    }

    // --- Priority slots (2026-11-04, docs/PRIORITY_SLOTS_PLAN.md; maths in js/prioritySlots.js) ---------------------
    // `item.isHighPriority` is now a SLOT: three per local due day. setPriority is the ONLY way the flag changes once the
    // forms use it (Build B); a mark is spent when set and never refunded. A priority PARENT covers its sub-tasks for one
    // slot: they get the flag too, tagged `priorityInherited` so unmarking the parent can take back exactly those.
    function priorityPerDay() {
        return (typeof PrioritySlots !== 'undefined')
            ? PrioritySlots.perDayOf(typeof CONFIG !== 'undefined' ? CONFIG : null) : 3;
    }
    /** Keep the zombie and the row looking like the flag (the x2 tag on the row redraws on the next list render). */
    function syncPriorityLook(item) {
        const on = !!(item && item.type === 'task' && item.isHighPriority);
        if (item && item.element && item.element.classList) item.element.classList.toggle('high-priority', on);
        if (item && item.listItemElement && item.listItemElement.classList) item.listItemElement.classList.toggle('high-priority-list-item', on);
    }
    function priorityParentOf(item, deps) {
        return (typeof PrioritySlots !== 'undefined')
            ? PrioritySlots.findParent(item, [deps.activeItems || [], (typeof deps.completedItems === 'function' ? deps.completedItems() : null) || []])
            : null;
    }
    /** Slots left on the day this task is due: { key, marks, done, left }. For the forms (Build B) and setPriority. */
    function prioritySlotsFor(dueDateTime, deps) {
        const key = PrioritySlots.dayKey(dueDateTime);
        const marks = PrioritySlots.marksFor(typeof deps.getPriorityMarks === 'function' ? deps.getPriorityMarks() : null, key);
        const completed = (typeof deps.completedItems === 'function' ? deps.completedItems() : null) || [];
        const done = PrioritySlots.countDone(completed, deps.activeItems || [], key);
        return { key, marks, done, left: PrioritySlots.remaining(marks, priorityPerDay()) };
    }
    /** Take the inherited flag back from a parent's sub-tasks (the parent was unmarked or moved to another day). */
    // Planning ahead (2026-11-25): a day that has not started is a free draft. These move one slot on the marks map AND the planned map
    // (State.priorityPlanned), since every slot on a future day was set ahead. No-ops when a caller (older code, tests) wires no slot deps.
    function hasSlotDeps(deps) {
        return !!deps && typeof deps.getPriorityMarks === 'function' && typeof deps.setPriorityMarks === 'function';
    }
    function hasPlannedDeps(deps) {
        return !!deps && typeof deps.getPriorityPlanned === 'function' && typeof deps.setPriorityPlanned === 'function';
    }
    function releasePrioritySlot(key, deps) {
        if (!hasSlotDeps(deps)) return;
        deps.setPriorityMarks(PrioritySlots.removeMark(deps.getPriorityMarks(), key));
        if (hasPlannedDeps(deps)) deps.setPriorityPlanned(PrioritySlots.removeMark(deps.getPriorityPlanned(), key));
    }
    function takePlannedSlot(key, deps) {
        if (!hasSlotDeps(deps)) return;
        deps.setPriorityMarks(PrioritySlots.addMark(deps.getPriorityMarks(), key));
        if (hasPlannedDeps(deps)) deps.setPriorityPlanned(PrioritySlots.addMark(deps.getPriorityPlanned(), key));
    }
    function todayPriorityKey() {
        return PrioritySlots.dayKey(new Date());
    }

    // Early completion (2026-12-17): is this an open priority that owns a slot on a LATER day than today? -> { dueKey, todayKey, canOffer, left }.
    function earlyPriorityInfo(item, deps) {
        try {
            if (typeof PrioritySlots === 'undefined' || !item || item.type !== 'task' || !item.isHighPriority || item.priorityInherited) return null;
            if (!PrioritySlots.takesSlot(item, priorityParentOf(item, deps))) return null;
            const dueKey = PrioritySlots.dayKey(item.dueDateTime), todayKey = todayPriorityKey();
            if (!PrioritySlots.isOpenDay(dueKey, todayKey)) return null;
            const marks = hasSlotDeps(deps) ? PrioritySlots.marksFor(deps.getPriorityMarks(), todayKey) : PrioritySlots.perDayOf(null);
            const left = PrioritySlots.remaining(marks, priorityPerDay());
            return { dueKey, todayKey, canOffer: left > 0, left };
        } catch (err) { return null; }
    }
    // Both answers release the planned day's slot (marks + planned maps). 'today' then SPENDS one of today's slots (Jeremy: spend, not move) and
    // keeps the flag so the finish records `pri`; `priorityPulledForward` keeps it out of the planned day's done count. 'regular' clears the flag.
    function applyEarlyPriorityChoice(item, choice, early, deps) {
        releasePrioritySlot(early.dueKey, deps);
        if (choice === 'today' && early.canOffer && hasSlotDeps(deps)) {
            deps.setPriorityMarks(PrioritySlots.addMark(deps.getPriorityMarks(), early.todayKey));
            item.priorityPulledForward = true;
            recordDaily(deps, 'pri', { mark: 1 });
        } else {
            item.isHighPriority = false;
            delete item.priorityInherited;
        }
        syncPriorityLook(item);
        if (typeof deps.onPriorityChanged === 'function') deps.onPriorityChanged(item, choice === 'today' ? 'pull' : 'unmark');
    }

    function dropInheritedPriority(parent, deps) {
        (deps.activeItems || []).forEach((c) => {
            if (c.parentId === parent.id && c.type === 'task' && c.priorityInherited) {
                c.isHighPriority = false;
                delete c.priorityInherited;
                syncPriorityLook(c);
            }
        });
    }
    /**
     * Mark (on = true) or unmark an open task. deps: { activeItems, completedItems (getter), getPriorityMarks,
     * setPriorityMarks, getPriorityPlanned?, setPriorityPlanned?, recordDaily?, saveGame?, onPriorityChanged? }. Returns { ok, changed, action, left, reason? }:
     * reason 'full' = no slot left that day (nothing changed); 'covered' = a sub-task under a priority parent (the parent
     * owns it); 'missing' = no such open task. Marking spends a slot of the task's DUE day; unmarking refunds nothing -- unless that
     * day has not started yet (Planning ahead: a future day's priorities are a free draft until its rollover).
     */
    function setPriority(itemId, on, deps) {
        const items = deps.activeItems || [];
        const item = items.find(i => i.id === itemId && i.type === 'task');
        if (!item) return { ok: false, changed: false, action: 'noop', left: 0, reason: 'missing' };
        const slots = prioritySlotsFor(item.dueDateTime, deps);
        const parent = priorityParentOf(item, deps);
        const plan = PrioritySlots.planChange({
            item, parent, on: !!on, marks: slots.marks, perDay: priorityPerDay(),
        });
        if (!plan.ok || plan.action === 'noop') {
            return { ok: plan.ok, changed: false, action: 'noop', left: plan.left, reason: plan.reason };
        }
        if (plan.action === 'mark') {
            item.isHighPriority = true;
            delete item.priorityInherited;
            deps.setPriorityMarks(PrioritySlots.addMark(deps.getPriorityMarks(), slots.key));
            // Planning ahead (2026-11-25, Water tower): a slot set on an EARLIER local day than the task's due day is a planned one. Counted per
            // due day (State.priorityPlanned) and written to that day's record at close (`pri.p`). Optional deps: absent in older callers / tests.
            if (typeof deps.setPriorityPlanned === 'function' && typeof deps.getPriorityPlanned === 'function' &&
                slots.key > PrioritySlots.dayKey(new Date())) {
                deps.setPriorityPlanned(PrioritySlots.addMark(deps.getPriorityPlanned(), slots.key));
            }
            recordDaily(deps, 'pri', { mark: 1 });
            if (!item.parentId) {
                items.forEach((c) => {
                    if (c.parentId === item.id && c.type === 'task' && !c.isHighPriority) {
                        c.isHighPriority = true;
                        c.priorityInherited = true;
                        syncPriorityLook(c);
                    }
                });
            }
        } else {
            item.isHighPriority = false;
            if (!item.parentId) dropInheritedPriority(item, deps);
            // Planning ahead: the day has not started, so the slot (and its planned count) comes back. Once it starts the plan is locked in.
            if (PrioritySlots.isOpenDay(slots.key, todayPriorityKey())) releasePrioritySlot(slots.key, deps);
        }
        syncPriorityLook(item);
        if (typeof deps.onPriorityChanged === 'function') deps.onPriorityChanged(item, plan.action);
        if (typeof deps.saveGame === 'function') deps.saveGame();
        return { ok: true, changed: true, action: plan.action, left: plan.left };
    }
    /**
     * Call after ANY due-time change (pushback, moves, edits): a move to another local day strips priority (the old day's
     * slot stays spent) and takes back what the task's sub-tasks inherited. `oldDue` = the due time BEFORE the move.
     * Planning ahead (2026-11-25): when the old day has not started its slot comes back, and a move from one future day to another
     * future day KEEPS the priority, taking a slot of the new day (stripped only when that day is full).
     * Returns true when priority was stripped.
     */
    function syncPriorityOnMove(item, oldDue, deps) {
        if (!item || item.type !== 'task' || !item.isHighPriority || item.priorityInherited) return false; // inherited = the parent owns it
        if (typeof PrioritySlots === 'undefined') return false;
        const move = PrioritySlots.planMove(oldDue, item.dueDateTime, todayPriorityKey());
        if (!move.changed) return false;
        if (move.releaseOld) releasePrioritySlot(PrioritySlots.dayKey(oldDue), deps);
        if (move.carry && hasSlotDeps(deps)) {
            const newKey = PrioritySlots.dayKey(item.dueDateTime);
            if (PrioritySlots.canMark(PrioritySlots.marksFor(deps.getPriorityMarks(), newKey), priorityPerDay())) {
                takePlannedSlot(newKey, deps);
                return false; // carried: still priority, its sub-tasks keep what they inherited
            }
        }
        item.isHighPriority = false;
        delete item.priorityInherited;
        if (!item.parentId) dropInheritedPriority(item, deps || { activeItems: [] });
        syncPriorityLook(item);
        return true;
    }

    /**
     * deps: { getNextId, activeItems, gameScreenWidth, enemyWidth,
     *         calculateTimelineXWithClustering }
     * startTimeStr (optional, 8th arg, "HH:MM"): see resolveStartDateTime.
     * anytime (optional, 9th arg): true makes a top-level task due 23:59 on dueDateStr with no Start;
     * ignored for sub-tasks and when there is no due date.
     */
    function createTaskItemData(name, category, isHighPriority, dueDateStr, dueTimeStr, parentId, deps, startTimeStr, anytime) {
        const creationTime = new Date();
        let dueDateTime;
        const makeAnytime = anytime === true && !parentId && !!dueDateStr;
        if (makeAnytime) {
            dueTimeStr = ANYTIME_DUE_TIME;
            startTimeStr = undefined;
        }

        if (dueDateStr && dueTimeStr) {
            dueDateTime = new Date(`${dueDateStr}T${dueTimeStr}`);
        } else if (dueDateStr) {
            dueDateTime = new Date(dueDateStr);
            dueDateTime.setHours(23, 59, 59, 999);
        } else {
            dueDateTime = new Date(creationTime.getTime() + 10 * 60 * 1000); // 10 minutes from now
        }

        // If this is a sub-task and no due date was provided, inherit from parent
        if (parentId && !dueDateStr && !dueTimeStr) {
            const parentTask = deps.activeItems.find(item => item.id === parentId && item.type === 'task');
            if (parentTask) {
                dueDateTime = new Date(parentTask.dueDateTime);
            }
        }

        // Validate due date but allow past time today
        if (isNaN(dueDateTime.getTime()) || (dueDateTime < creationTime && dueDateStr !== creationTime.toISOString().split('T')[0])) {
            dueDateTime = new Date(creationTime.getTime() + 5 * 60 * 1000);
        }

        // Dependent due dates ([P1-DATA-004] sub-session 2): a sub-task can
        // never be due LATER than its parent — default AND latest = parent's
        // deadline; earlier is allowed. The creation/edit FORMS reject later
        // values loudly (js/ui/popups.js); this is the silent data-layer
        // backstop for programmatic callers (and the fallback branches above,
        // which can otherwise land past an already-near/overdue parent's
        // deadline). Runs LAST so it wins over the validation fallback.
        if (parentId) {
            const clampParent = deps.activeItems.find(item => item.id === parentId && item.type === 'task');
            if (clampParent) {
                dueDateTime = clampedSubTaskDueDate(dueDateTime, clampParent);
            }
        }

        const taskData = {
            id: deps.getNextId(),
            type: 'task',
            name: name || "Unnamed Task",
            category: category || "other",
            isHighPriority: isHighPriority,
            dueDateTime: dueDateTime,
            // Optional planned start (null = none). Additive field, no schema bump.
            startDateTime: resolveStartDateTime(dueDateStr, startTimeStr, dueDateTime),
            creationTime: creationTime,
            timeToDueAtCreationMs: Math.max(0, dueDateTime.getTime() - creationTime.getTime()),
            x: deps.gameScreenWidth - deps.enemyWidth, // Will be recalculated below
            isOverdue: false,
            lastDamageTickTime: null,
            element: null,
            listItemElement: null,
            // Sub-task hierarchy fields
            parentId: parentId,
            subTasks: [],
            completedSubTasks: 0,
            totalSubTasks: 0,
            // Cumulative offline overdue damage ever charged to this item —
            // lifetime cap (CONFIG.OFFLINE_DAMAGE_CAP_PER_ITEM), not per-restore.
            // See computeOfflineOverdueDamage / DECISIONS.md 2026-07-17.
            offlineDamageCharged: 0,
            // Work timer + reschedule fields (schema 14 defaults; Build 3, 2026-10-25)
            koGhost: false,
            timer: null,
            timerMsBanked: 0,
            timerMinutes: null,
            rescheduleCount: 0
        };

        // Only present when true (absent = false), so existing task shapes are unchanged.
        if (makeAnytime) taskData.anytime = true;

        // Priority slots: a sub-task made under a priority parent is covered by it (look + x2, no slot of its own).
        if (parentId) {
            const priorityParent = deps.activeItems.find(item => item.id === parentId && item.type === 'task');
            if (priorityParent && priorityParent.isHighPriority) {
                taskData.isHighPriority = true;
                taskData.priorityInherited = true;
            }
        }

        // Calculate initial position based on new timeline system
        taskData.x = deps.calculateTimelineXWithClustering(taskData, creationTime);

        return taskData;
    }

    /**
     * deps: { isGameOver, activeItems, definedHabits (getter),
     *         xpPerTaskDefeat, pointsPerTask, xpPerHabitComplete,
     *         pointsPerHabit, habitStreakBonusThreshold,
     *         getPlayerXP, setPlayerXP, getPlayerPoints, setPlayerPoints,
     *         updatePlayerDisplays, checkPlayerLevelUp, createListItem,
     *         sortAndRenderActiveList, completedItems (getter), saveGame,
     *         renderCompletedItems, getCurrentRunStats?, onStreakMilestone?,
     *         recordLifetime?, onItemDefeated? }
     * onItemDefeated(item) — optional (2026-10-26): fires once per completion, before the death
     * animation, so script.js can play the owning hero's attack row.
     * recordLifetime(event, value) — optional achievements collaborator
     * (session 65): events 'taskCompleted'/'habitCompleted' (value ±1),
     * 'streakReached' (value = new streak), 'pointsRecovered' (value 1).
     * script.js owns the semantics (bump lifetimeStats → evaluate → toast).
     * Habits (applyHabitCompletion) called as a bare stable global.
     */
    function completeItem(itemId, deps, opts) {
        if (deps.isGameOver()) return;

        const itemIndex = deps.activeItems.findIndex(i => i.id === itemId);
        if (itemIndex === -1) return;

        const item = deps.activeItems[itemIndex];

        // [P1-DATA-004] sub-session 1 (2026-07-19): a parent task with open
        // sub-tasks cannot be completed. Previously this paid the full
        // reward and stranded every child as an agenda-invisible,
        // base-damaging zombie (nested-only rendering means no row exists
        // without a parent to nest under) — the "orphan hole," found via a
        // live playtest and closed at the source rather than by cascading a
        // completion/reward onto the children (rejected forks — see
        // SUBTASKS_PLAN.md/DECISIONS.md session 46). Result-object return
        // (shop.js pattern) lets UI callers render "N sub-tasks remaining"
        // without string-matching; UI already disables the checkbox
        // proactively (agendaList.js/popups.js), this is the backstop.
        // Callers that don't check the return value (existing tests, the
        // day-rollover settle* paths that never touch sub-tasked items) are
        // unaffected — nothing below this point runs when blocked, same as
        // the pre-existing isGameOver/not-found early returns.
        if (item.type === 'task' && item.subTasks && item.subTasks.length > 0) {
            return { ok: false, reason: 'subtasks_remaining', remaining: item.subTasks.length };
        }

        // Early completion of a future-dated priority (DESIGNED 2026-12-17, Jeremy; docs/PRIORITY_SLOTS_PLAN.md): finishing a priority
        // before its due day asks first (offer today's slot, or warn the planned slot is released). The host (deps.onEarlyPriority) shows
        // the dialog and calls back with 'today' | 'regular' (anything else = cancelled), then this runs again with opts.earlyResolved.
        // opts.skipEarlyNotice is the explicit opt for the evening check and next-morning card.
        if (!(opts && (opts.skipEarlyNotice === true || opts.earlyResolved === true)) && typeof deps.onEarlyPriority === 'function') {
            const early = earlyPriorityInfo(item, deps);
            if (early) {
                deps.onEarlyPriority(item, early, (choice) => {
                    if (choice !== 'today' && choice !== 'regular') return;
                    applyEarlyPriorityChoice(item, choice, early, deps);
                    completeItem(itemId, deps, Object.assign({}, opts, { earlyResolved: true }));
                    if (typeof deps.onEarlyPriorityDone === 'function') deps.onEarlyPriorityDone(item);
                });
                return { ok: false, reason: 'early_priority_pending' };
            }
        }

        // opts.onTime (Anytime Build 3, 2026-11-02, Jeremy): the next-morning card's "Done" for an anytime task that attacked
        // overnight counts as ON TIME (forgiveness for falling asleep before marking it). Clearing the overdue state here makes the
        // daily record store the completion as not late (the Clock tower counts done minus late) and keeps a later undo consistent.
        // The overnight damage already charged is NOT refunded.
        // 2026-11-27 (Jeremy, option A): that Done reports work done YESTERDAY, so it must not secure TODAY's momentum (a "Done (counts
        // late)" still does: that is a finish now). `item.creditedOnTime` is saved on the item so an undo mirrors it exactly.
        if (opts && opts.onTime === true) { item.isOverdue = false; item.creditedOnTime = true; }

        // Work timer (Build 3, 2026-10-25): completing an item ends its timer, banking the time.
        // Journal Build C (2026-11-13): remember how long that run was, so the host can offer a note (a fading chip, never a window).
        let stoppedSpanMs = null;
        if (typeof Timer !== 'undefined' && Timer.isRunning(item)) stoppedSpanMs = Timer.stop(item, Date.now());

        let xpGained = 0;
        let pointsGained = 0;

        if (item.type === 'task') {
            // Sub-task economy (reworked 2026-11-11, Jeremy; DECISIONS 2026-11-11 (sub-task credit); CONFIG.SUBTASK_*): a task is worth
            // the same however it is split. XP: a sub-task pays up to SUBTASK_XP, but all the subs of ONE parent together stop at
            // SUBTASK_XP_FAMILY_CAP (the parent still earns its own XP). The XP actually paid is STAMPED on the sub
            // (`subXpAwarded`) and tallied on the parent (`subXpEarned`) so uncompleteItem refunds exactly that, even though
            // a cap-limited sub paid less than the base. Points: subs pay SUBTASK_POINTS (0); the PARENT pays its normal points
            // on completion (the 2026-07-21 "a parent that had subs pays 0" rule is gone). The points paid are stamped on the
            // item too (`taskPointsAwarded`, before any KO-ghost factor) so a refund stays exact across a rule change.
            const isSub = !!item.parentId;
            if (isSub) {
                const family = deps.activeItems.find(candidate => candidate.id === item.parentId);
                // A family already part-way through (subs completed before `subXpEarned` existed) counts those at the base.
                const earned = !family ? 0 : (Number.isFinite(family.subXpEarned)
                    ? family.subXpEarned : (family.completedSubTasks || 0) * CONFIG.SUBTASK_XP);
                xpGained = Math.max(0, Math.min(CONFIG.SUBTASK_XP, CONFIG.SUBTASK_XP_FAMILY_CAP - earned));
                item.subXpAwarded = xpGained;
                if (family) family.subXpEarned = earned + xpGained;
            } else {
                xpGained = deps.xpPerTaskDefeat;
            }
            const basePoints = isSub ? CONFIG.SUBTASK_POINTS : deps.pointsPerTask;
            pointsGained = Economy.taskPoints(item.isHighPriority, basePoints);
            item.taskPointsAwarded = pointsGained;
            // Routine task: a success occurrence for the hero star rate.
            recordRoutineTaskOccurrence(item, true, deps);
        } else if (item.type === 'habit') {
            const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
            if (habitDef) {
                const oldStreak = habitDef.streak;
                const result = Habits.applyHabitCompletion(
                    habitDef.streak, habitDef.occurrenceHistory, habitDef.isNegative, item.originalDueDate, {
                        xpPerHabitComplete: deps.xpPerHabitComplete,
                        pointsPerHabit: deps.pointsPerHabit,
                        rateWindow: CONFIG.HABIT_RATE_WINDOW,
                        rateMinSample: CONFIG.HABIT_RATE_MIN_SAMPLE,
                        rateTiers: CONFIG.HABIT_RATE_TIERS
                    });
                habitDef.streak = result.streak;
                habitDef.lastCompletionDate = result.lastCompletionDate;
                habitDef.occurrenceHistory = result.occurrenceHistory;
                xpGained = result.xpGained;
                pointsGained = result.pointsGained;
                // Frozen routine slots: for a negative habit this is the
                // "Successfully avoided" path — check recovery path 2.
                maybeRecoverRoutine(habitDef, deps);
                notifyStreakMilestone(habitDef, oldStreak, deps);
                // Achievements sub-session 2 (session 65): high-water-mark the
                // lifetime best streak at the same LIVE streak-update site the
                // milestone toast uses. Called BEFORE the habitCompleted bump
                // below on purpose: both land synchronously in the same turn,
                // so the unlock notice queue batches them into one modal —
                // and notifyStreakMilestone's setTimeout(0) is already
                // registered, so a streak toast always paints first (the
                // plan's "streak notice first" ordering, for free).
                if (typeof deps.recordLifetime === 'function') {
                    deps.recordLifetime('streakReached', habitDef.streak);
                }
            }
        }

        // KO ghost completion (2026-10-25): XP + habit success stand, points are
        // scaled by CONFIG.KO_GHOST_POINTS_FACTOR (0 = the routine's economy is down).
        pointsGained = ghostAdjustedPoints(item, pointsGained);

        // A sub-task past its family's XP cap pays 0 XP but is still a real completion (run + lifetime counters below).
        if (xpGained > 0 || (item.type === 'task' && item.parentId)) {
            deps.setPlayerXP(deps.getPlayerXP() + xpGained);
            // Achievements sub-session 2 (session 65): detect the Back in
            // Black crossing (negative → ≥0) around this award. Old/new pair
            // read here — Economy.addPoints is the only thing that raises the
            // balance on a live player action.
            const prevPoints = deps.getPlayerPoints();
            const newPoints = Economy.addPoints(prevPoints, pointsGained);
            deps.setPlayerPoints(newPoints);
            if (prevPoints < 0 && newPoints >= 0 && typeof deps.recordLifetime === 'function') {
                deps.recordLifetime('pointsRecovered', 1);
            }
            deps.updatePlayerDisplays();
            deps.checkPlayerLevelUp();
            // Hero/routine XP ([P1-UI-006]): the owning routine levels too.
            // AFTER maybeRecoverRoutine above, so an avoid that just
            // unfroze its routine earns XP for the unfreezing completion.
            awardRoutineXpForItem(item, deps);

            // Run history counters (sub-session 2, 2026-07-19 session 53).
            // Counts every task-type completion incl. sub-tasks (a real
            // productivity event, same "task" bucket the plan describes).
            // NOT corrected for a late completion after markAsOverdue already
            // recorded a miss (item.isOverdue true here) — deliberately
            // consistent with js/runStats.js's own documented philosophy
            // ("counters describe what occurred, not the net ledger", the
            // same reasoning recordPointsEarned uses for not reversing on
            // uncompletion). Both the miss and the late completion occurred;
            // the run record showing both is more informative for routine
            // comparison than silently erasing the miss.
            if (typeof deps.getCurrentRunStats === 'function') {
                const stats = deps.getCurrentRunStats();
                if (item.type === 'task') {
                    // A sub-task is counted separately (2026-10-27), not as a task.
                    if (item.parentId) RunStats.recordSubtaskCompleted(stats);
                    else RunStats.recordTaskCompleted(stats);
                } else if (item.type === 'habit') {
                    // Hospital (2026-10-31): good habits only. A negative habit "avoided" from the live pop-up comes
                    // through here too; it still counts as a habit win (habitsCompleted -> Armory kills).
                    if (item.isNegative !== true) RunStats.recordGoodHabitCompleted(stats);
                    RunStats.recordHabitCompleted(stats);
                }
                RunStats.recordPointsEarned(stats, pointsGained);
            }

            // Achievements sub-session 2 (session 65): bump lifetime counters
            // at the SAME seam as the currentRunStats bumps above (the plan's
            // fork 2/4 verdict), same sub-task philosophy (a sub counts as a
            // task completion). Unlike currentRunStats these DO reverse on
            // uncompletion (see uncompleteItem) — the plan's symmetric-
            // decrement scope guard, so complete→uncomplete can't farm badge
            // progress. Optional collaborator, same tolerance as everything
            // else in this deps shape.
            if (typeof deps.recordLifetime === 'function') {
                if (item.type === 'task') {
                    deps.recordLifetime(item.parentId ? 'subtaskCompleted' : 'taskCompleted', 1);
                } else if (item.type === 'habit') {
                    deps.recordLifetime('habitCompleted', 1);
                    // Iron Will (2026-11-03): completing a Break habit IS resisting it (outcome 'avoided').
                    if (item.isNegative === true) deps.recordLifetime('breakResisted', 1);
                }
            }
        }

        // If this is a sub-task, remove it from parent's sub-task list
        if (item.parentId) {
            const parentTask = deps.activeItems.find(parent => parent.id === item.parentId);
            if (parentTask) {
                const subTaskIndex = parentTask.subTasks.indexOf(itemId);
                if (subTaskIndex > -1) {
                    parentTask.subTasks.splice(subTaskIndex, 1);
                    parentTask.completedSubTasks++;

                    // Refresh parent task's list item to update sub-task display
                    if (parentTask.listItemElement) {
                        parentTask.listItemElement.remove();
                        deps.createListItem(parentTask);
                        deps.sortAndRenderActiveList();
                    }
                }
            }
        }

        // Move item to completed list
        item.completedAt = new Date();
        // Habit Goals Build 2c (Decision 15): a Break habit's Completed entry is a Resisted one (green tag); code word 'avoided'.
        if (item.type === 'habit' && item.isNegative === true) item.outcome = 'avoided';
        // Habit Goals Build 3: a habit with a goal records its answer (done / Resisted = met) and the optional How much?.
        // `opts.actual` comes only from a surface that asked (popup, evening check); the row checkbox passes nothing.
        if (item.type === 'habit') {
            const goalDef = deps.definedHabits().find(def => def.id === item.definitionId);
            applyGoalActual(item, goalDef, opts);
            recordGoalAnswer(item, goalDef, true, deps);
        }
        deps.completedItems().push(item);
        // Daily record (D2): `late` = completed after it went overdue, OR pushed back inside its last 4 hours
        // (`pushedLate`, Pushback charges Build B): the Clock tower counts punctuality as done minus late.
        recordDaily(deps, 'complete', {
            kind: dailyKindFor(item), category: item.category,
            at: item.completedAt.getTime(), late: dailyIsLate(item), points: pointsGained,
            routineId: dailyRoutineId(item, deps),
            pri: dailyTakesPrioritySlot(item, deps), // daily record v9: a priority that spent a slot (see js/prioritySlots.js)
            // v14: old enough to defend the night; never a morning-card on-time Done (creditedOnTime, 2026-11-27)
            priQ: item.creditedOnTime !== true && dailyTakesPrioritySlot(item, deps) && dailyPriorityQualifies(item, item.completedAt.getTime())
        });
        goalProgress(item, deps, +1);
        deps.saveGame();

        // Show completed tasks section and render completed items
        deps.renderCompletedItems();

        // Hero attack (2026-10-26): the item's hero plays its attack row once. Fired BEFORE the death
        // animation starts, while the sprite is still in place (script.js measures its lane). Optional
        // collaborator; every completion path (task, sub-task, habit, avoided lurker, KO ghost) lands here.
        if (typeof deps.onItemDefeated === 'function') deps.onItemDefeated(item);
        // Journal Build C: finished with the timer running -> deps.onTimedCompletion(item, runMs). Optional; the item object is still intact here.
        if (stoppedSpanMs !== null && typeof deps.onTimedCompletion === 'function') deps.onTimedCompletion(item, stoppedSpanMs);

        // Exit: play the death animation (P2-GAME-010 Stage 2b), then fade the
        // splat out over the last FADE_MS. Falls back to the plain 0.5s fade
        // when there's no animated sprite or motion is off. (indulgeHabit
        // keeps the plain fade on purpose: a lapse isn't a defeat.)
        let exitMs = 500;
        if (item.element) {
            const deathMs = (typeof SpriteAnim !== 'undefined') ? SpriteAnim.playDeath(item.element) : 0;
            // Ice (docs/ICE_PLAN.md "Art", Jeremy 2026-11-10): completing an iced / thawing zombie bursts its ice in the SAME instant
            // as the death animation (nothing waits for the other). No-op without ice; with motion off the held ice fades with it.
            if (typeof IceOverlay !== 'undefined') IceOverlay.burstOnDefeat(item.element);
            if (deathMs > 0) {
                const FADE_MS = 200;
                exitMs = deathMs;
                item.element.style.transition = `opacity ${FADE_MS}ms ease ${deathMs - FADE_MS}ms`;
            } else {
                item.element.style.transition = 'opacity 0.5s ease';
            }
            item.element.style.opacity = '0';
        }

        // Remove item after the exit animation
        setTimeout(() => {
            removeItem(itemId, deps);
        }, exitMs);
    }

    /**
     * deps: { activeItems, updateTaskCountDisplay, saveGame,
     *         createListItem?, sortAndRenderActiveList? }
     *
     * [P1-DATA-004] sub-session 1 (2026-07-19): cascades in both directions
     * — a ticket acceptance criterion, and the other half of closing the
     * orphan hole (completeItem's new block above covers the completion
     * path; this covers every OTHER path that can remove a parent, e.g.
     * routine-clearing, day-token settlement, rollover). Deleting a PARENT
     * sweeps every child with it (children are looked up live via
     * `parentId`, not just the parent's own `subTasks` array, so a
     * desynced array can't leave a dangling sprite). Deleting a SUB updates
     * the parent's counters (`subTasks`/`totalSubTasks`) WITHOUT touching
     * `completedSubTasks` — this is a removal, not a completion — and
     * refreshes the parent's list item so the sub-tasks section reflects
     * the new count immediately. `createListItem`/`sortAndRenderActiveList`
     * are OPTIONAL: older callers in this file (settleStaleRecurringInstance,
     * settleExcusedCheatDay, useSkipDayOnItem, useSickDayGlobally,
     * indulgeHabit) pass the smaller deps shape documented above and never
     * touch sub-tasked items in practice, so the refresh is skippable there.
     */
    function removeItem(itemId, deps) {
        const itemIndex = deps.activeItems.findIndex(i => i.id === itemId);
        if (itemIndex === -1) return;

        const item = deps.activeItems[itemIndex];
        if (typeof Timer !== 'undefined' && Timer.isRunning(item)) Timer.stop(item, Date.now());

        if (item.element) item.element.remove();
        if (item.listItemElement) item.listItemElement.remove();

        deps.activeItems.splice(itemIndex, 1);

        // Cascade to children. Snapshot ids before recursing — removeItem
        // splices deps.activeItems in place, which would otherwise skip
        // entries while iterating it live (same hazard as
        // useSickDayGlobally's snapshot-then-forEach above).
        const childIds = deps.activeItems
            .filter(i => i.parentId === itemId)
            .map(i => i.id);
        childIds.forEach(childId => removeItem(childId, deps));

        // Sync the parent's counters if THIS was a sub-task.
        if (item.parentId) {
            const parentTask = deps.activeItems.find(parent => parent.id === item.parentId);
            if (parentTask) {
                const subTaskIndex = parentTask.subTasks.indexOf(itemId);
                if (subTaskIndex > -1) parentTask.subTasks.splice(subTaskIndex, 1);
                parentTask.totalSubTasks = parentTask.subTasks.length;

                if (parentTask.listItemElement && deps.createListItem) {
                    parentTask.listItemElement.remove();
                    deps.createListItem(parentTask);
                    if (deps.sortAndRenderActiveList) deps.sortAndRenderActiveList();
                }
            }
        }

        deps.updateTaskCountDisplay();
        deps.saveGame();
    }

    /**
     * Player-facing undo entry point (DECISIONS.md 2026-10-12, Jeremy's call).
     * For a one-off task or sub-task whose due time has already passed, ask for
     * a new due time BEFORE uncompleteItem sets any damage clock:
     *   - a future time  -> item returns not overdue (nothing to back-charge);
     *   - keep original  -> returns overdue with a clean-slate clock;
     *   - cancel / dismiss -> undo aborted, item stays completed.
     * Habits never prompt (their due time comes from the schedule) and get the
     * clean-slate clock inside uncompleteItem. Without deps.promptNewDueTime
     * (older callers/tests) this is exactly uncompleteItem.
     * Extra deps: promptNewDueTime(item, cb({dueDateTime?: Date|null, cancel?: true})),
     * renderCompletedItems.
     */
    function uncompleteItemWithDuePrompt(itemId, deps) {
        const item = deps.completedItems().find(i => i.id === itemId);
        if (!item) return;
        const needsPrompt = item.type === 'task'
            && item.dueDateTime instanceof Date
            && item.dueDateTime.getTime() <= Date.now()
            && typeof deps.promptNewDueTime === 'function';
        if (!needsPrompt) {
            uncompleteItem(itemId, deps);
            return;
        }
        // The row's checkbox was just unchecked; re-render now so a dismissed
        // prompt (ESC / overlay) leaves it checked and the item completed.
        if (typeof deps.renderCompletedItems === 'function') deps.renderCompletedItems();
        deps.promptNewDueTime(item, (result) => {
            if (!result || result.cancel) return;
            if (result.dueDateTime instanceof Date && result.dueDateTime.getTime() > Date.now()) {
                const oldDue = item.dueDateTime;
                item.dueDateTime = result.dueDateTime;
                syncAnytimeFlag(item); // a new picked time that is not 23:59 makes it an ordinary timed task
                syncPriorityOnMove(item, oldDue, deps); // another day: priority does not carry over
            }
            uncompleteItem(itemId, deps);
        });
    }

    /**
     * deps: superset of completeItem's + removeItem's:
     *   { isGameOver, activeItems, definedHabits (getter), xpPerHabitComplete,
     *     pointsPerHabit, getPlayerXP, setPlayerXP, getPlayerPoints,
     *     setPlayerPoints, updatePlayerDisplays, checkPlayerLevelUp,
     *     updateTaskCountDisplay, saveGame }
     * Habits (applyHabitCompletion) + Economy (addPoints) called as bare globals.
     *
     * Day-advance mechanism (2026-07-19): closes out ONE prior-day recurring
     * instance at day rollover (called from state.js's restoreGameState for each
     * item DayRollover.selectStaleRecurringInstances returned). Two cases:
     *
     *   - NEGATIVE (Break) habit lurker → NEUTRAL (2026-10-31; was auto-avoided,
     *     session 26): no points/xp/streak/occurrence change, like an excused
     *     Cheat Day. Only answered days earn credit. See the comment in the body.
     *
     *   - Everything else (POSITIVE habit, routine TASK) → just remove. A positive
     *     habit's miss was already recorded by markAsOverdue when addItemToGame
     *     re-added it on restore (before this runs); a routine task has no rate
     *     history to record. Removing before runOfflineCatchUp means a closed-out
     *     recurring instance charges NO offline base damage — recurring-habit
     *     consequences are behavioral (points/rate), base HP is for one-off
     *     deadline failures. See DECISIONS.md session 32.
     *
     * Synchronous (no fade/setTimeout) so the board is settled before the
     * generators + offline catch-up run in the same restore pass.
     */
    /**
     * [P1-DATA-005] sub-session 5 (Cheat Day token, 2026-07-19): true when
     * `habitDef.cheatDayDate` (set by useCheatDay) matches the occurrence
     * date of `originalDueDate` — i.e. a Cheat Day token is active for THIS
     * specific negative-habit lurker's day. Decided session 26 (Fable):
     * while active, indulging is excused — no points debit, no occurrence
     * recorded (not a success, not a miss), streak preserved untouched.
     * Habits.toOccurrenceDate called as a bare global (same as everywhere
     * else in this module).
     */
    function isCheatDayExcused(habitDef, originalDueDate) {
        return !!habitDef.cheatDayDate &&
            habitDef.cheatDayDate === Habits.toOccurrenceDate(originalDueDate);
    }

    function settleStaleRecurringInstance(item, deps) {
        // Break (negative) habit nobody answered (older than the check-in day, or a KO ghost): NEUTRAL since
        // 2026-10-31 (Jeremy) -- treated like an excused Cheat Day: no points, XP, streak or occurrence change,
        // nothing in the daily record, no frozen-routine recovery progress. It used to auto-settle as AVOIDED
        // (session 26's generous default), which now also earned a Boxing gym clean day and a routine-star
        // success (High school banked stars) for never answering. Being away still costs nothing; only an
        // answer earns credit. The lurker is just removed below.
        // Positive habit still undone at rollover with no entry for its day
        // (markAsOverdue normally recorded the miss already): a miss, via the same
        // applyHabitOverdue the overdue path uses so the streak stays consistent.
        // Never for a negative habit (settled neutral, see the top of this function) or a
        // KO ghost. Occurrence history only: run stats and the daily record are not
        // touched (2026-10-31, Jeremy: align habits with routine tasks).
        if (item.type === 'habit' && item.isNegative !== true && !item.koGhost) {
            const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
            const dayStr = Habits.toOccurrenceDate(item.originalDueDate);
            if (habitDef && !(habitDef.occurrenceHistory || []).some(o => o && o.date === dayStr)) {
                const missed = Habits.applyHabitOverdue(
                    habitDef.streak, habitDef.occurrenceHistory, false,
                    item.originalDueDate, CONFIG.HABIT_RATE_WINDOW
                );
                habitDef.streak = missed.streak;
                habitDef.occurrenceHistory = missed.occurrenceHistory;
            }
        }
        // Routine task still undone at rollover: a miss, unless markAsOverdue
        // already recorded one (or a late completion) for that day. KO ghosts
        // record nothing (their routine is down; same as a ghost never going
        // overdue).
        if (item.type === 'task' && !item.koGhost && !hasRoutineTaskOccurrence(item, deps)) {
            recordRoutineTaskOccurrence(item, false, deps);
        }
        removeItem(item.id, deps);
    }

    /**
     * deps: { definedHabits (getter), activeItems, updateTaskCountDisplay, saveGame }
     *
     * Sub-session 5 (Cheat Day token, 2026-07-19): the EXCUSED counterpart to
     * settleStaleRecurringInstance above, checked FIRST by state.js's
     * rollover fork (ahead of the check-in-eligible / auto-avoid split) — a
     * stale negative-habit lurker whose day has an active Cheat Day
     * (isCheatDayExcused) never becomes a pendingCheckIn and never
     * auto-avoids; it's simply excused. No points/xp/streak/occurrence
     * change (not a success, not a miss — session 26, Fable) — just clears
     * the `cheatDayDate` marker (one use per token) and removes the lurker
     * so today's fresh one spawns clean.
     */
    function settleExcusedCheatDay(item, deps) {
        const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
        if (habitDef) {
            habitDef.cheatDayDate = null;
        }
        removeItem(item.id, deps);
    }

    /**
     * deps: { definedHabits (getter), activeItems, updateTaskCountDisplay, saveGame }
     *
     * Frozen-slots sub-session 5 (Skip Day token, 2026-07-19): applies a Skip
     * Day to ONE targeted, already-spawned habit instance (any type — Skip
     * Day isn't negative-only, unlike Cheat Day). "Clear immediately" model
     * (Jeremy's call, 2026-07-19): sets `habitDef.skipDayDate` to this
     * instance's occurrence date and removes it from the board right away —
     * no occurrence recorded, streak/points/xp untouched (not a success, not
     * a miss, same transparency principle as Cheat Day/fork 2). Unlike Cheat
     * Day, there's no later "excused" branch to wire into indulge/complete/
     * rollover — the instance is gone the moment the token is used, so
     * there's nothing left to reach those paths. `skipDayDate` still matters
     * afterward purely as a same-day spawn-gate (Habits.selectHabitDefsToSpawn)
     * so a same-day reload can't respawn a fresh instance (same hazard class
     * as the documented indulge same-day-respawn bug — see ROADMAP.md).
     */
    function useSkipDayOnItem(item, deps) {
        const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
        if (habitDef) {
            habitDef.skipDayDate = Habits.toOccurrenceDate(item.originalDueDate);
        }
        removeItem(item.id, deps);
    }

    /**
     * deps: { definedHabits (getter), activeItems, updateTaskCountDisplay, saveGame }
     *
     * Frozen-slots sub-session 5 (Sick Day token, 2026-07-19): the GLOBAL,
     * untargeted counterpart to useSkipDayOnItem — applied from the Sick Day
     * shop card directly (js/ui/shopView.js), not tapped onto one instance.
     * `deps.setSickDayDate` is expected to persist the marker at the
     * script.js level (mirrors deps.setPlayerInventory's pattern). Sweeps
     * EVERY currently active HABIT instance (positive or negative) whose
     * occurrence date is `forDate` off the board — routine TASKS are
     * untouched (fork 4, docs/FROZEN_SLOTS_PLAN.md: Sick Day only pauses
     * habits). Same "clear immediately" semantics as useSkipDayOnItem: no
     * occurrence recorded, streak/points/xp untouched for any of them.
     */
    function useSickDayGlobally(forDate, deps) {
        const forDateString = Habits.toOccurrenceDate(forDate);
        deps.setSickDayDate(forDateString);

        deps.activeItems
            .filter(item =>
                item.type === 'habit' &&
                item.originalDueDate &&
                Habits.toOccurrenceDate(item.originalDueDate) === forDateString
            )
            // Snapshot ids before removing — removeItem splices deps.activeItems
            // in place, which would otherwise skip entries while iterating it live.
            .map(item => item.id)
            .forEach(itemId => removeItem(itemId, deps));
    }

    /**
     * deps: { definedHabits (getter), activeItems, updateTaskCountDisplay, saveGame }
     *
     * Sub-session 4 ([P1-DATA-005], check-in prompt, 2026-07-19): the
     * check-in-eligible counterpart to settleStaleRecurringInstance above.
     * The SINGLE most-recent prior day's negative-habit lurker (state.js
     * decides eligibility via DayRollover.isFromPreviousDay) is NOT
     * auto-resolved — instead the habit definition records a `pendingCheckIn`
     * marker ({ originalDueDate }, additive field, no schema bump needed —
     * absent on every pre-existing save/habit, same precedent as
     * definedTasks in state.js's getPersistableState) and the lurker itself
     * is removed so today's fresh lurker can spawn without a duplicate
     * (mirrors the double-spawn reasoning in settleStaleRecurringInstance's
     * header). No points/xp/streak change here — that's
     * resolvePendingCheckIn's job once the player answers the check-in card
     * (js/ui/checkIn.js).
     */
    function markPendingCheckIn(item, deps) {
        const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
        if (habitDef) {
            habitDef.pendingCheckIn = { originalDueDate: item.originalDueDate };
            // Habit Goals Build 2c: what a Slipped answer on the check-in card keeps in Completed (the lurker itself is
            // removed below). Plain values only, so it saves and loads as JSON.
            habitDef.pendingCheckIn.entry = {
                name: item.name, category: item.category,
                goal: item.goal || null,
                timerMinutes: typeof item.timerMinutes === 'number' ? item.timerMinutes : null,
                timerMsBanked: typeof item.timerMsBanked === 'number' ? item.timerMsBanked : 0,
                timerSessions: Array.isArray(item.timerSessions) ? item.timerSessions : null,
                timerUntimedMs: typeof item.timerUntimedMs === 'number' ? item.timerUntimedMs : null,
            };
        }
        removeItem(item.id, deps);
    }

    /**
     * deps: { definedHabits (getter), xpPerHabitComplete, pointsPerHabit,
     *         getPlayerXP, setPlayerXP, getPlayerPoints, setPlayerPoints,
     *         updatePlayerDisplays, checkPlayerLevelUp, saveGame }
     * Habits (applyHabitCompletion/applyHabitIndulgence) + Economy
     * (addPoints/applyIndulgenceCost) called as bare globals.
     *
     * Sub-session 4 ([P1-DATA-005], 2026-07-19): resolves one pending
     * check-in card. outcome is 'avoided' | 'indulged' — mirrors
     * settleStaleRecurringInstance's avoid branch / indulgeHabit's debit
     * branch respectively, but keyed off the persisted
     * `pendingCheckIn.originalDueDate` marker since the lurker itself is
     * long gone (removed at rollover by markPendingCheckIn). No-ops
     * (defensively) if the habit has no pending check-in — e.g. a stale
     * double-click on an already-resolved card.
     *
     * Sub-session 5 (Cheat Day token, 2026-07-19): a stale lurker with an
     * ACTIVE Cheat Day for its day never reaches this function in practice
     * — state.js's rollover fork excuses it directly (settleExcusedCheatDay)
     * before it can become a pendingCheckIn. This 'indulged' branch still
     * checks isCheatDayExcused defensively (belt-and-suspenders, matching
     * indulgeHabit's live equivalent) in case a token was somehow applied
     * after the marker was already set.
     */
    function resolvePendingCheckIn(habitDefId, outcome, deps, opts) {
        const habitDef = deps.definedHabits().find(def => def.id === habitDefId);
        if (!habitDef || !habitDef.pendingCheckIn) return;
        // Habit Goals Build 3: the kept entry's id is returned so a caller can apply a typed How much? time to it afterwards.
        let keptEntryId = null;
        // Goal tally + optional How much? for the entry about to be kept (Resisted, Slipped, or an excused slip).
        const stampGoal = (entry, met) => { applyGoalActual(entry, habitDef, opts); recordGoalAnswer(entry, habitDef, met, deps); keptEntryId = entry.id; return entry; };

        const originalDueDate = habitDef.pendingCheckIn.originalDueDate;
        const config = {
            xpPerHabitComplete: deps.xpPerHabitComplete,
            pointsPerHabit: deps.pointsPerHabit,
            rateWindow: CONFIG.HABIT_RATE_WINDOW,
            rateMinSample: CONFIG.HABIT_RATE_MIN_SAMPLE,
            rateTiers: CONFIG.HABIT_RATE_TIERS
        };

        // Habit Goals Build 2c: a check-in answer (Slipped, and since 2026-11-01 Resisted) is kept in Completed too. The lurker was
        // removed at rollover, so the entry is rebuilt from the snapshot markPendingCheckIn saved. Logged time from that day rides along.
        const snap = habitDef.pendingCheckIn.entry;
        const makeSlipEntry = () => ({
            id: typeof deps.getNextId === 'function' ? deps.getNextId() : Date.now(),
            type: 'habit', definitionId: habitDef.id, isNegative: true,
            name: (snap && snap.name) || habitDef.name, category: (snap && snap.category) || habitDef.category,
            goal: (snap && snap.goal) || null,
            timerMinutes: snap && typeof snap.timerMinutes === 'number' ? snap.timerMinutes : null,
            timerMsBanked: snap && typeof snap.timerMsBanked === 'number' ? snap.timerMsBanked : 0,
            // Timer sessions (2026-11-04): the slipped entry keeps the session list so its Time Logged stays editable per session.
            timerSessions: snap && Array.isArray(snap.timerSessions) ? snap.timerSessions : undefined,
            timerUntimedMs: snap && typeof snap.timerUntimedMs === 'number' ? snap.timerUntimedMs : undefined,
            timer: null, originalDueDate, dueDateTime: originalDueDate, element: null, listItemElement: null,
        });

        if (outcome === 'avoided') {
            const oldStreak = habitDef.streak;
            const result = Habits.applyHabitCompletion(
                habitDef.streak, habitDef.occurrenceHistory, habitDef.isNegative, originalDueDate, config
            );
            habitDef.streak = result.streak;
            habitDef.lastCompletionDate = result.lastCompletionDate;
            habitDef.occurrenceHistory = result.occurrenceHistory;
            deps.setPlayerXP(deps.getPlayerXP() + result.xpGained);
            // Achievements sub-session 2 (session 65): same Back in Black
            // crossing detection as completeItem — a live "Successfully
            // avoided" award can also lift a negative balance back to ≥0.
            const prevPoints = deps.getPlayerPoints();
            const newPoints = Economy.addPoints(prevPoints, result.pointsGained);
            deps.setPlayerPoints(newPoints);
            if (prevPoints < 0 && newPoints >= 0 && typeof deps.recordLifetime === 'function') {
                deps.recordLifetime('pointsRecovered', 1);
            }
            // Daily record (D2): the check-in answer lands in TODAY's record
            // (the lurker belonged to yesterday; documented in DAILY_RECORD_PLAN).
            recordDaily(deps, 'complete', {
                kind: 'lurker', category: habitDef.category, at: Date.now(), points: result.pointsGained,
                routineId: dailyRoutineIdForDef(habitDef, deps)
            });
            deps.checkPlayerLevelUp();
            // Frozen routine slots: 'avoided' is a success occurrence for a
            // negative habit — check recovery path 2.
            maybeRecoverRoutine(habitDef, deps);
            // Hero/routine XP ([P1-UI-006]): after the recovery check, same
            // ordering rationale as completeItem.
            awardRoutineXpForHabitDef(habitDef, deps);
            notifyStreakMilestone(habitDef, oldStreak, deps);
            // Habit win counters (2026-10-31): an 'avoided' answer on the check-in card now counts exactly like
            // "Successfully avoided" in the live pop-up, which goes through completeItem and always bumped
            // habitsCompleted + lifetime habitCompleted. Before this, the same choice counted only when the
            // app happened to be open (session-65 note below said 'avoided' never counted; the live path did).
            // NOT goodHabitsCompleted: resisting a bad habit is the Boxing gym's stat, not the Hospital's.
            if (typeof deps.getCurrentRunStats === 'function' && typeof RunStats !== 'undefined') {
                RunStats.recordHabitCompleted(deps.getCurrentRunStats());
            }
            if (typeof deps.recordLifetime === 'function') deps.recordLifetime('habitCompleted', 1);
            // Iron Will (2026-11-03): the check-in card's 'avoided' answer is a resisted Break habit too.
            if (typeof deps.recordLifetime === 'function') deps.recordLifetime('breakResisted', 1);
            // Achievements sub-session 2 (session 65): live streak seam, same
            // as completeItem's habit branch. (The silent restore-time twin of this path,
            // settleStaleRecurringInstance, gets NO lifetime wiring at all —
            // it already skips notifyStreakMilestone to stay quiet, and a
            // streak it advances self-heals into bestHabitStreak at the next
            // LIVE completion, which passes the then-current streak.)
            if (typeof deps.recordLifetime === 'function') {
                deps.recordLifetime('streakReached', habitDef.streak);
            }
            // 2026-11-01 (Jeremy): the Resisted answer is listed in Completed too (green tag). `fromCheckIn` = no undo, because the
            // lurker is gone and the points/streak were already settled at answer time.
            keepAnsweredEntry(stampGoal(makeSlipEntry(), true), 'avoided', { fromCheckIn: true }, deps);
        } else if (outcome === 'indulged') {
            if (isCheatDayExcused(habitDef, originalDueDate)) {
                habitDef.cheatDayDate = null;
                keepSlippedEntry(stampGoal(makeSlipEntry(), false), { cheatDayExcused: true }, deps);
            } else {
                const result = Habits.applyHabitIndulgence(
                    habitDef.streak, habitDef.occurrenceHistory, habitDef.isNegative, originalDueDate, config
                );
                if (!result.noOp) {
                    habitDef.streak = result.streak;
                    habitDef.occurrenceHistory = result.occurrenceHistory;
                    deps.setPlayerPoints(Economy.applyIndulgenceCost(deps.getPlayerPoints(), result.pointsLost));
                    recordDaily(deps, 'lurk', { outcome: 'slipped', routineId: dailyRoutineIdForDef(habitDef, deps) });
                    // Frozen routine slots: 'indulged' is a failure occurrence
                    // for a negative habit — check the freeze trigger.
                    maybeFreezeRoutine(habitDef, deps);
                    keepSlippedEntry(stampGoal(makeSlipEntry(), false), null, deps);
                }
            }
        }

        delete habitDef.pendingCheckIn;
        deps.updatePlayerDisplays();
        deps.saveGame();
        return { entryId: keptEntryId };
    }

    /**
     * Habit Goals Build 2c (Decision 15, 2026-11-01): a Slipped Break habit is KEPT in the Completed list, tagged Slipped, so
     * its logged time can be seen and edited like any other entry. It is NOT a completion: it carries `outcome: 'indulged'`
     * (code word; the UI says Slipped) and nothing that counts completions reads habit entries from this list. No undo.
     * `extra` merges onto the entry (e.g. { cheatDayExcused: true }). Re-renders the list when the dep exists.
     */
    function keepSlippedEntry(entry, extra, deps) {
        keepAnsweredEntry(entry, 'indulged', extra, deps);
    }

    /** Shared by keepSlippedEntry and the check-in Resisted answer: tags `outcome` ('indulged' | 'avoided'), stamps completedAt, lists it. */
    function keepAnsweredEntry(entry, outcome, extra, deps) {
        if (!entry || typeof deps.completedItems !== 'function') return;
        entry.outcome = outcome;
        entry.completedAt = new Date();
        if (extra) Object.assign(entry, extra);
        deps.completedItems().push(entry);
        if (typeof deps.renderCompletedItems === 'function') deps.renderCompletedItems();
    }

    /**
     * deps: { isGameOver, activeItems, definedHabits (getter), pointsPerHabit,
     *         getPlayerPoints, setPlayerPoints, updatePlayerDisplays,
     *         updateTaskCountDisplay, saveGame }
     * Habits (applyHabitIndulgence) called as a bare stable global.
     *
     * Sub-session 2b ([P1-DATA-005], NEGATIVE_HABITS_PLAN.md): the "I
     * indulged" player action for a negative-habit lurker. Mirrors
     * completeItem's habit branch but DEBITS points instead of awarding
     * them, zeroes the streak, and never touches XP — points only, per the
     * plan (a lapse isn't a defeat). No-op if the item isn't an active
     * negative-habit instance (applyHabitIndulgence's own no-op guard also
     * covers a misrouted positive habit, belt-and-suspenders).
     *
     * Since Habit Goals Build 2c (2026-11-01) the item IS kept in the Completed list as a Slipped
     * entry (keepSlippedEntry; it is not a completion and counts for nothing), so its logged time
     * stays visible and editable. Before that it was dropped, on the reasoning that a lapse isn't an
     * accomplishment. The fade-and-remove exit
     * mirrors completeItem's animation (no separate "got you" asset exists
     * yet — same visual treatment, different bookkeeping).
     *
     * Debits via Economy.applyIndulgenceCost (sub-session 3, 2026-07-19) —
     * NON-clamping, so the balance can go negative (debt), per
     * docs/ECONOMY.md. Uncompletion refunds elsewhere still use the
     * 0-floored Economy.subtractPoints — only indulgence goes negative.
     *
     * Sub-session 5 (Cheat Day token, 2026-07-19): if a Cheat Day is active
     * for THIS lurker's day (isCheatDayExcused), the debit is skipped
     * entirely and no occurrence is recorded — the day is EXCUSED, not a
     * success or a miss, so streak/occurrenceHistory are left untouched
     * (session 26, Fable). The marker is deliberately NOT cleared here
     * (changed 2026-07-19 session 57): since an excused indulge records no
     * occurrence, the marker is the ONLY state that tells the spawn dedupe
     * (Habits.selectHabitDefsToSpawn) the day is resolved — nulling it let a
     * same-day reload respawn the lurker with its cheat cover gone, so a
     * second indulge debited for real (the session-56 bug's excused-branch
     * variant). The marker is date-scoped, so it self-expires next calendar
     * day by comparison; "one use per token" is enforced structurally by the
     * spawn gate (at most one instance per day = at most one excused indulge
     * per token). Rollover (settleExcusedCheatDay) and check-in
     * (resolvePendingCheckIn) still clear it — by then the day is over.
     * Still exits with the same fade animation either path.
     */
    function indulgeHabit(itemId, deps, opts) {
        if (deps.isGameOver()) return;

        const item = deps.activeItems.find(i => i.id === itemId);
        if (!item || item.type !== 'habit') return;

        const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
        if (!habitDef || !habitDef.isNegative) return;
        // Limit timer (Build 4): indulging ends it, banking the time.
        if (typeof Timer !== 'undefined' && Timer.isRunning(item)) Timer.stop(item, Date.now());

        if (isCheatDayExcused(habitDef, item.originalDueDate)) {
            // Marker intentionally kept — see the header comment (session 57).
            // Goal tally (Build 3): an excused slip is still a slip for the goal (met = false); nothing is charged.
            applyGoalActual(item, habitDef, opts);
            recordGoalAnswer(item, habitDef, false, deps);
            keepSlippedEntry(item, { cheatDayExcused: true }, deps);
            deps.updatePlayerDisplays();
            deps.saveGame();
        } else {
            const result = Habits.applyHabitIndulgence(
                habitDef.streak, habitDef.occurrenceHistory, habitDef.isNegative, item.originalDueDate, {
                    pointsPerHabit: deps.pointsPerHabit,
                    rateWindow: CONFIG.HABIT_RATE_WINDOW,
                    rateMinSample: CONFIG.HABIT_RATE_MIN_SAMPLE,
                    rateTiers: CONFIG.HABIT_RATE_TIERS
                });

            if (result.noOp) return;

            habitDef.streak = result.streak;
            habitDef.occurrenceHistory = result.occurrenceHistory;

            deps.setPlayerPoints(Economy.applyIndulgenceCost(deps.getPlayerPoints(), result.pointsLost));
            // Daily record (D2): a real slip (the cheat-day-excused branch above records nothing).
            recordDaily(deps, 'lurk', { outcome: 'slipped', routineId: dailyRoutineIdForDef(habitDef, deps) });
            // Frozen routine slots: this indulge is a failure occurrence for
            // a negative habit — check the freeze trigger.
            maybeFreezeRoutine(habitDef, deps);
            applyGoalActual(item, habitDef, opts);
            recordGoalAnswer(item, habitDef, false, deps);
            keepSlippedEntry(item, null, deps);
            deps.updatePlayerDisplays();
            deps.saveGame();
        }

        // Fade out animation (same treatment as completeItem's exit).
        if (item.element) {
            item.element.style.transition = 'opacity 0.5s ease';
            item.element.style.opacity = '0';
        }

        // Remove item after fade animation
        setTimeout(() => {
            removeItem(itemId, deps);
        }, 500);
    }

    // Timer sessions (2026-11-04): js/timerSessions.js is a browser global; node tests require it.
    function sessionsCore() {
        if (typeof TimerSessions !== 'undefined') return TimerSessions;
        return typeof require === 'function' ? require('./timerSessions.js') : null;
    }
    // The shared tail of every Time Logged change: correct the daily record, refresh a Time-goal habit's recorded
    // `actual`, save, redraw the Completed list. `dayMs` = { "YYYY-MM-DD": signed ms }: the minutes to add to each local day.
    function dayFromKey(key) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
        return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : null; // noon: the same local day in any zone shift
    }
    function finishLoggedChange(item, done, dayMs, deps, exactWhen) {
        if (typeof deps.adjustDayTimer === 'function') {
            Object.keys(dayMs).forEach((key) => {
                const when = exactWhen || dayFromKey(key);
                if (!when || !dayMs[key]) return;
                try { deps.adjustDayTimer(when, Timer.recordKind(item), dayMs[key] / 60000); } catch (e) { /* a stats bug must never lose the edit */ }
            });
        }
        // Habit Goals Build 3 (daily record v5): a Time-goal habit's goal entry carries the logged minutes as its `actual`; keep it in
        // step with the edit (only an ALREADY-recorded entry changes, so an unanswered habit gets nothing).
        const changed = Object.keys(dayMs).some(k => dayMs[k] !== 0);
        if (changed && item.type === 'habit' && typeof deps.updateDayGoalActual === 'function' && typeof GoalCheck !== 'undefined') {
            try {
                const goal = Habits.goalOf(item.goal ? item : (typeof deps.definedHabits === 'function' ? deps.definedHabits().find(d => d.id === item.definitionId) : null));
                if (goal.type === 'time') {
                    const when = done && item.completedAt ? new Date(item.completedAt) : new Date();
                    deps.updateDayGoalActual(when, item.definitionId, GoalCheck.loggedMinutes(item));
                }
            } catch (e) { /* a stats bug must never lose the edit */ }
        }
        if (typeof deps.saveGame === 'function') deps.saveGame();
        if (done && typeof deps.renderCompletedItems === 'function') deps.renderCompletedItems();
    }
    function findLoggedItem(itemId, deps) {
        // Completed list first: a just-answered item can still sit in activeItems for its 0.5 s exit animation.
        const done = (typeof deps.completedItems === 'function') ? (deps.completedItems().find(i => i.id === itemId) || null) : null;
        const active = done ? null : (deps.activeItems || []).find(i => i.id === itemId);
        return { item: done || active, done: !!done };
    }

    /**
     * setLoggedTime -- Habit Goals Build 2c (2026-11-01, plan Decisions 12-14). Sets an item's logged time (`timerMsBanked`)
     * to `ms`, whether the item is still active or already in the Completed list (done / Resisted / Slipped), and corrects the
     * daily record by the difference on the item's OWN day: an active item -> today's working record; a completed item -> the
     * day of `completedAt` (the open record, or that day's closed record in deadline.days). An edit NEVER changes the answer
     * (done / Resisted / Slipped), points, XP or streaks, and it is refused while the timer is running (stop it first).
     * TIMER SESSIONS (Build B, 2026-11-04): a typed total changes only the item's untimed entry, so it can never go below the
     * recorded timer sessions: { ok:false, reason:'below-timed' } (the player edits a session instead). `opts.collapse` keeps the
     * old behaviour for internal callers with no message to show (a lower total folds the sessions into the untimed entry).
     * deps: { activeItems, completedItems (getter), adjustDayTimer(when: Date, kind, deltaMin), saveGame,
     *         renderCompletedItems? }. Returns { ok, deltaMin, completed } or { ok:false, reason }.
     */
    function setLoggedTime(itemId, ms, deps, opts) {
        if (typeof Timer === 'undefined') return { ok: false, reason: 'unavailable' };
        const { item, done } = findLoggedItem(itemId, deps);
        if (!item) return { ok: false, reason: 'missing' };
        if (Timer.isRunning(item)) return { ok: false, reason: 'running' };
        const TS = sessionsCore();
        let delta;
        if (TS && !(opts && opts.collapse)) {
            const n = Number(ms);
            if (!Number.isFinite(n)) return { ok: false, reason: 'invalid' };
            const r = TS.setTotal(item, Math.min(TS.MAX_TOTAL_MS, Math.max(0, n)));
            if (!r.ok) return { ok: false, reason: r.reason };
            if (item.timerMsBanked === 0) item.timerPaused = false; // nothing left to resume
            delta = r.deltaMs;
        } else {
            delta = Timer.setLogged(item, ms);
            if (delta === null) return { ok: false, reason: 'invalid' };
        }
        const deltaMin = delta / 60000;
        // A typed total lands on the item's OWN day (completedAt for a completed item, else today), as it always did.
        const when = done && item.completedAt ? new Date(item.completedAt) : new Date();
        const day = {};
        if (deltaMin !== 0) day[TS ? TS.dayKey(when.getTime()) : 'now'] = delta;
        finishLoggedChange(item, done, day, deps, when);
        return { ok: true, deltaMin, completed: done };
    }

    /**
     * changeSession -- Timer sessions Build B (2026-11-04; docs/TIMER_SESSIONS_PLAN.md). Edits, deletes or adds ONE timer session of
     * an active or completed item. change: { type:'edit', index, start, end } | { type:'delete', index } | { type:'add', start, end }.
     * Refused while the timer runs ('running') or when TimerSessions.validate says no (reason passes through). Shortening or deleting
     * a session over minutes when its zombie was attacking takes back the halved damage (one way only): the church is hit through
     * the normal damage path (deps.damageBase) and the run's blame record, never below 1 HP (TimerSessions.capCharge), and the day's
     * `tcorr` counter records it. Each affected day's timer minutes are corrected (a session counts on the day it ENDS). Never
     * touches the answer, points, XP, streaks or the routine hero.
     * deps: setLoggedTime's + { getBaseHealth, damageBase(amount), isGameOver?, recordDaily?, getCurrentRunStats? }.
     * Returns { ok, deltaMin, chargedHp, chargeHp, completed } | { ok:false, reason }.
     */
    function changeSession(itemId, change, deps, opts) {
        const TS = sessionsCore();
        if (typeof Timer === 'undefined' || !TS) return { ok: false, reason: 'unavailable' };
        const { item, done } = findLoggedItem(itemId, deps);
        if (!item) return { ok: false, reason: 'missing' };
        if (Timer.isRunning(item)) return { ok: false, reason: 'running' };
        const nowMs = (opts && typeof opts.now === 'number') ? opts.now : Date.now();
        const r = TS.apply(item, change, { now: nowMs });
        if (!r.ok) return { ok: false, reason: r.reason };
        if (item.timerMsBanked === 0) item.timerPaused = false;
        let chargedHp = 0;
        if (r.chargeHp > 0 && typeof deps.getBaseHealth === 'function' && typeof deps.damageBase === 'function'
            && !(typeof deps.isGameOver === 'function' && deps.isGameOver())) {
            chargedHp = TS.capCharge(r.chargeHp, deps.getBaseHealth());
            if (chargedHp > 0) {
                // Each step on its own: a stats bug must never lose the correction or skip the next record.
                try { deps.damageBase(chargedHp); } catch (e) { /* ignore */ }
                try { recordRunDamageForItem(item, chargedHp, nowMs, deps); } catch (e) { /* run history blame, same as a live tick */ }
                try { if (typeof deps.recordDaily === 'function') deps.recordDaily('tcorr', { hp: chargedHp }); } catch (e) { /* ignore */ }
            }
        }
        finishLoggedChange(item, done, r.dayDeltas, deps);
        return { ok: true, deltaMin: r.deltaMs / 60000, chargedHp, chargeHp: r.chargeHp, completed: done };
    }

    /**
     * deps: { completedItems (getter), baseWidth, gameCanvas, enemyWidth,
     *         habitEnemyWidth, habitStreakBonusThreshold,
     *         habitStreakStrongThreshold, handleEnemyClick,
     *         activeItems, createListItem, sortAndRenderActiveList,
     *         resetAllSubTaskCheckboxes, updateTaskCountDisplay,
     *         renderCompletedItems, xpPerTaskDefeat, pointsPerTask,
     *         xpPerHabitComplete, pointsPerHabit, definedHabits (getter),
     *         getPlayerXP, setPlayerXP, getPlayerPoints, setPlayerPoints,
     *         updatePlayerDisplays, saveGame, calculateTimelineXWithClustering,
     *         getSubTaskClusterOffset, getItemTopPosition }
     * Habits (applyHabitUncompletion) called as a bare stable global.
     * markAsOverdue is a module-internal call.
     */
    function uncompleteItem(itemId, deps) {
        const completedIndex = deps.completedItems().findIndex(i => i.id === itemId);
        if (completedIndex === -1) return;

        const item = deps.completedItems()[completedIndex];

        // Habit Goals Build 2c (Decision 15): a Slipped entry has no undo in v1 (it would have to give back the points and the
        // streak). Its checkbox is replaced by a tag in the list; this is the backstop for any other caller.
        if (item.outcome === 'indulged' || item.fromCheckIn === true) {
            if (typeof deps.renderCompletedItems === 'function') deps.renderCompletedItems();
            return;
        }

        // A completed row whose habit was since archived ("deleted") can't be
        // undone — it would respawn a zombie for a habit that no longer
        // exists. Re-render so the unchecked checkbox snaps back to checked.
        if (item.type === 'habit') {
            const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
            if (habitDef && habitDef.archivedAt) {
                if (typeof deps.renderCompletedItems === 'function') deps.renderCompletedItems();
                return;
            }
        }

        // KO ghosts: the refund mirrors what the completion paid (factor), then
        // the restored item takes the routine's CURRENT state — still KO'd = still
        // a ghost; revived since = a normal live item.
        const wasGhost = item.koGhost === true;
        const refundPoints = points => (wasGhost ? Math.round(points * CONFIG.KO_GHOST_POINTS_FACTOR) : points);
        {
            const owner = findRoutineForItem(item, deps);
            item.koGhost = !!(owner && owner.koState);
        }

        // Remove from completed items
        deps.completedItems().splice(completedIndex, 1);

        // Daily record (D2): remember when it was completed and whether it was
        // late BEFORE both are cleared, so the undo reverses the same buckets.
        const dailyCompletedAtMs = item.completedAt ? new Date(item.completedAt).getTime() : Date.now();
        const dailyWasLate = dailyIsLate(item);
        let dailyPointsLost = 0;

        // Remove completion timestamp (and the Resisted tag: it is a live zombie again)
        delete item.completedAt;
        delete item.outcome;

        // Reset overdue status (they can start fresh)
        item.isOverdue = false;
        item.lastDamageTickTime = null;

        // Recalculate position based on current time
        const currentTime = new Date();
        item.x = deps.calculateTimelineXWithClustering(item, currentTime);

        // Check if it should be marked as overdue
        if (item.dueDateTime <= currentTime) {
            markAsOverdue(item, currentTime, deps);
            // Clean-slate damage clock (DECISIONS.md 2026-10-12, Jeremy): like
            // an edit-into-the-past and a created-already-overdue item, the
            // clock starts NOW. markAsOverdue parks it at the (past) due time,
            // which would replay every missed 5-min interval at tick speed.
            item.lastDamageTickTime = currentTime.getTime();
            item.x = deps.baseWidth + deps.getSubTaskClusterOffset(item);
        }

        // Recreate enemy element
        const itemElement = document.createElement('div');
        itemElement.classList.add('enemy');
        itemElement.classList.add(`category-${item.category}`);
        itemElement.classList.add('zombie-sprite');
        itemElement.classList.add(`zombie-${item.category}`);

        const itemSpriteWidth = (item.type === 'habit') ? deps.habitEnemyWidth : deps.enemyWidth;
        // 2026-07-21: habits render at regular (128) size now, matching
        // spawning.js's resolveEnemyVisual — see docs/DECISIONS.md. This was
        // previously hardcoded to 70 here, out of sync with spawning.js's own
        // 128 (a pre-existing divergence in this hand-duplicated block, see
        // ROADMAP.md's "uncompleteItem hand-duplicates..." note).
        const itemSpriteHeight = 128;

        itemElement.style.width = `${itemSpriteWidth}px`;
        itemElement.style.height = `${itemSpriteHeight}px`;
        // [P2-GAME-010] Stage 2a: animated sprite child, same as spawning.js.
        if (typeof SpriteAnim !== 'undefined') SpriteAnim.attach(itemElement, itemSpriteWidth);

        if (item.type === 'task' && item.isHighPriority) {
            itemElement.classList.add('high-priority');
        } else if (item.type === 'habit') {
            itemElement.classList.add('habit-enemy');
            if (item.isNegative) {
                itemElement.classList.add('negative-habit');
            }
            if (item.streak >= deps.habitStreakBonusThreshold) {
                itemElement.classList.add('high-streak');
            }
            // Stronger tier ([P2-UI-009], session 59) — mirrors
            // spawning.js's resolveEnemyVisual (additive, not exclusive).
            if (deps.habitStreakStrongThreshold != null &&
                item.streak >= deps.habitStreakStrongThreshold) {
                itemElement.classList.add('super-streak');
            }
        }

        // Position the enemy
        itemElement.style.left = Math.max(deps.baseWidth, item.x) + 'px';
        itemElement.style.top = deps.getItemTopPosition(item, itemSpriteHeight) + 'px';

        // Set up click handler
        itemElement.dataset.itemId = item.id;
        itemElement.addEventListener('click', () => deps.handleEnemyClick(item.id));

        // Add to game canvas
        deps.gameCanvas.appendChild(itemElement);
        item.element = itemElement;
        // markAsOverdue (above) ran BEFORE this element existed, so its
        // `enemy-at-base` class went to the old/discarded element. Re-apply it
        // here or an undone past-due item walks instead of attacking
        // (found live 2026-10-12).
        if (item.isOverdue) itemElement.classList.add('enemy-at-base');

        // Add back to active items first
        deps.activeItems.push(item);

        // If this is a sub-task, re-add it to parent's sub-task list
        if (item.parentId) {
            const parentTask = deps.activeItems.find(parent => parent.id === item.parentId);
            if (parentTask) {
                // Add back to parent's subTasks array if not already there
                if (!parentTask.subTasks.includes(item.id)) {
                    parentTask.subTasks.push(item.id);
                    parentTask.totalSubTasks = parentTask.subTasks.length;

                    // Decrement the completed sub-tasks count since we're restoring this one
                    if (parentTask.completedSubTasks > 0) {
                        parentTask.completedSubTasks--;
                    }

                    // Refresh parent task's list item to show the restored sub-task
                    if (parentTask.listItemElement) {
                        parentTask.listItemElement.remove();
                        deps.createListItem(parentTask);
                        // Re-render the active list to show the updated parent task
                        deps.sortAndRenderActiveList();

                        // Force comprehensive checkbox reset after DOM update
                        setTimeout(() => {
                            deps.resetAllSubTaskCheckboxes();
                        }, 10);

                        // Also do an immediate reset
                        deps.resetAllSubTaskCheckboxes();
                    }
                }
            }
        } else {
            // Top-level item: rebuild its own agenda row from scratch (fixed
            // 2026-07-19 session 58 — the "stale checkbox" bug found session
            // 7 live playtest, ROADMAP known bugs). Nothing here ever sets
            // `checked = true` in code — createListItem always builds the
            // "Mark as Complete" checkbox unchecked; it becomes checked only
            // via the native browser click that originally completed the
            // item. That old DOM node (with checked now baked in) was never
            // discarded: it stayed on `item.listItemElement`, detached but
            // intact, while the item lived in completedItems. Reusing it here
            // — as sortAndRenderActiveList does with whatever
            // item.listItemElement currently points at — re-inserted a
            // pre-checked checkbox for a freshly-active item. Rebuilding via
            // createListItem (same helper the parent-rebuild branch above
            // already uses for the identical reason) guarantees a fresh,
            // unchecked row. Cosmetic only — confirmed XP/points/task-count
            // already round-tripped correctly without this.
            if (item.listItemElement) item.listItemElement.remove();
            deps.createListItem(item);
        }
        // Note: Sub-tasks should never get their own main list item,
        // they are only displayed within their parent's list item

        // Update displays
        deps.updateTaskCountDisplay();
        deps.sortAndRenderActiveList();
        deps.renderCompletedItems();

        // Reverse the XP and points gained (if any)
        if (item.type === 'task') {
            // Sub-task economy refund: mirrors completeItem's award EXACTLY by reading back what it stamped (`subXpAwarded`,
            // `taskPointsAwarded`), so the 2026-11-11 cap / points change cannot unbalance an undo. An item completed before
            // the stamps existed falls back to the rule that paid it (sub 5 XP + 1 pt; a parent that had subs paid 0 pts).
            const isSub = !!item.parentId;
            const LEGACY_SUBTASK_POINTS = 1;
            const hadSubTasks = !isSub && item.completedSubTasks > 0;
            const xpLost = isSub
                ? (Number.isFinite(item.subXpAwarded) ? item.subXpAwarded : CONFIG.SUBTASK_XP)
                : deps.xpPerTaskDefeat;
            const pointsLost = Number.isFinite(item.taskPointsAwarded)
                ? item.taskPointsAwarded
                : Economy.taskPoints(item.isHighPriority, isSub ? LEGACY_SUBTASK_POINTS : (hadSubTasks ? 0 : deps.pointsPerTask));
            if (isSub) {
                const family = deps.activeItems.find(candidate => candidate.id === item.parentId);
                if (family && Number.isFinite(family.subXpEarned)) family.subXpEarned = Math.max(0, family.subXpEarned - xpLost);
                delete item.subXpAwarded;
            }
            delete item.taskPointsAwarded;

            dailyPointsLost = refundPoints(pointsLost);
            deps.setPlayerXP(Math.max(0, deps.getPlayerXP() - xpLost));
            deps.setPlayerPoints(Economy.subtractPoints(deps.getPlayerPoints(), refundPoints(pointsLost)));
            // Achievements sub-session 2 (session 65): symmetric lifetime
            // decrement (plan scope guard — complete→uncomplete can't farm
            // badge progress). An unlock already fired stays unlocked
            // (never revoked); only the counter reverses. pointsRecoveries
            // is deliberately NOT decremented when this subtract dips the
            // balance negative again — dipping negative is a new economy
            // event, not an undo of the earlier recovery, and Back in Black
            // is single-tier so the counter can't be farmed into more badges.
            if (typeof deps.recordLifetime === 'function') {
                deps.recordLifetime(item.parentId ? 'subtaskCompleted' : 'taskCompleted', -1);
            }
            // Routine task: undo the success occurrence. Back on the board
            // already overdue (re-added above past its due time) -> it is a
            // miss again; otherwise the day is open, so no entry until it
            // completes or goes overdue.
            if (item.isOverdue) recordRoutineTaskOccurrence(item, false, deps);
            else removeRoutineTaskOccurrence(item, deps);
        } else if (item.type === 'habit') {
            const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
            if (habitDef) {
                const result = Habits.applyHabitUncompletion(
                    habitDef.streak, habitDef.occurrenceHistory, habitDef.isNegative, item.originalDueDate, {
                        xpPerHabitComplete: deps.xpPerHabitComplete,
                        pointsPerHabit: deps.pointsPerHabit,
                        rateWindow: CONFIG.HABIT_RATE_WINDOW,
                        rateMinSample: CONFIG.HABIT_RATE_MIN_SAMPLE,
                        rateTiers: CONFIG.HABIT_RATE_TIERS
                    });
                habitDef.streak = result.streak;
                habitDef.lastCompletionDate = result.lastCompletionDate;
                habitDef.occurrenceHistory = result.occurrenceHistory;
                // Back on the board already overdue (markAsOverdue above recorded
                // the day's miss, then the removal just wiped it): a positive habit
                // you un-check after its due time is a MISS again, not a day that
                // vanished from the record. Same rule routine tasks follow
                // (2026-10-31, Jeremy). An open day (not yet due) stays empty.
                if (item.isOverdue && !habitDef.isNegative) {
                    habitDef.occurrenceHistory = Habits.recordOccurrence(
                        habitDef.occurrenceHistory, Habits.toOccurrenceDate(item.originalDueDate),
                        false, CONFIG.HABIT_RATE_WINDOW
                    );
                }

                dailyPointsLost = refundPoints(result.pointsLost);
                deps.setPlayerXP(Math.max(0, deps.getPlayerXP() - result.xpLost));
                deps.setPlayerPoints(Economy.subtractPoints(deps.getPlayerPoints(), refundPoints(result.pointsLost)));
                // Achievements sub-session 2 (session 65): symmetric lifetime
                // decrement, same reasoning as the task branch above.
                // bestHabitStreak is a high-water mark — applyHabitUncompletion
                // already rolled the live streak back, and the recorded best
                // deliberately does NOT roll back with it.
                if (typeof deps.recordLifetime === 'function') {
                    deps.recordLifetime('habitCompleted', -1);
                    // Iron Will: un-resisting a Break habit reverses its count (no farming by redo).
                    if (habitDef.isNegative === true) deps.recordLifetime('breakResisted', -1);
                }
            }
        }

        // Hero/routine XP ([P1-UI-006]): mirror the award exactly, off the
        // stamp completeItem left on the item (see refundRoutineXpForItem).
        refundRoutineXpForItem(item, deps);

        // Daily record (D2): State.bumpToday skips this when the completion
        // belongs to an already-closed day (payload.at is that day's time).
        recordDaily(deps, 'uncomplete', {
            kind: dailyKindFor(item), category: item.category,
            at: dailyCompletedAtMs, late: dailyWasLate, points: dailyPointsLost,
            routineId: dailyRoutineId(item, deps),
            pri: dailyTakesPrioritySlot(item, deps),
            priQ: item.creditedOnTime !== true && dailyTakesPrioritySlot(item, deps) && dailyPriorityQualifies(item, dailyCompletedAtMs) // v14: mirrors the completion
        });
        delete item.creditedOnTime; // a later re-completion is judged afresh
        if (item.priorityPulledForward) { item.isHighPriority = false; delete item.priorityPulledForward; syncPriorityLook(item); } // early finish undone: no slot stands on its due day (today's stays spent)
        goalProgress(item, deps, -1);
        // Habit Goals Build 3 (daily record v5): the undone answer's goal entry goes with it (same closed-day guard via `at`).
        if (item.type === 'habit') {
            recordDaily(deps, 'goalClear', { habitId: item.definitionId, at: dailyCompletedAtMs });
            delete item.goalActual;
        }

        deps.updatePlayerDisplays();
        deps.saveGame();
    }

    /**
     * deps: { definedHabits (getter), saveGame, getCurrentRunStats? }
     * Habits (resetStreakOnOverdue) called as a bare stable global.
     */
    function markAsOverdue(item, currentTime, deps) {
        if (item.isOverdue) return;
        // Defensive guard (session 27): a negative-habit lurker must never go
        // overdue. The primary exclusions live in loop.js/damage.js (the
        // three damage-tick paths never call this for a lurker in the first
        // place), but this belt-and-suspenders check also protects
        // recomputeOverdueStateAfterEdit's "pulled into the past" branch,
        // which calls markAsOverdue directly.
        if (isNonThreatening(item)) return;

        item.isOverdue = true;
        item.lastDamageTickTime = item.dueDateTime.getTime();

        // Daily record (D2): a one-off task / sub-task going overdue is a miss
        // (habit misses are recorded below, next to the run-stats miss, so the
        // edit-into-the-past correction `skipHabitMiss` stays out of the day).
        // Hour = the due time's hour (when it went wrong), not when we noticed.
        if (item.type !== 'habit') {
            recordDaily(deps, 'overdue', {
                kind: dailyKindFor(item), category: item.category, at: item.dueDateTime.getTime(),
                routineId: dailyRoutineId(item, deps)
            });
            // Routine task: a miss occurrence for the hero star rate (an edit
            // into the past is a correction, not a miss -- same skipHabitMiss
            // rule as habits below).
            if (!deps.skipHabitMiss) recordRoutineTaskOccurrence(item, false, deps);
        }

        if (item.element) {
            item.element.classList.add('enemy-at-base');
            // Start-time work window is over: no longer waiting at the church, it attacks.
            item.element.classList.remove('work-waiting', 'lurker-parked');
        }
        if (item.listItemElement) {
            item.listItemElement.classList.add('overdue-list-item');
            item.listItemElement.classList.remove('work-waiting-list-item');
        }

        // [P2-GAME-010] Stage 1 (2026-07-19, session 60): drop any walk-
        // urgency tier class — the item has arrived, `enemy-at-base` above
        // owns its visual from here. Centralized HERE (not just loop.js's
        // tick-transition call site) because recomputeOverdueStateAfterEdit
        // also calls markAsOverdue directly when an edit pulls a due date
        // into the past — found live in Chrome this session: editing
        // "Urgent Test"'s due time into the past left `urgency-urgent`
        // stuck on the element alongside the new `enemy-at-base` pulse,
        // since that edit path never went through loop.js's own clear.
        if (item.element && item.urgencyTier) {
            item.element.classList.remove('urgency-' + item.urgencyTier);
            item.urgencyTier = null;
        }

        // Reset habit streak (visual) AND record a miss occurrence for the
        // rate-based bonus (session 16). occurrenceHistory keys off the
        // instance's originalDueDate — the scheduled day this miss belongs to.
        // deps.skipHabitMiss (2026-10-21, Jeremy): an EDIT that pulls a habit's
        // time into the past is a bookkeeping correction, not a dodged attack,
        // so it must not record a missed occurrence / reset the streak (set by
        // recomputeOverdueStateAfterEdit; the natural overdue transition in the
        // loop never sets it).
        if (item.type === 'habit' && !deps.skipHabitMiss) {
            const habitDef = deps.definedHabits().find(def => def.id === item.definitionId);
            if (habitDef) {
                const result = Habits.applyHabitOverdue(
                    habitDef.streak, habitDef.occurrenceHistory, habitDef.isNegative,
                    item.originalDueDate, CONFIG.HABIT_RATE_WINDOW
                );
                habitDef.streak = result.streak;
                habitDef.occurrenceHistory = result.occurrenceHistory;

                // Run history (sub-session 2, session 53): record the miss
                // here, mirroring the occurrenceHistory write immediately
                // above — this is the app's existing "a habit instance
                // became overdue" recording point. Negative habits never
                // reach this branch (isNonThreatening excludes them from
                // ever going overdue), so this only fires for positive
                // habits. NOT corrected if the instance is later completed
                // anyway — see completeItem's own comment on why (counters
                // describe what occurred, not a net ledger).
                if (typeof deps.getCurrentRunStats === 'function') {
                    RunStats.recordHabitMissed(deps.getCurrentRunStats());
                }
                recordDaily(deps, 'overdue', {
                    kind: 'habit', category: item.category, at: item.dueDateTime.getTime(),
                    routineId: dailyRoutineId(item, deps)
                });

                if (result.wasReset) {
                    // Update streak display in list
                    if (item.listItemElement) {
                        const streakSpan = item.listItemElement.querySelector('.item-streak');
                        if (streakSpan) streakSpan.textContent = 'Streak: 0';
                    }

                    // Remove high-streak visual effects (both tiers —
                    // [P2-UI-009] session 59 added the stronger one).
                    if (item.element) {
                        item.element.classList.remove('high-streak');
                        item.element.classList.remove('super-streak');
                    }
                }
            }
        }
        deps.saveGame();
    }

    // Re-derives isOverdue from the item's CURRENT dueDateTime — call after any
    // edit that changes an item's due date, since isOverdue is otherwise only
    // ever set forward by markAsOverdue/updateActiveItems and never re-checked.
    // Without this, editing an overdue task's deadline into the future left it
    // camped at the base still taking damage (see showEditTaskModal save
    // handler, DECISIONS.md 2026-07-17).
    /**
     * deps: { baseWidth, calculateTimelineXWithClustering, getSubTaskClusterOffset }
     * plus everything markAsOverdue needs, since this may call it.
     */
    function recomputeOverdueStateAfterEdit(item, deps) {
        // A negative-habit lurker has no overdue state to recompute (session
        // 27) — without this guard, an edit-triggered call would overwrite
        // its fixed lurk x with a timeline/base position.
        if (isNonThreatening(item)) return;

        const now = new Date();
        const shouldBeOverdue = item.dueDateTime <= now;

        if (item.isOverdue && !shouldBeOverdue) {
            // Pushed back into the future: un-overdue it.
            item.isOverdue = false;
            item.lastDamageTickTime = null;
            if (item.element) item.element.classList.remove('enemy-at-base');
            if (item.listItemElement) item.listItemElement.classList.remove('overdue-list-item');
            item.x = deps.calculateTimelineXWithClustering(item, now);
            if (item.element) item.element.style.left = Math.max(deps.baseWidth, item.x) + 'px';
        } else if (!item.isOverdue && shouldBeOverdue) {
            // Pulled into the past: it's overdue starting now. markAsOverdue
            // parks the damage clock at the DUE time (see its own comment) —
            // for an edit that pulls a due date hours/days into the past,
            // the live loop would then replay every missed interval at one
            // per 50ms tick (found 2026-07-20, visual-audit session: a
            // same-day 10PM->9AM edit dealt -92 HP in seconds). Design
            // decision (Jeremy, Fable, same session — see DECISIONS.md): an
            // edit is a bookkeeping correction, not evidence of an attack
            // the player dodged, so NOTHING is back-charged — start the
            // clock at the edit landing instead, matching the
            // created-already-overdue precedent in spawning.js. Live damage
            // from this point forward stays uncapped/unbounded by design —
            // this only removes the retroactive back-charge, not ongoing
            // pressure.
            markAsOverdue(item, now, Object.assign({}, deps, { skipHabitMiss: true }));
            item.lastDamageTickTime = now.getTime();
            item.x = deps.baseWidth + deps.getSubTaskClusterOffset(item);
            if (item.element) item.element.style.left = Math.max(deps.baseWidth, item.x) + 'px'; // floor at the base edge (negative sub fan offset)
        }
    }

    // Pure clamp rule for the dependent-due-dates model ([P1-DATA-004]
    // sub-session 2, Jeremy's fork verdict 2026-07-19): a sub-task's due date
    // may be EARLIER than its parent's deadline, never later. Returns a NEW
    // Date when clamping (never mutates), the original value otherwise.
    function clampedSubTaskDueDate(dueDateTime, parentTask) {
        if (!parentTask || !(parentTask.dueDateTime instanceof Date)) return dueDateTime;
        return dueDateTime > parentTask.dueDateTime ? new Date(parentTask.dueDateTime) : dueDateTime;
    }

    // Parent-deadline-edit half of the clamp model: when a parent's deadline
    // is pulled EARLIER, every child now due later than it re-clamps DOWN to
    // the new deadline, routed through recomputeOverdueStateAfterEdit per
    // child so overdue flags/damage-tick state/positions stay correct for
    // free (a clamp can pull a child into the past → child goes overdue via
    // markAsOverdue, exactly like a manual edit would). Pushing the parent
    // LATER is a no-op here by construction — children are then simply
    // "earlier", which is legal (NOT the delta-shift model; see
    // SUBTASKS_PLAN.md fork 3). Returns the clamped children so callers can
    // refresh UI. deps: same shape as recomputeOverdueStateAfterEdit's.
    function clampSubTasksToParentDeadline(parentTask, deps) {
        if (!parentTask || parentTask.type !== 'task' || parentTask.parentId) return [];
        const clamped = [];
        deps.activeItems.forEach(child => {
            if (child.parentId !== parentTask.id || child.type !== 'task') return;
            if (child.dueDateTime > parentTask.dueDateTime) {
                const oldChildDue = child.dueDateTime;
                child.dueDateTime = new Date(parentTask.dueDateTime);
                syncPriorityOnMove(child, oldChildDue, deps); // pulled onto the parent's day: its own priority does not carry over
                recomputeOverdueStateAfterEdit(child, deps);
                clamped.push(child);
            }
        });
        return clamped;
    }

    // ---------------------------------------------------------------------------------------------------------------------
    // "Not needed" passes (2026-11-13, Jeremy + Opus 5.5; js/notNeeded.js has the rules; DECISIONS 2026-11-13 (Delete Task and Not needed
    // today: design)). deps (on top of removeItem's): getNotNeededUses, setNotNeededUses, notNeededCap, weekStartsOn, isGameOver,
    // definedHabits, definedTasks, createListItem, sortAndRenderActiveList, and recomputeOverdueStateAfterEdit's own deps.
    // ---------------------------------------------------------------------------------------------------------------------

    /** Is this item, or any sub-task under it, due / overdue? (Deleting a parent takes its sub-tasks with it.) */
    function isAttackingTree(item, deps) {
        if (!item) return false;
        if (NotNeeded.isDue(item, Date.now())) return true;
        return (deps.activeItems || []).some(child => child.parentId === item.id && isAttackingTree(child, deps));
    }

    function notNeededCtx(item, action, deps) {
        return {
            item,
            action,
            nowMs: Date.now(),
            uses: typeof deps.getNotNeededUses === 'function' ? deps.getNotNeededUses() : [],
            cap: deps.notNeededCap,
            weekStartsOn: deps.weekStartsOn,
            attacking: isAttackingTree(item, deps),
            gameOver: typeof deps.isGameOver === 'function' ? !!deps.isGameOver() : false,
        };
    }

    /**
     * What would `action` ('delete' | 'notNeeded') do to this item right now? The NotNeeded.plan result plus `subTaskCount` (how many
     * sub-tasks a delete would take with it, for the confirm window). Changes nothing; the UI calls it to draw its buttons.
     */
    function planNotNeeded(itemId, action, deps) {
        const item = (deps.activeItems || []).find(i => i.id === itemId);
        const plan = NotNeeded.plan(notNeededCtx(item, action, deps));
        const subTaskCount = item ? (deps.activeItems || []).filter(c => c.parentId === item.id).length : 0;
        const passesNow = plan.usesPass ? plan.left + 1 : plan.left;
        return Object.assign({}, plan, { subTaskCount, passesNow, resetMs: NotNeeded.nextResetMs(Date.now(), deps.weekStartsOn) });
    }

    /** Passes left this week (for the player panel and Stats). */
    function notNeededPassesLeft(deps) {
        return NotNeeded.passesLeft(deps.getNotNeededUses(), Date.now(), deps.notNeededCap, deps.weekStartsOn);
    }

    function spendNotNeededPass(deps) {
        if (typeof deps.setNotNeededUses !== 'function') return;
        deps.setNotNeededUses(NotNeeded.addUse(deps.getNotNeededUses(), Date.now(), deps.weekStartsOn));
        recordDaily(deps, 'notNeeded', {}); // daily record v17
    }

    /**
     * Delete a one-off task or sub-task for good (and its sub-tasks). Free while nothing under it is due; once overdue it spends a pass.
     * No XP, no points, no damage change (damage already taken stays), nothing recorded as done. A deleted priority keeps its slot spent
     * (PrioritySlots: a slot is never given back) -- unless its due day has not started (Planning ahead: a free draft until then).
     * Returns the plan: { ok: false, reason } when refused.
     */
    function deleteTask(itemId, deps) {
        const check = planNotNeeded(itemId, 'delete', deps);
        if (!check.ok) return check;
        if (check.usesPass) spendNotNeededPass(deps);
        releaseDeletedPriorities(itemId, deps);
        removeItem(itemId, deps); // stops a running timer, cascades to sub-tasks, fixes the parent's counters, saves
        return check;
    }

    // The task and any sub-task under it that owns a slot (inherited ones ride on the parent's) give it back when due on a day not started yet.
    function releaseDeletedPriorities(itemId, deps) {
        if (typeof PrioritySlots === 'undefined' || !hasSlotDeps(deps)) return;
        const today = todayPriorityKey();
        (deps.activeItems || []).forEach((t) => {
            if (!t || t.type !== 'task' || (t.id !== itemId && t.parentId !== itemId)) return;
            if (!t.isHighPriority || t.priorityInherited) return;
            const key = PrioritySlots.dayKey(t.dueDateTime);
            if (PrioritySlots.isOpenDay(key, today)) releasePrioritySlot(key, deps);
        });
    }

    /**
     * "Not needed today". Always spends a pass, and only before the item is due:
     *   - a Build habit or a routine task: today's instance leaves the board and the definition's `skipDayDate` keeps it from coming back
     *     (no occurrence recorded; streak and history untouched, like Skip Day);
     *   - a one-off task: moves a day later (same time of day), once per task (`notNeededMoved`); its priority does not carry over.
     */
    function markNotNeeded(itemId, deps) {
        const item = (deps.activeItems || []).find(i => i.id === itemId);
        const check = planNotNeeded(itemId, 'notNeeded', deps);
        if (!check.ok) return check;

        if (check.effect === 'skip-day') {
            const dateKey = Habits.toOccurrenceDate(item.originalDueDate || item.dueDateTime);
            const def = item.type === 'habit'
                ? (deps.definedHabits() || []).find(d => d.id === item.definitionId)
                : routineTaskDefFor(item, deps);
            if (def) def.skipDayDate = dateKey;
            spendNotNeededPass(deps);
            removeItem(itemId, deps);
            return check;
        }

        // 'move-tomorrow': the same steps as the Edit Task save (due + start, anytime flag, priority, overdue re-check, row refresh).
        const oldDue = new Date(item.dueDateTime);
        const newDue = new Date(oldDue.getTime());
        newDue.setDate(newDue.getDate() + 1);
        item.dueDateTime = newDue;
        if (item.startDateTime instanceof Date && !isNaN(item.startDateTime.getTime())) {
            const newStart = new Date(item.startDateTime.getTime());
            newStart.setDate(newStart.getDate() + 1);
            item.startDateTime = newStart;
        }
        item.notNeededMoved = true;
        syncAnytimeFlag(item);
        syncPriorityOnMove(item, oldDue, deps);
        recomputeOverdueStateAfterEdit(item, deps);
        spendNotNeededPass(deps);
        if (item.listItemElement) {
            item.listItemElement.remove();
            if (!item.parentId && typeof deps.createListItem === 'function') deps.createListItem(item);
        }
        if (typeof deps.sortAndRenderActiveList === 'function') deps.sortAndRenderActiveList();
        deps.updateTaskCountDisplay(); // the week strip: the task changed days
        deps.saveGame();
        return check;
    }

    return {
        isNonThreatening,
        ghostAdjustedPoints,
        syncGhostLook,
        createTaskItemData,
        resolveStartDateTime,
        isAnytimeTask,
        isAnytimeDueTime,
        syncAnytimeFlag,
        setPriority, syncPriorityOnMove, prioritySlotsFor, syncPriorityLook,
        ANYTIME_DUE_TIME,
        clampedSubTaskDueDate,
        clampSubTasksToParentDeadline,
        completeItem,
        indulgeHabit,
        setLoggedTime,
        changeSession,
        removeItem,
        settleStaleRecurringInstance,
        markPendingCheckIn,
        resolvePendingCheckIn,
        isCheatDayExcused,
        settleExcusedCheatDay,
        useSkipDayOnItem,
        useSickDayGlobally,
        isAttackingTree,
        notNeededPassesLeft,
        planNotNeeded,
        deleteTask,
        markNotNeeded,
        uncompleteItem,
        uncompleteItemWithDuePrompt,
        markAsOverdue,
        recomputeOverdueStateAfterEdit,
        findRoutineForItem,
        damageRoutineForItem,
        recordRunDamageForItem
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = Items;
}
