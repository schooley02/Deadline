/**
 * Completing a future-dated priority early (2026-12-17, Jeremy; docs/PRIORITY_SLOTS_PLAN.md "Completing a future-dated priority early").
 * Items.completeItem hands the question to deps.onEarlyPriority and finishes only after the answer ('today' | 'regular').
 * Harness for completeItem mirrors test/anytime-morning.test.js.
 * @jest-environment jsdom
 */
global.Schedule = require('../js/schedule.js');
global.Habits = require('../js/habits.js');
global.Economy = require('../js/economy.js');
global.FrozenSlots = require('../js/frozenSlots.js');
global.CONFIG = require('../js/config.js');
global.Heroes = require('../js/heroes.js');
global.RunStats = require('../js/runStats.js');
global.SpriteAnim = require('../js/spriteAnim.js');
global.Timer = require('../js/timer.js');
global.GoalCheck = require('../js/goalCheck.js');
global.Modal = require('../js/ui/modal.js');
global.PrioritySlots = require('../js/prioritySlots.js');
const DailyRecord = require('../js/dailyRecord.js');
const Items = require('../js/items.js');

const FUTURE = new Date(2099, 0, 2, 12, 0, 0, 0);
const FUTURE_KEY = '2099-01-02';
const TODAY_KEY = PrioritySlots.dayKey(new Date());

function fakeEl() {
    const classes = new Set();
    return {
        style: {}, dataset: {}, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: () => {} },
        addEventListener: () => {}, appendChild: () => {}, remove: () => {},
        querySelector: () => null, querySelectorAll: () => [], setAttribute: () => {}, removeAttribute: () => {},
        insertBefore: () => {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    };
}
let savedDocument;
beforeAll(() => { savedDocument = global.document; global.document = { createElement: () => fakeEl(), body: { classList: { contains: () => false } } }; });
afterAll(() => { global.document = savedDocument; });
beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.runOnlyPendingTimers(); jest.useRealTimers(); });

function task(o) {
    return Object.assign({
        id: 1, type: 'task', name: 'T', category: 'other', isHighPriority: true, dueDateTime: FUTURE, isOverdue: false,
        parentId: null, subTasks: [], completedSubTasks: 0, totalSubTasks: 0, lastDamageTickTime: null,
        element: fakeEl(), listItemElement: null,
    }, o);
}
function makeDeps(active, marks, planned, onEarly) {
    let xp = 0, points = 100, m = marks, p = planned;
    const rec = DailyRecord.fresh({ date: TODAY_KEY, run: 1 });
    const completed = [];
    const deps = {
        isGameOver: () => false, activeItems: active, definedHabits: () => [], definedRoutines: () => [],
        completedItems: () => completed, getCurrentRunStats: () => RunStats.freshRunStats(), recordLifetime: () => {},
        recordDaily: (event, payload) => DailyRecord.bump(rec, event, payload),
        xpPerTaskDefeat: CONFIG.XP_PER_TASK_DEFEAT, xpPerHabitComplete: CONFIG.XP_PER_HABIT_COMPLETE,
        pointsPerTask: CONFIG.POINTS_PER_TASK, pointsPerHabit: CONFIG.POINTS_PER_HABIT,
        habitStreakBonusThreshold: CONFIG.HABIT_STREAK_BONUS_THRESHOLD,
        getPlayerXP: () => xp, setPlayerXP: (n) => { xp = n; }, getPlayerPoints: () => points, setPlayerPoints: (n) => { points = n; },
        updatePlayerDisplays: () => {}, checkPlayerLevelUp: () => {}, createListItem: () => {}, sortAndRenderActiveList: () => {},
        renderCompletedItems: () => {}, updateTaskCountDisplay: () => {}, resetAllSubTaskCheckboxes: () => {}, saveGame: () => {},
        baseWidth: 120, enemyWidth: CONFIG.ENEMY_WIDTH, habitEnemyWidth: CONFIG.HABIT_ENEMY_WIDTH, gameCanvas: fakeEl(),
        calculateTimelineXWithClustering: () => 0, getSubTaskClusterOffset: () => 0, getItemTopPosition: () => 0, handleEnemyClick: () => {},
        getPriorityMarks: () => m, setPriorityMarks: (n) => { m = n; },
        getPriorityPlanned: () => p, setPriorityPlanned: (n) => { p = n; },
        onEarlyPriority: onEarly,
    };
    deps.marks = () => m; deps.planned = () => p; deps.rec = rec;
    return deps;
}
const open = (t) => [t];

describe('early completion of a future-dated priority', () => {
    test('asks first: nothing changes until the answer, and the task stays open', () => {
        const t = task();
        let asked = null;
        const deps = makeDeps(open(t), { [FUTURE_KEY]: 1 }, { [FUTURE_KEY]: 1 }, (item, info) => { asked = info; });
        const res = Items.completeItem(1, deps);
        expect(res).toMatchObject({ ok: false, reason: 'early_priority_pending' });
        expect(asked).toMatchObject({ dueKey: FUTURE_KEY, todayKey: TODAY_KEY, canOffer: true, left: 3 });
        expect(deps.activeItems).toContain(t);
        expect(deps.marks()).toEqual({ [FUTURE_KEY]: 1 });
    });

    test("'today': releases the planned slot, spends one of today's, records the finish as a priority", () => {
        const t = task();
        let resolve;
        const deps = makeDeps(open(t), { [FUTURE_KEY]: 1 }, { [FUTURE_KEY]: 1 }, (i, info, r) => { resolve = r; });
        Items.completeItem(1, deps);
        resolve('today');
        expect(deps.marks()).toEqual({ [TODAY_KEY]: 1 });
        expect(deps.planned()).toEqual({});
        expect(t.completedAt).toBeDefined(); // removal from the list is a timed fade-out
        expect(deps.rec.pri.d).toBe(1);
        expect(deps.rec.pri.m).toBe(1);
        expect(t.priorityPulledForward).toBe(true);
    });

    test('a pulled-forward finish does not count as done on the planned day', () => {
        const t = task({ priorityPulledForward: true });
        expect(PrioritySlots.countDone([t], [], FUTURE_KEY)).toBe(0);
    });

    test("'regular': releases the planned slot, spends nothing today, counts as a regular task", () => {
        const t = task();
        let resolve;
        const deps = makeDeps(open(t), { [FUTURE_KEY]: 1 }, { [FUTURE_KEY]: 1 }, (i, info, r) => { resolve = r; });
        Items.completeItem(1, deps);
        resolve('regular');
        expect(deps.marks()).toEqual({});
        expect(deps.planned()).toEqual({});
        expect(t.isHighPriority).toBe(false);
        expect(deps.rec.pri.d).toBe(0);
        expect(deps.rec.done.task).toBe(1);
    });

    test('no free slot today: canOffer is false and a today answer still finishes it as regular', () => {
        const t = task();
        let info, resolve;
        const deps = makeDeps(open(t), { [FUTURE_KEY]: 1, [TODAY_KEY]: 3 }, { [FUTURE_KEY]: 1 }, (i, inf, r) => { info = inf; resolve = r; });
        Items.completeItem(1, deps);
        expect(info.canOffer).toBe(false);
        resolve('today');
        expect(deps.marks()).toEqual({ [TODAY_KEY]: 3 });
        expect(t.isHighPriority).toBe(false);
    });

    test('cancelled (no answer): nothing changes', () => {
        const t = task();
        let resolve;
        const deps = makeDeps(open(t), { [FUTURE_KEY]: 1 }, { [FUTURE_KEY]: 1 }, (i, info, r) => { resolve = r; });
        Items.completeItem(1, deps);
        resolve(null);
        expect(deps.activeItems).toContain(t);
        expect(deps.marks()).toEqual({ [FUTURE_KEY]: 1 });
        expect(t.isHighPriority).toBe(true);
    });

    test('skipEarlyNotice (evening check / morning card) completes without asking', () => {
        const t = task();
        const onEarly = jest.fn();
        const deps = makeDeps(open(t), { [FUTURE_KEY]: 1 }, { [FUTURE_KEY]: 1 }, onEarly);
        Items.completeItem(1, deps, { skipEarlyNotice: true });
        expect(onEarly).not.toHaveBeenCalled();
        expect(t.completedAt).toBeDefined();
    });

    test('not asked: a priority due today, a normal task, and a sub-task covered by a priority parent', () => {
        const onEarly = jest.fn();
        const todays = task({ id: 1, dueDateTime: new Date() });
        const normal = task({ id: 2, isHighPriority: false });
        const parent = task({ id: 3, subTasks: [4], totalSubTasks: 1 });
        const sub = task({ id: 4, parentId: 3, priorityInherited: true });
        const deps = makeDeps([todays, normal, parent, sub], {}, {}, onEarly);
        Items.completeItem(1, deps); Items.completeItem(2, deps); Items.completeItem(4, deps);
        expect(onEarly).not.toHaveBeenCalled();
    });

    test('a sub-task that owns its own slot is asked', () => {
        const parent = task({ id: 3, isHighPriority: false, subTasks: [4], totalSubTasks: 1 });
        const sub = task({ id: 4, parentId: 3 });
        const onEarly = jest.fn();
        Items.completeItem(4, makeDeps([parent, sub], { [FUTURE_KEY]: 1 }, {}, onEarly));
        expect(onEarly).toHaveBeenCalledTimes(1);
    });

    test('undoing a pulled-forward finish drops the flag (no slot stands on its due day)', () => {
        const t = task();
        let resolve;
        const deps = makeDeps(open(t), { [FUTURE_KEY]: 1 }, { [FUTURE_KEY]: 1 }, (i, info, r) => { resolve = r; });
        Items.completeItem(1, deps);
        resolve('today');
        const completed = [t];
        deps.completedItems = () => completed;
        deps.activeItems.length = 0;
        Items.uncompleteItem(1, Object.assign(deps, {
            getCompletedItems: () => completed, removeCompleted: () => {},
        }));
        expect(t.priorityPulledForward).toBeUndefined();
    });
});

describe('early completion wiring (source text, script.js is never loaded by Jest)', () => {
    const fs = require('fs');
    const script = fs.readFileSync(require('path').join(__dirname, '..', 'script.js'), 'utf8');
    test('itemsDeps hands Items the dialog; evening check and morning card opt out', () => {
        expect(script).toContain('onEarlyPriority: (item, info, resolve)');
        expect(script).toContain('Dialog.choose(');
        expect((script.match(/skipEarlyNotice: true/g) || []).length).toBeGreaterThanOrEqual(3);
    });
});
