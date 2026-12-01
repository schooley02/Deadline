/**
 * Raiders rules core (Build A, 2026-12-01; docs/RAIDER_PLAN.md). js/raiders.js is pure; State's inventory setter keeps the earn log.
 */
const fs = require('fs');
const path = require('path');
const Raiders = require('../js/raiders.js');
const CONFIG = require('../js/config.js');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const CAT = CONFIG.SHOP_ITEMS;
const CFG = CONFIG.RAIDERS;

describe('config', () => {
    test('the two starting numbers are the plan values', () => {
        expect(CFG.BREAK_IN_MS).toBe(HOUR);
        expect(CFG.WIN_BACK_COMPLETIONS).toBe(3);
    });
    test('a missing / junk config falls back to the plan values', () => {
        expect(Raiders.breakInMs(undefined)).toBe(HOUR);
        expect(Raiders.breakInMs({ BREAK_IN_MS: -5 })).toBe(HOUR);
        expect(Raiders.winBackNeeded({ WIN_BACK_COMPLETIONS: 0 })).toBe(3);
        expect(Raiders.winBackNeeded({ WIN_BACK_COMPLETIONS: 4.9 })).toBe(4);
    });
});

describe('earn log: reconcileLog', () => {
    test('new units are appended as the newest, stamped', () => {
        const log = Raiders.reconcileLog([], { repair_small: 2 }, 1000);
        expect(log).toEqual([{ id: 'repair_small', at: 1000 }, { id: 'repair_small', at: 1000 }]);
    });
    test('a later purchase lands after the earlier ones', () => {
        let log = Raiders.reconcileLog([], { repair_small: 1 }, 1000);
        log = Raiders.reconcileLog(log, { repair_small: 1, skip_day: 1 }, 2000);
        expect(log.map(e => e.id)).toEqual(['repair_small', 'skip_day']);
        expect(log[1].at).toBe(2000);
    });
    test('using one drops the NEWEST entry of that id; an id no longer held disappears', () => {
        let log = [{ id: 'a', at: 1 }, { id: 'b', at: 2 }, { id: 'a', at: 3 }];
        log = Raiders.reconcileLog(log, { a: 1, b: 1 }, 9);
        expect(log).toEqual([{ id: 'a', at: 1 }, { id: 'b', at: 2 }]);
        log = Raiders.reconcileLog(log, { b: 1 }, 9);
        expect(log).toEqual([{ id: 'b', at: 2 }]);
        expect(Raiders.reconcileLog(log, {}, 9)).toEqual([]);
    });
    test('an old save (no log): items are ordered by id with an unknown time', () => {
        const log = Raiders.reconcileLog(undefined, { skip_day: 1, cheat_day: 2 }, null);
        expect(log).toEqual([{ id: 'cheat_day', at: null }, { id: 'cheat_day', at: null }, { id: 'skip_day', at: null }]);
    });
    test('idempotent, never mutates its input, tolerates junk', () => {
        const input = [{ id: 'a', at: 1 }, null, { id: 5 }, { at: 2 }];
        const inv = { a: 1, junk: 'x', neg: -2, frac: 1.9 };
        const once = Raiders.reconcileLog(input, inv, 7);
        expect(Raiders.reconcileLog(once, inv, 8)).toEqual(once);
        expect(input.length).toBe(4);
        expect(once.filter(e => e.id === 'frac').length).toBe(1);
        expect(once.some(e => e.id === 'junk' || e.id === 'neg')).toBe(false);
    });
});

describe('theft pick', () => {
    const inv = { repair_small: 1, skip_day: 1 };
    test('the most recently earned stealable item goes first', () => {
        const log = [{ id: 'repair_small', at: 1 }, { id: 'skip_day', at: 2 }];
        expect(Raiders.pickStolen(log, inv, CAT)).toEqual({ id: 'skip_day', at: 2 });
    });
    test('an Earned Sick Day (goal reward, not sold) is never stolen; she takes the newest shop item instead', () => {
        const held = { repair_small: 1, earned_sick_day: 1 };
        const log = [{ id: 'repair_small', at: 1 }, { id: 'earned_sick_day', at: 5 }];
        expect(Raiders.pickStolen(log, held, CAT).id).toBe('repair_small');
        expect(Raiders.hasStealable(log, { earned_sick_day: 1 }, CAT)).toBe(false);
    });
    test('nothing held = nothing to steal', () => {
        expect(Raiders.pickStolen([], {}, CAT)).toBeNull();
        expect(Raiders.hasStealable([], {}, CAT)).toBe(false);
        expect(Raiders.steal([], {}, CAT).ok).toBe(false);
    });
    test('an unknown item id (not in the catalog) is not stealable', () => {
        expect(Raiders.pickStolen([{ id: 'mystery', at: 1 }], { mystery: 1 }, CAT)).toBeNull();
    });
    test('a log that lags the counts still works (items missing from it count as the oldest-known)', () => {
        expect(Raiders.pickStolen([], { repair_small: 1 }, CAT).id).toBe('repair_small');
    });
    test('steal() returns new inventory + log, one unit gone, input untouched', () => {
        const log = [{ id: 'repair_small', at: 1 }, { id: 'repair_small', at: 2 }, { id: 'skip_day', at: 3 }];
        const held = { repair_small: 2, skip_day: 1 };
        const r1 = Raiders.steal(log, held, CAT);
        expect(r1.ok).toBe(true);
        expect(r1.itemId).toBe('skip_day');
        expect(r1.newInventory).toEqual({ repair_small: 2 });
        expect(r1.newLog.map(e => e.at)).toEqual([1, 2]);
        expect(held).toEqual({ repair_small: 2, skip_day: 1 });
        const r2 = Raiders.steal(r1.newLog, r1.newInventory, CAT);
        expect(r2.itemId).toBe('repair_small');
        expect(r2.newInventory).toEqual({ repair_small: 1 });
        expect(r2.newLog.map(e => e.at)).toEqual([1]);
    });
});

describe('Build Habit: one-hour raid', () => {
    const due = 10 * HOUR;
    const base = { dueMs: due, completedAtMs: null, theftAtMs: null, stealable: true };

    test('before her time she is approaching', () => {
        expect(Raiders.evaluateBuildHabit({ ...base, nowMs: due - 1 }, CFG).phase).toBe('approaching');
    });
    test('at the church, inside the hour, she attacks', () => {
        expect(Raiders.evaluateBuildHabit({ ...base, nowMs: due }, CFG).phase).toBe('attacking');
        expect(Raiders.evaluateBuildHabit({ ...base, nowMs: due + HOUR - 1 }, CFG).phase).toBe('attacking');
    });
    test('at the hour mark with something to steal the theft is due, stamped at the hour mark (not "now")', () => {
        const r = Raiders.evaluateBuildHabit({ ...base, nowMs: due + 5 * HOUR }, CFG);
        expect(r.phase).toBe('steal_now');
        expect(r.theftDue).toBe(true);
        expect(r.theftAtMs).toBe(due + HOUR);
    });
    test('at the hour mark with NOTHING to steal she keeps attacking (church damage as today)', () => {
        const r = Raiders.evaluateBuildHabit({ ...base, stealable: false, nowMs: due + 3 * HOUR }, CFG);
        expect(r.phase).toBe('attacking');
        expect(r.theftDue).toBe(false);
    });
    test('completing inside the hour drives her off, nothing lost', () => {
        const r = Raiders.evaluateBuildHabit({ ...base, completedAtMs: due + 30 * MIN, nowMs: due + 40 * MIN }, CFG);
        expect(r.phase).toBe('driven_off');
        // and it stays driven off after the hour has passed
        expect(Raiders.evaluateBuildHabit({ ...base, completedAtMs: due + 30 * MIN, nowMs: due + 3 * HOUR }, CFG).phase).toBe('driven_off');
    });
    test('completing early (before she arrives) also sends her off', () => {
        expect(Raiders.evaluateBuildHabit({ ...base, completedAtMs: due - HOUR, nowMs: due - 30 * MIN }, CFG).phase).toBe('driven_off');
    });
    test('a recorded theft wins: a later completion does not undo it', () => {
        const r = Raiders.evaluateBuildHabit({ ...base, theftAtMs: due + HOUR, completedAtMs: due + 2 * HOUR, nowMs: due + 3 * HOUR }, CFG);
        expect(r.phase).toBe('stole');
        expect(r.theftAtMs).toBe(due + HOUR);
    });
    test('completed only after the hour (nothing recorded yet, loot held): the theft had already come due', () => {
        const r = Raiders.evaluateBuildHabit({ ...base, completedAtMs: due + 2 * HOUR, nowMs: due + 2 * HOUR + MIN }, CFG);
        expect(r.phase).toBe('steal_now');
        expect(r.theftAtMs).toBe(due + HOUR);
    });
    test('completed after the hour with nothing to steal: just driven off', () => {
        const r = Raiders.evaluateBuildHabit({ ...base, stealable: false, completedAtMs: due + 2 * HOUR, nowMs: due + 3 * HOUR }, CFG);
        expect(r.phase).toBe('driven_off');
    });
    test('no randomness: the same input always gives the same answer', () => {
        const a = Raiders.evaluateBuildHabit({ ...base, nowMs: due + 2 * HOUR }, CFG);
        for (let i = 0; i < 20; i++) expect(Raiders.evaluateBuildHabit({ ...base, nowMs: due + 2 * HOUR }, CFG)).toEqual(a);
    });
});

describe('Build Habit: damage windows (live tick and away catch-up share this)', () => {
    const due = 10 * HOUR;
    const base = { dueMs: due, completedAtMs: null, theftAtMs: null };

    test('holding an item: routine damage for the hour, the church none (Jeremy 2026-12-01)', () => {
        const w = Raiders.damageWindows({ ...base, stealable: true, fromMs: due, toMs: due + 30 * MIN }, CFG);
        expect(w.routineMs).toBe(30 * MIN);
        expect(w.churchMs).toBe(0);
    });
    test('holding an item: routine damage stops at the hour mark (she has stolen and run)', () => {
        const w = Raiders.damageWindows({ ...base, stealable: true, fromMs: due, toMs: due + 5 * HOUR }, CFG);
        expect(w.routineMs).toBe(HOUR);
        expect(w.churchMs).toBe(0);
    });
    test('nothing to steal: church and routine both, as today, with no hour limit', () => {
        const w = Raiders.damageWindows({ ...base, stealable: false, fromMs: due, toMs: due + 5 * HOUR }, CFG);
        expect(w.routineMs).toBe(5 * HOUR);
        expect(w.churchMs).toBe(5 * HOUR);
    });
    test('time before she arrives never counts, and the window clips to what was asked', () => {
        const w = Raiders.damageWindows({ ...base, stealable: false, fromMs: due - 2 * HOUR, toMs: due + 10 * MIN }, CFG);
        expect(w.routineMs).toBe(10 * MIN);
        const w2 = Raiders.damageWindows({ ...base, stealable: false, fromMs: due + 20 * MIN, toMs: due + 50 * MIN }, CFG);
        expect(w2.churchMs).toBe(30 * MIN);
    });
    test('a completion ends the stretch; so does a recorded theft', () => {
        const done = Raiders.damageWindows({ ...base, stealable: false, completedAtMs: due + 15 * MIN, fromMs: due, toMs: due + HOUR }, CFG);
        expect(done.routineMs).toBe(15 * MIN);
        const stole = Raiders.damageWindows({ ...base, stealable: false, theftAtMs: due + 20 * MIN, fromMs: due, toMs: due + HOUR }, CFG);
        expect(stole.routineMs).toBe(20 * MIN);
    });
    test('using your last item mid-hour: the church is hit from then on; the same math over two stretches', () => {
        const held = Raiders.damageWindows({ ...base, stealable: true, fromMs: due, toMs: due + 30 * MIN }, CFG);
        const empty = Raiders.damageWindows({ ...base, stealable: false, fromMs: due + 30 * MIN, toMs: due + 2 * HOUR }, CFG);
        expect(held.churchMs).toBe(0);
        expect(empty.churchMs).toBe(90 * MIN);
        expect(held.routineMs + empty.routineMs).toBe(2 * HOUR);
    });
    test('away: the clock alone decides, so one long stretch equals the sum of short ones', () => {
        const long = Raiders.damageWindows({ ...base, stealable: true, fromMs: due, toMs: due + 4 * HOUR }, CFG);
        let sum = 0;
        for (let t = due; t < due + 4 * HOUR; t += 10 * MIN) {
            sum += Raiders.damageWindows({ ...base, stealable: true, fromMs: t, toMs: t + 10 * MIN }, CFG).routineMs;
        }
        expect(sum).toBe(long.routineMs);
    });
});

describe('Break Habit outcomes', () => {
    test('indulged with an item: she steals, crate, points loss, never church damage', () => {
        expect(Raiders.breakHabitOutcome('indulged', true)).toEqual({ steal: true, marker: 'crate', pointsLoss: true, winBackStep: false, church: false });
    });
    test('indulged with nothing to steal: points loss only, no church damage (rule 18), crate by the bush', () => {
        const r = Raiders.breakHabitOutcome('indulged', false);
        expect(r.steal).toBe(false);
        expect(r.church).toBe(false);
        expect(r.pointsLoss).toBe(true);
        expect(r.marker).toBe('crate');
    });
    test('avoided: sack, counts as a win-back completion, no loss', () => {
        expect(Raiders.breakHabitOutcome('avoided', true)).toEqual({ steal: false, marker: 'sack', pointsLoss: false, winBackStep: true, church: false });
    });
    test('an unknown answer does nothing', () => {
        expect(Raiders.breakHabitOutcome('later', true).steal).toBe(false);
        expect(Raiders.breakHabitOutcome('later', true).marker).toBeNull();
    });
});

describe('win-back', () => {
    test('three completions return the item; not required in a row', () => {
        let list = Raiders.addStolen([], 'repair_small', 100);
        let r = Raiders.advanceWinBack(list, CFG);
        expect(r.step).toEqual({ itemId: 'repair_small', at: 100, returned: false });
        expect(Raiders.completionsLeft(r.list, CFG)).toBe(2);
        // a miss in between changes nothing about the count (nothing here resets it)
        r = Raiders.advanceWinBack(r.list, CFG);
        expect(Raiders.completionsLeft(r.list, CFG)).toBe(1);
        r = Raiders.advanceWinBack(r.list, CFG);
        expect(r.step.returned).toBe(true);
        expect(r.list).toEqual([]);
        expect(Raiders.completionsLeft(r.list, CFG)).toBeNull();
    });
    test('a miss in between steals the next item too; completions advance the OLDEST first', () => {
        let list = Raiders.addStolen([], 'repair_small', 100);
        list = Raiders.advanceWinBack(list, CFG).list;                 // 1 of 3
        list = Raiders.addStolen(list, 'skip_day', 200);               // missed again
        expect(list.map(e => e.itemId)).toEqual(['repair_small', 'skip_day']);
        let r = Raiders.advanceWinBack(list, CFG);                      // repair_small 2 of 3
        expect(r.step.itemId).toBe('repair_small');
        r = Raiders.advanceWinBack(r.list, CFG);                        // repair_small returns
        expect(r.step.returned).toBe(true);
        expect(r.step.itemId).toBe('repair_small');
        expect(r.list.map(e => e.itemId)).toEqual(['skip_day']);
        expect(r.list[0].progress).toBe(0);
    });
    test('a completion with nothing stolen is a no-op', () => {
        expect(Raiders.advanceWinBack([], CFG)).toEqual({ list: [], step: null });
    });
    test('un-complete takes a plain step back', () => {
        let list = Raiders.addStolen([], 'repair_small', 100);
        const r = Raiders.advanceWinBack(list, CFG);
        const u = Raiders.undoWinBackStep(r.list, r.step, CFG);
        expect(u.takeBackItemId).toBeNull();
        expect(u.list[0].progress).toBe(0);
        // never below zero
        expect(Raiders.undoWinBackStep(u.list, r.step, CFG).list[0].progress).toBe(0);
    });
    test('un-complete of the step that returned the item gives the item back to the raider', () => {
        let list = Raiders.addStolen([], 'repair_small', 100);
        list = Raiders.advanceWinBack(list, CFG).list;
        list = Raiders.advanceWinBack(list, CFG).list;
        const r = Raiders.advanceWinBack(list, CFG);
        expect(r.step.returned).toBe(true);
        const u = Raiders.undoWinBackStep(r.list, r.step, CFG);
        expect(u.takeBackItemId).toBe('repair_small');
        expect(u.list).toEqual([{ itemId: 'repair_small', at: 100, progress: 2 }]);
        // completing again returns it again
        expect(Raiders.advanceWinBack(u.list, CFG).step.returned).toBe(true);
    });
    test('the needed number comes from config', () => {
        let list = Raiders.addStolen([], 'repair_small', 1);
        const two = { WIN_BACK_COMPLETIONS: 2 };
        list = Raiders.advanceWinBack(list, two).list;
        expect(Raiders.advanceWinBack(list, two).step.returned).toBe(true);
    });
    test('input lists are never mutated', () => {
        const list = [{ itemId: 'a', at: 1, progress: 0 }];
        Raiders.advanceWinBack(list, CFG);
        Raiders.addStolen(list, 'b', 2);
        expect(list).toEqual([{ itemId: 'a', at: 1, progress: 0 }]);
    });
    test('run end: only keptAcrossRuns items go back to the player', () => {
        const list = [{ itemId: 'earned_sick_day', at: 1, progress: 1 }, { itemId: 'repair_small', at: 2, progress: 0 }];
        expect(Raiders.returnedAtRunEnd(list, CAT)).toEqual(['earned_sick_day']);
        expect(Raiders.returnedAtRunEnd(undefined, CAT)).toEqual([]);
    });
});

describe('markers', () => {
    test('completed = sack; stolen = crate (also after a late completion); church hit with nothing to steal = shield', () => {
        expect(Raiders.buildHabitMarker({ completed: true })).toBe('sack');
        expect(Raiders.buildHabitMarker({ stolen: true })).toBe('crate');
        expect(Raiders.buildHabitMarker({ stolen: true, completed: true })).toBe('crate');
        expect(Raiders.buildHabitMarker({ churchHit: true })).toBe('shield');
        expect(Raiders.buildHabitMarker({ churchHit: true, completed: true })).toBe('sack');
        expect(Raiders.buildHabitMarker({})).toBeNull();
    });
    test('an excused day leaves no marker', () => {
        expect(Raiders.buildHabitMarker({ completed: true, excused: true })).toBeNull();
    });
});

describe('State keeps the earn log inside the inventory setter', () => {
    let State;
    beforeAll(() => {
        global.CONFIG = CONFIG;
        global.Raiders = Raiders;
        global.RunCarryover = require('../js/runCarryover.js');
        global.DailyRecord = require('../js/dailyRecord.js');
        global.DayRollover = require('../js/dayRollover.js');
        global.Persistence = require('../js/persistence.js');
        global.RunStats = require('../js/runStats.js');
        State = require('../js/state.js');
        global.window = { definedTasks: [] };   // getPersistableState reads window.definedTasks
    });
    afterAll(() => { delete global.window; delete global.CONFIG; delete global.Raiders; delete global.RunCarryover; });
    beforeEach(() => { State.setInventoryLog([]); State.setPlayerInventory({}); });

    test('every way the inventory changes keeps the log in order', () => {
        State.setPlayerInventory({ repair_small: 1 }, 100);
        State.setPlayerInventory({ repair_small: 1, skip_day: 1 }, 200);
        State.setPlayerInventory({ repair_small: 2, skip_day: 1 }, 300);
        expect(State.getInventoryLog().map(e => e.id + '@' + e.at)).toEqual(['repair_small@100', 'skip_day@200', 'repair_small@300']);
        State.setPlayerInventory({ repair_small: 1, skip_day: 1 }, 400);   // one repair kit used
        expect(State.getInventoryLog().map(e => e.id + '@' + e.at)).toEqual(['repair_small@100', 'skip_day@200']);
        State.setPlayerInventory({});
        expect(State.getInventoryLog()).toEqual([]);
    });
    test('it rides in the save (additive field) and agrees with the counts', () => {
        State.setPlayerInventory({ repair_small: 1, skip_day: 1 }, 5);
        const saved = State.getPersistableState({});
        expect(saved.inventoryLog.map(e => e.id)).toEqual(['repair_small', 'skip_day']);
        expect(saved.inventory).toEqual({ repair_small: 1, skip_day: 1 });
    });
    test('restoring an old save without a log fills it with unknown times, in id order', () => {
        State.setInventoryLog(undefined);
        State.setPlayerInventory({ skip_day: 1, cheat_day: 1 }, null);
        expect(State.getInventoryLog()).toEqual([{ id: 'cheat_day', at: null }, { id: 'skip_day', at: null }]);
    });
    test('a restored log wins over the fallback order', () => {
        State.setInventoryLog([{ id: 'skip_day', at: 1 }, { id: 'cheat_day', at: 2 }]);
        State.setPlayerInventory({ skip_day: 1, cheat_day: 1 }, null);
        expect(State.getInventoryLog().map(e => e.id)).toEqual(['skip_day', 'cheat_day']);
    });
    test('Raiders.steal on State\'s own log + inventory takes the newest item', () => {
        State.setPlayerInventory({ repair_small: 1 }, 1);
        State.setPlayerInventory({ repair_small: 1, skip_day: 1 }, 2);
        const r = Raiders.steal(State.getInventoryLog(), State.getPlayerInventory(), CONFIG.SHOP_ITEMS);
        expect(r.itemId).toBe('skip_day');
        State.setPlayerInventory(r.newInventory, 3);
        expect(State.getInventoryLog().map(e => e.id)).toEqual(['repair_small']);
    });
});

describe('wiring', () => {
    test('raiders.js is pure: no State / CONFIG / DOM / clock / random reads', () => {
        const src = read('js/raiders.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        expect(src).not.toMatch(/\bState\./);
        expect(src).not.toMatch(/\bCONFIG\./);
        expect(src).not.toMatch(/\bdocument\./);
        expect(src).not.toMatch(/Date\.now|new Date|Math\.random/);
    });
    test('it ships: script tag before state.js, in the precache list, cache bumped', () => {
        const html = read('index.html');
        const sw = read('sw.js');
        const tag = (f) => html.indexOf('<script src="' + f + '"></script>');
        expect(tag('js/raiders.js')).toBeGreaterThan(tag('js/config.js'));
        expect(tag('js/raiders.js')).toBeGreaterThan(-1);
        // State reaches Raiders only at call time, so the tag just has to load before the game boots (script.js)
        expect(tag('js/raiders.js')).toBeLessThan(html.indexOf('<script src="script.js"></script>'));
        expect(sw).toContain("'js/raiders.js'");
        expect(parseInt((sw.match(/deadline-shell-v(\d+)/) || [])[1], 10)).toBeGreaterThanOrEqual(457);
    });
    test('a new run keeps the earn order of kept items', () => {
        const script = read('script.js');
        expect(script).toContain('State.getInventoryLog().filter(e => keptInventory[e.id])');
        expect(script).toContain('State.setInventoryLog(keptLog);');
    });
});
