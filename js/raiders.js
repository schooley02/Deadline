/**
 * Raiders -- the rules core for habits-as-raiders (Build A, 2026-12-01; design in docs/RAIDER_PLAN.md).
 *
 * PURE: no DOM, no State, no clock reads, no randomness (rule 3: no random outcome anywhere, so run analysis stays clean).
 * Every function takes what it needs and returns new values, the same pattern as shop.js / runCarryover.js. NOTHING in the
 * game calls this yet (Build A changes no visible behaviour); Build B wires the Build Habit raiders, Build C the markers,
 * Build D the Break Habit bushes.
 *
 * What lives here
 *   1. The item earn log      -- `inventory` is only counts, so "most recently earned" needs an order: `inventoryLog`.
 *   2. Theft pick             -- the most recently earned STEALABLE held item (shop-sold consumables only, never a goal reward).
 *   3. Build Habit hour       -- one raider's phase at any moment, and which damage applies over a stretch of time
 *                                (live tick or away catch-up use the same math, so the result never depends on the game being open).
 *   4. Break Habit outcomes   -- indulged / avoided.
 *   5. Win-back               -- a stolen item returns after CONFIG.RAIDERS.WIN_BACK_COMPLETIONS completions; un-complete takes a step back.
 *   6. Markers                -- which marker a habit leaves on the field for the day (sack / crate / shield).
 *
 * Jeremy's answers that shape the damage split (2026-12-01): while she holds an item hostage the CHURCH takes no damage (the
 * theft is its penalty) but her hits STILL damage the routine she belongs to ("a well built routine gets punished by the pieces
 * that aren't working"). With nothing to steal she damages church and routine exactly as a habit does today.
 */
const Raiders = (() => {

    // The two balance numbers come from CONFIG.RAIDERS when it is loaded; these fallbacks keep the file usable on its own.
    const DEFAULT_BREAK_IN_MS = 60 * 60 * 1000;
    const DEFAULT_WIN_BACK = 3;

    function breakInMs(cfg) {
        const v = cfg && cfg.BREAK_IN_MS;
        return (typeof v === 'number' && isFinite(v) && v > 0) ? v : DEFAULT_BREAK_IN_MS;
    }
    function winBackNeeded(cfg) {
        const v = cfg && cfg.WIN_BACK_COMPLETIONS;
        return (typeof v === 'number' && isFinite(v) && v >= 1) ? Math.floor(v) : DEFAULT_WIN_BACK;
    }

    // ---------------------------------------------------------------------------------------------------------------------
    // 1. Item earn log
    // ---------------------------------------------------------------------------------------------------------------------

    function heldOf(inventory, id) {
        const n = inventory ? inventory[id] : 0;
        return (typeof n === 'number' && isFinite(n) && n > 0) ? Math.floor(n) : 0;
    }

    /** A log read from a save: keep only { id: string, at: number|null } rows, oldest first. Junk is dropped. */
    function sanitizeLog(log) {
        if (!Array.isArray(log)) return [];
        const out = [];
        log.forEach(e => {
            if (!e || typeof e.id !== 'string' || !e.id) return;
            out.push({ id: e.id, at: (typeof e.at === 'number' && isFinite(e.at)) ? e.at : null });
        });
        return out;
    }

    /**
     * Brings the log in line with the held counts and returns a NEW log (oldest first, newest last).
     *   - more held than logged  -> the extras are appended as the newest, stamped `atMs` (null = unknown, e.g. an old save);
     *                               several ids added at once are appended in id order so the result is deterministic
     *   - fewer held than logged -> the NEWEST entries of that id are dropped (an item was used / sold / lost)
     *   - an id no longer held   -> all its entries are dropped
     * Idempotent: reconciling twice changes nothing.
     */
    function reconcileLog(log, inventory, atMs) {
        const stamp = (typeof atMs === 'number' && isFinite(atMs)) ? atMs : null;
        const clean = sanitizeLog(log);
        // Walk oldest -> newest keeping up to each id's held count: the surplus is the NEWEST entries of that id.
        const kept = [];
        const seen = {};
        for (let i = 0; i < clean.length; i++) {
            const e = clean[i];
            const have = seen[e.id] || 0;
            if (have < heldOf(inventory, e.id)) {
                seen[e.id] = have + 1;
                kept.push(e);
            }
        }
        // Anything held beyond what the log covers is new.
        const ids = Object.keys(inventory || {}).filter(id => heldOf(inventory, id) > 0).sort();
        ids.forEach(id => {
            const missing = heldOf(inventory, id) - (seen[id] || 0);
            for (let k = 0; k < missing; k++) kept.push({ id, at: stamp });
        });
        return kept;
    }

    // ---------------------------------------------------------------------------------------------------------------------
    // 2. Theft pick
    // ---------------------------------------------------------------------------------------------------------------------

    /**
     * Can a raider take this item? Only held consumables that are SOLD in the shop. A goal reward (Earned Sick Day,
     * `notForSale`) is something you earned across runs and is never stolen (Jeremy 2026-12-01).
     */
    function isStealable(row) {
        return !!row && row.consumable === true && row.notForSale !== true;
    }

    /**
     * The item a raider takes now: the MOST RECENTLY earned stealable held item. Until items carry category tags that is the whole
     * rule (RAIDER_PLAN rule 4). Returns { id, at } or null when there is nothing to steal.
     */
    function pickStolen(log, inventory, catalog) {
        const rows = Array.isArray(catalog) ? catalog : [];
        const working = reconcileLog(log, inventory, null);
        for (let i = working.length - 1; i >= 0; i--) {
            const e = working[i];
            if (isStealable(rows.find(r => r && r.id === e.id))) return { id: e.id, at: e.at };
        }
        return null;
    }

    /** True when a raider has something to take (drives "no church damage while she holds hostage"). */
    function hasStealable(log, inventory, catalog) {
        return pickStolen(log, inventory, catalog) !== null;
    }

    /**
     * Takes the item. Pure: returns { ok, itemId, newInventory, newLog }; with nothing to take, ok is false and both come back unchanged
     * (as copies). The caller applies the result (State.setPlayerInventory keeps its own log in step, so it only needs newInventory).
     */
    function steal(log, inventory, catalog) {
        const working = reconcileLog(log, inventory, null);
        const pick = pickStolen(working, inventory, catalog);
        if (!pick) return { ok: false, itemId: null, newInventory: Object.assign({}, inventory), newLog: working };
        // Remove the newest entry of that id from the working log.
        let idx = -1;
        for (let i = working.length - 1; i >= 0; i--) { if (working[i].id === pick.id) { idx = i; break; } }
        const newLog = working.slice(0, idx).concat(working.slice(idx + 1));
        const newInventory = Object.assign({}, inventory);
        const left = heldOf(inventory, pick.id) - 1;
        if (left > 0) newInventory[pick.id] = left; else delete newInventory[pick.id];
        return { ok: true, itemId: pick.id, newInventory, newLog };
    }

    // ---------------------------------------------------------------------------------------------------------------------
    // 3. Build Habit: the one-hour raid
    // ---------------------------------------------------------------------------------------------------------------------

    /**
     * Where one Build Habit raider is at `nowMs`. Inputs:
     *   dueMs         when she reaches the church (the habit's due time)
     *   nowMs         the moment asked about
     *   completedAtMs when the habit was completed, or null
     *   theftAtMs     when a theft was already RECORDED for today, or null
     *   stealable     whether the player holds something she could take right now
     *   cfg           CONFIG.RAIDERS (optional)
     * Returns { phase, theftAtMs, theftDue }:
     *   'approaching' -- before her time, sneaking along the lane
     *   'attacking'   -- at the church, habit open, hour not over (or nothing to steal: she keeps attacking as today)
     *   'steal_now'   -- the hour is over and there IS something to take: record the theft at `theftAtMs` (= due + one hour, never "now",
     *                    so an away catch-up stamps the moment it really happened), then she taunts and runs
     *   'driven_off'  -- completed before the theft: she runs, drops her sack
     *   'stole'       -- the theft is recorded (a late completion no longer drives her off; it counts as a win-back step instead)
     */
    function evaluateBuildHabit(args, cfg) {
        const a = args || {};
        const hourMs = breakInMs(cfg);
        const theftMoment = a.dueMs + hourMs;
        if (typeof a.theftAtMs === 'number' && a.theftAtMs <= a.nowMs) {
            return { phase: 'stole', theftAtMs: a.theftAtMs, theftDue: false };
        }
        if (typeof a.completedAtMs === 'number' && a.completedAtMs <= a.nowMs) {
            // Completed. Only before the hour mark does that drive her off; after it, and with something to steal, the theft had
            // already come due at the hour mark (an away catch-up resolves it now, stamped at that moment).
            const lateWithLoot = a.completedAtMs > theftMoment && a.stealable === true;
            if (!lateWithLoot) return { phase: 'driven_off', theftAtMs: null, theftDue: false };
            return { phase: 'steal_now', theftAtMs: theftMoment, theftDue: true };
        }
        if (a.nowMs < a.dueMs) return { phase: 'approaching', theftAtMs: null, theftDue: false };
        if (a.nowMs >= theftMoment && a.stealable === true) return { phase: 'steal_now', theftAtMs: theftMoment, theftDue: true };
        return { phase: 'attacking', theftAtMs: null, theftDue: false };
    }

    /**
     * How much of a stretch [fromMs, toMs] of an OPEN Build Habit counts as damage, in ms (the caller turns ms into hits at the
     * usual interval, so live ticks and away catch-up share one rule):
     *   routineMs -- hits that damage the owning routine: every moment she is attacking, item held or not
     *   churchMs  -- hits that damage the church: only when there is nothing for her to steal
     * `stealable` is what the player holds during the stretch. With something held she attacks until the hour mark and then steals
     * (so routine damage stops there); with nothing held she attacks until the habit is completed, as a habit does today.
     * A recorded theft (theftAtMs) or a completion ends the stretch.
     */
    function damageWindows(args, cfg) {
        const a = args || {};
        const hourMs = breakInMs(cfg);
        const start = Math.max(a.fromMs, a.dueMs);
        let end = a.toMs;
        if (typeof a.completedAtMs === 'number') end = Math.min(end, a.completedAtMs);
        if (typeof a.theftAtMs === 'number') end = Math.min(end, a.theftAtMs);
        else if (a.stealable === true) end = Math.min(end, a.dueMs + hourMs);
        const ms = Math.max(0, end - start);
        return { routineMs: ms, churchMs: a.stealable === true ? 0 : ms };
    }

    // ---------------------------------------------------------------------------------------------------------------------
    // 4. Break Habit outcomes
    // ---------------------------------------------------------------------------------------------------------------------

    /**
     * What a Break Habit answer does. outcome: 'indulged' | 'avoided'; stealable: does the player hold something to take.
     *   indulged + item   -> she steals it, crate by her bush; points loss as today
     *   indulged + nothing-> points loss only, NO church damage (rule 18), crate by the bush
     *   avoided           -> she slips away, sack by the bush, counts as a win-back completion
     * `church` is always false: a Break Habit never damages the church.
     */
    function breakHabitOutcome(outcome, stealable) {
        if (outcome === 'avoided') {
            return { steal: false, marker: 'sack', pointsLoss: false, winBackStep: true, church: false };
        }
        if (outcome === 'indulged') {
            return { steal: stealable === true, marker: 'crate', pointsLoss: true, winBackStep: false, church: false };
        }
        return { steal: false, marker: null, pointsLoss: false, winBackStep: false, church: false };
    }

    // ---------------------------------------------------------------------------------------------------------------------
    // 5. Win-back (per habit: `stolen: [{ itemId, at, progress }]`, oldest first)
    // ---------------------------------------------------------------------------------------------------------------------

    function cleanStolen(list) {
        if (!Array.isArray(list)) return [];
        return list
            .filter(e => e && typeof e.itemId === 'string' && e.itemId)
            .map(e => ({
                itemId: e.itemId,
                at: (typeof e.at === 'number' && isFinite(e.at)) ? e.at : 0,
                progress: (typeof e.progress === 'number' && isFinite(e.progress) && e.progress > 0) ? Math.floor(e.progress) : 0,
            }))
            .sort((x, y) => x.at - y.at);
    }

    /** Records a theft on the habit's list (oldest first). Returns a new list. */
    function addStolen(list, itemId, atMs) {
        const out = cleanStolen(list);
        out.push({ itemId, at: (typeof atMs === 'number' && isFinite(atMs)) ? atMs : 0, progress: 0 });
        return out.sort((x, y) => x.at - y.at);
    }

    /**
     * One completion (or one avoided day on a Break Habit) moves the OLDEST stolen item a step closer. Not required in a row:
     * nothing ever resets the count. At the needed number the item comes back.
     * Returns { list, step }; step is null when nothing is stolen, else { itemId, at, returned } -- store it with the day's
     * occurrence so an un-complete can take the step back.
     */
    function advanceWinBack(list, cfg) {
        const need = winBackNeeded(cfg);
        const out = cleanStolen(list);
        if (!out.length) return { list: out, step: null };
        const first = out[0];
        const progress = first.progress + 1;
        if (progress >= need) {
            return { list: out.slice(1), step: { itemId: first.itemId, at: first.at, returned: true } };
        }
        out[0] = { itemId: first.itemId, at: first.at, progress };
        return { list: out, step: { itemId: first.itemId, at: first.at, returned: false } };
    }

    /**
     * Un-completing takes that day's step back. If the step had returned the item, the item goes back to the raider and the caller must
     * take it out of the player's inventory (`takeBackItemId`). Returns { list, takeBackItemId } (null when none).
     */
    function undoWinBackStep(list, step, cfg) {
        const need = winBackNeeded(cfg);
        const out = cleanStolen(list);
        if (!step || typeof step.itemId !== 'string') return { list: out, takeBackItemId: null };
        if (step.returned === true) {
            out.push({ itemId: step.itemId, at: step.at, progress: Math.max(0, need - 1) });
            return { list: out.sort((x, y) => x.at - y.at), takeBackItemId: step.itemId };
        }
        const i = out.findIndex(e => e.itemId === step.itemId && e.at === step.at);
        if (i >= 0 && out[i].progress > 0) out[i] = { itemId: out[i].itemId, at: out[i].at, progress: out[i].progress - 1 };
        return { list: out, takeBackItemId: null };
    }

    /** Completions still needed for the OLDEST stolen item (the "tap her to see" line), or null when she holds nothing. */
    function completionsLeft(list, cfg) {
        const out = cleanStolen(list);
        if (!out.length) return null;
        return Math.max(0, winBackNeeded(cfg) - out[0].progress);
    }

    /**
     * A run ended: stolen items are lost with the run unless the item row is `keptAcrossRuns`, which goes back to the player.
     * Returns the list of item ids to hand back (one entry per item).
     */
    function returnedAtRunEnd(list, catalog) {
        const rows = Array.isArray(catalog) ? catalog : [];
        return cleanStolen(list)
            .filter(e => { const row = rows.find(r => r && r.id === e.itemId); return !!row && row.keptAcrossRuns === true; })
            .map(e => e.itemId);
    }

    // ---------------------------------------------------------------------------------------------------------------------
    // 6. Markers (one per habit per day)
    // ---------------------------------------------------------------------------------------------------------------------

    /**
     * The marker a Build Habit leaves for the day:
     *   'sack'   -- kept: completed (before or after a theft's date does not matter for a driven-off completion), or driven off
     *   'crate'  -- missed and an item was stolen (a late completion keeps the crate: the item WAS taken)
     *   'shield' -- missed, nothing to steal, the church took the damage
     *   null     -- nothing to show yet (still approaching / attacking with the hour running)
     * `excused` (Skip Day / Sick Day / Cheat Day) leaves no marker.
     */
    function buildHabitMarker(args) {
        const a = args || {};
        if (a.excused === true) return null;
        if (a.stolen === true) return 'crate';
        if (a.completed === true) return 'sack';
        if (a.churchHit === true) return 'shield';
        return null;
    }

    return {
        DEFAULT_BREAK_IN_MS,
        DEFAULT_WIN_BACK,
        breakInMs,
        winBackNeeded,
        sanitizeLog,
        reconcileLog,
        isStealable,
        pickStolen,
        hasStealable,
        steal,
        evaluateBuildHabit,
        damageWindows,
        breakHabitOutcome,
        addStolen,
        advanceWinBack,
        undoWinBackStep,
        completionsLeft,
        returnedAtRunEnd,
        buildHabitMarker,
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = Raiders;
}
