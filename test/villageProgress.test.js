/**
 * VillageProgress pure-core tests (Build 1, 2026-10-30; docs/WORLD_FEEDBACK_PLAN.md
 * "Village tiers + building cards", DECISIONS 2026-10-30 night).
 *
 * Covers: threshold parity with CONFIG, tierFor edges, each of the nine per-run counters
 * (including the run filter, the open day, and the "no history" edges), the flavour extras,
 * and the DailyRecord routine-attendance tally that feeds the High school.
 */
const VillageProgress = require('../js/villageProgress.js');
const DailyRecord = require('../js/dailyRecord.js');
const CONFIG = require('../js/config.js');

const RUN = 3;
const MAX_HP = CONFIG.MAX_BASE_HEALTH;

function day(date, over) {
    const r = DailyRecord.fresh({ date, run: RUN, tz: -300 });
    return Object.assign(r, over || {});
}
function dated(n) { // n-th day of a run starting 2026-11-01 (1-based)
    return '2026-11-' + String(n).padStart(2, '0');
}

describe('shell wiring', () => {
    const fs = require('fs');
    const path = require('path');
    const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    test('js/villageProgress.js is in the service worker APP_SHELL and loads after dailyRecord.js', () => {
        expect(read('sw.js')).toContain("'js/villageProgress.js'");
        const html = read('index.html');
        expect(html.indexOf('js/villageProgress.js')).toBeGreaterThan(html.indexOf('js/dailyRecord.js'));
    });
    test('CACHE_NAME was bumped for the new shell file (v144 or later)', () => {
        const m = /CACHE_NAME = 'deadline-shell-v(\d+)'/.exec(read('sw.js'));
        expect(Number(m[1])).toBeGreaterThanOrEqual(144);
    });
});

describe('thresholds', () => {
    test('DEFAULT_THRESHOLDS mirrors CONFIG.VILLAGE_TIER_THRESHOLDS', () => {
        expect(VillageProgress.DEFAULT_THRESHOLDS).toEqual(CONFIG.VILLAGE_TIER_THRESHOLDS);
    });
    test('every building has four strictly ascending thresholds', () => {
        VillageProgress.KINDS.forEach((k) => {
            const t = CONFIG.VILLAGE_TIER_THRESHOLDS[k];
            expect(t).toHaveLength(4);
            for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1]);
            expect(t[0]).toBeGreaterThan(0);
        });
    });
    test('the nine kinds match the village kinds', () => {
        expect(VillageProgress.KINDS.slice().sort()).toEqual(
            ['bestdays', 'defense', 'goals', 'habits', 'heroes', 'lurkers', 'nights', 'punctuality', 'slain']);
    });
    test('config defaults the module mirrors', () => {
        expect(CONFIG.VILLAGE_DEFENSE_HELD_FRAC).toBe(0.5);
        expect(CONFIG.PRIORITY_SLOTS_PER_DAY).toBe(3); // the planned-day rule (Water tower) needs every one of these set ahead
    });
});

describe('tierFor', () => {
    const L = [4, 18, 50, 100];
    test('starts at T1 with the whole first rung ahead', () => {
        expect(VillageProgress.tierFor(0, L)).toEqual({ tier: 1, value: 0, prevAt: 0, nextAt: 4, toNext: 4, maxed: false, fraction: 0 });
    });
    test('one short of a threshold stays on the lower tier', () => {
        const p = VillageProgress.tierFor(3, L);
        expect(p.tier).toBe(1);
        expect(p.toNext).toBe(1);
    });
    test('exactly on a threshold reaches that tier', () => {
        const p = VillageProgress.tierFor(4, L);
        expect(p.tier).toBe(2);
        expect(p.prevAt).toBe(4);
        expect(p.nextAt).toBe(18);
        expect(p.toNext).toBe(14);
        expect(p.fraction).toBe(0);
    });
    test('fraction is progress within the current tier', () => {
        expect(VillageProgress.tierFor(11, L).fraction).toBeCloseTo(0.5, 5);
    });
    test('T5 is maxed: no next goal, full bar', () => {
        const p = VillageProgress.tierFor(100, L);
        expect(p).toMatchObject({ tier: 5, maxed: true, nextAt: null, toNext: 0, fraction: 1 });
        expect(VillageProgress.tierFor(5000, L).tier).toBe(5);
    });
    test('garbage values count as zero', () => {
        [undefined, null, NaN, -5, 'x'].forEach(v => expect(VillageProgress.tierFor(v, L).tier).toBe(1));
    });
});

describe('runDays', () => {
    test('keeps only this run, sorted by date, from an array, a store or a map', () => {
        const a = day('2026-11-03'), b = day('2026-11-01'), other = Object.assign(day('2026-11-02'), { run: RUN - 1 });
        const asArray = [a, other, b];
        const asMap = { '2026-11-03': a, '2026-11-02': other, '2026-11-01': b };
        [asArray, asMap, { v: 2, days: asMap, months: {} }].forEach((src) => {
            expect(VillageProgress.runDays(src, RUN).map(r => r.date)).toEqual(['2026-11-01', '2026-11-03']);
        });
    });
    test('nothing / garbage gives an empty list', () => {
        expect(VillageProgress.runDays(null, RUN)).toEqual([]);
        expect(VillageProgress.runDays(undefined, RUN)).toEqual([]);
    });
});

describe('counters', () => {
    function ctx(over) {
        return Object.assign({
            runStats: { tasksCompleted: 0, subtasksCompleted: 0, habitsCompleted: 0 },
            nightsSurvived: 0, days: [], today: null, runNumber: RUN, maxHp: MAX_HP,
        }, over || {});
    }

    test('a brand-new run is all zeros and every building is T1', () => {
        const c = VillageProgress.counters(ctx());
        Object.values(c).forEach(v => expect(v).toBe(0));
        const p = VillageProgress.compute(ctx());
        VillageProgress.KINDS.forEach(k => expect(p[k].tier).toBe(1));
    });

    test('nights = nights survived', () => {
        expect(VillageProgress.counters(ctx({ nightsSurvived: 18 })).nights).toBe(18);
        expect(VillageProgress.compute(ctx({ nightsSurvived: 18 })).nights.tier).toBe(3);
    });

    // Command Post (2026-11-09, docs/COMMAND_POST_PLAN.md): the `slain` kind counts priority tasks finished (DailyRecord `pri.d`),
    // at most PRIORITY_SLOTS_PER_DAY a day, by completion day: this run's closed days plus the open day.
    describe('slain (Command Post)', () => {
        const pday = (date, d, over) => Object.assign({ date, run: RUN, pri: { m: d, d, s: Math.floor(d / 3) } }, over || {});

        test('sums priority tasks finished, capped at 3 a day, over closed days + the open day', () => {
            const c = VillageProgress.counters(ctx({
                days: [pday('2026-11-01', 3), pday('2026-11-02', 5), pday('2026-11-03', 0), pday('2026-11-04', 2)],
                today: pday('2026-11-05', 1),
            }));
            expect(c.slain).toBe(3 + 3 + 0 + 2 + 1);
        });

        test('the daily cap is the slot count: more than 3 finished in a day (a fresh set opened) still counts 3', () => {
            expect(VillageProgress.counters(ctx({ days: [pday('2026-11-01', 6)] })).slain).toBe(3);
            expect(VillageProgress.counters(ctx({ days: [pday('2026-11-01', 6)], prioritySlots: 4 })).slain).toBe(4);
            expect(VillageProgress.counters(ctx({ days: [pday('2026-11-01', 6)], prioritySlots: 0 })).slain).toBe(3); // junk -> default
        });

        test('an undo is a lower pri.d, so the counter (and tier) can come back down', () => {
            const days = [pday('2026-11-01', 3), pday('2026-11-02', 3), pday('2026-11-03', 2)]; // 8 = star 2
            expect(VillageProgress.compute(ctx({ days })).slain.tier).toBe(2);
            days[2] = pday('2026-11-03', 1); // one undone -> 7
            expect(VillageProgress.counters(ctx({ days })).slain).toBe(7);
            expect(VillageProgress.compute(ctx({ days })).slain.tier).toBe(1);
        });

        test('days from before DailyRecord v9 (no pri), other runs, and the old run counters count nothing', () => {
            const c = VillageProgress.counters(ctx({
                runStats: { tasksCompleted: 10, subtasksCompleted: 5, habitsCompleted: 15 },
                days: [{ date: '2026-11-01', run: RUN }, pday('2026-11-02', 3, { run: RUN - 1 })],
                today: pday('2026-11-03', 3, { run: RUN + 1 }),
            }));
            expect(c.slain).toBe(0);
        });

        test('priorityDone caps and tolerates junk', () => {
            expect(VillageProgress.priorityDone({ pri: { d: 9 } }, 3)).toBe(3);
            expect(VillageProgress.priorityDone({ pri: { d: 2 } }, 3)).toBe(2);
            expect(VillageProgress.priorityDone({ pri: { d: -1 } }, 3)).toBe(0);
            expect(VillageProgress.priorityDone({}, 3)).toBe(0);
            expect(VillageProgress.priorityDone(null, 3)).toBe(0);
        });

        test('thresholds 8 / 36 / 100 / 200: two priorities a night lands on the village pace', () => {
            const at = n => VillageProgress.compute(ctx({ today: pday('2026-11-01', 0), days: Array.from({ length: n }, (_, i) => pday('2026-10-' + String(i + 1).padStart(2, '0'), 3)) })).slain;
            expect(VillageProgress.DEFAULT_THRESHOLDS.slain).toEqual([8, 36, 100, 200]);
            expect(at(2).tier).toBe(1); // 6
            expect(at(3).tier).toBe(2); // 9
        });
    });

    test('habits = habit check-ins only (the Hospital)', () => {
        const c = VillageProgress.counters(ctx({ runStats: { tasksCompleted: 10, subtasksCompleted: 5, habitsCompleted: 15 } }));
        expect(c.habits).toBe(15);
    });

    test('punctuality = tasks + habits done minus late (sub-tasks never count, v13), over closed days plus the open day', () => {
        const d1 = day(dated(1), { done: { task: 5, subtask: 2, habit: 3, late: 4 } }); // 8 - 4 = 4 on time (the 2 sub-tasks are ignored)
        const d2 = day(dated(2), { done: { task: 2, subtask: 0, habit: 0, late: 5 } });  // floors at 0
        const open = day(dated(3), { done: { task: 4, subtask: 0, habit: 1, late: 1 } }); // 4
        expect(VillageProgress.counters(ctx({ days: [d1, d2], today: open })).punctuality).toBe(8);
        expect(VillageProgress.counters(ctx({ days: [d1, d2] })).punctuality).toBe(4);
    });

    test('an open day from another run is ignored', () => {
        const open = Object.assign(day(dated(3), { done: { task: 9, subtask: 0, habit: 0, late: 0 } }), { run: RUN - 1 });
        expect(VillageProgress.counters(ctx({ today: open })).punctuality).toBe(0);
    });

    test('days from other runs never count (a new run starts over)', () => {
        const old = Object.assign(day(dated(1), { lurk: { avoided: 2, slipped: 0 }, att: { active: 1, perfect: 1 }, base: { endHp: 100, minHp: 100 } }), { run: RUN - 1 });
        const c = VillageProgress.counters(ctx({ days: [old] }));
        expect(c.lurkers).toBe(0);
        expect(c.heroes).toBe(0);
        expect(c.defense).toBe(0);
    });

    describe('lurkers (Boxing gym): days with no slips', () => {
        test('needs at least one bad habit resolved and none slipped', () => {
            const ok = day(dated(1), { lurk: { avoided: 2, slipped: 0 } });
            const slipped = day(dated(2), { lurk: { avoided: 2, slipped: 1 } });
            const none = day(dated(3), { lurk: { avoided: 0, slipped: 0 } }); // no bad habit due: neither helps nor hurts
            expect(VillageProgress.counters(ctx({ days: [ok, slipped, none] })).lurkers).toBe(1);
        });
        test('a person with no bad habits stays at T1', () => {
            const days = [1, 2, 3, 4, 5].map(n => day(dated(n)));
            expect(VillageProgress.compute(ctx({ days })).lurkers.tier).toBe(1);
        });
    });

    describe('defense (Police station): nights the church held', () => {
        test('counts days that END at >= 50% of max health (was 75% until 2026-12-17)', () => {
            const held = day(dated(1), { base: { endHp: 50, minHp: 30 } });
            const justShort = day(dated(2), { base: { endHp: 49, minHp: 49 } });
            const full = day(dated(3), { base: { endHp: 100, minHp: 100 } });
            const unknown = day(dated(4), { base: { endHp: null, minHp: null } });
            expect(VillageProgress.counters(ctx({ days: [held, justShort, full, unknown] })).defense).toBe(2);
        });
        test('the fraction is a parameter', () => {
            const d = day(dated(1), { base: { endHp: 60, minHp: 60 } });
            expect(VillageProgress.counters(ctx({ days: [d], defenseFrac: 0.75 })).defense).toBe(0);
            expect(VillageProgress.counters(ctx({ days: [d] })).defense).toBe(1);
        });
    });

    describe('heroes (High school): hero stars banked (v2, 2026-10-31)', () => {
        test('sums every routine\'s banked stars over this run\'s closed days', () => {
            const a = day(dated(1), { stars: { 11: 3, 12: 1 } });
            const b = day(dated(2), { stars: { 11: 4, 12: 0, 13: 2 } });
            expect(VillageProgress.counters(ctx({ days: [a, b] })).heroes).toBe(10);
        });
        test('days from before the field existed (or with none banked) count 0; attendance no longer drives it', () => {
            const old = day(dated(1), { att: { active: 2, perfect: 2 } });
            delete old.stars;
            const none = day(dated(2), { stars: {} });
            expect(VillageProgress.counters(ctx({ days: [old, none] })).heroes).toBe(0);
        });
        test('the open day is not counted until it closes; bad values are ignored', () => {
            const open = day(dated(3), { stars: { 11: 5 } });
            const bad = day(dated(1), { stars: { 11: 'x', 12: -3, 13: 2 } });
            expect(VillageProgress.counters(ctx({ days: [bad], today: open })).heroes).toBe(2);
        });
        test('thresholds are 10 / 75 / 300 / 750 banked stars', () => {
            expect(VillageProgress.DEFAULT_THRESHOLDS.heroes).toEqual([10, 75, 300, 750]);
            expect(VillageProgress.tierFor(9, [10, 75, 300, 750]).tier).toBe(1);
            expect(VillageProgress.tierFor(10, [10, 75, 300, 750]).tier).toBe(2);
            expect(VillageProgress.tierFor(750, [10, 75, 300, 750]).tier).toBe(5);
        });
    });

    describe('bestdays (Water tower, was the Windmill): planned days (Jeremy, 2026-11-25)', () => {
        // p = slots set ahead (DailyRecord v18 pri.p), d = priorities finished (pri.d)
        function plan(date, p, d) {
            return day(date, { pri: { m: 0, d, s: 0, q: 0, p } });
        }
        test('a day needs every slot set ahead AND at least two priorities finished', () => {
            const days = [plan(dated(1), 3, 2), plan(dated(2), 3, 3), plan(dated(3), 3, 1), plan(dated(4), 2, 3), plan(dated(5), 0, 3)];
            expect(VillageProgress.counters(ctx({ days })).bestdays).toBe(2);
        });
        test('a perfect plan (all slots finished) also counts as a planned day and is counted on its own', () => {
            const days = [plan(dated(1), 3, 2), plan(dated(2), 3, 3), plan(dated(3), 3, 3)];
            expect(VillageProgress.plannedDays(days, 3)).toEqual({ planned: 3, perfect: 2 });
            // a perfect plan is a card line, never extra stars: the counter is the planned-day count only
            expect(VillageProgress.counters(ctx({ days })).bestdays).toBe(3);
            expect(VillageProgress.extras(ctx({ days })).perfectPlans).toBe(2);
        });
        test('days from before DailyRecord v18 have no pri.p and count 0', () => {
            const old = day(dated(1), { pri: { m: 3, d: 3, s: 1, q: 3 } });
            expect(VillageProgress.counters(ctx({ days: [old] })).bestdays).toBe(0);
            expect(VillageProgress.plannedDays([day(dated(1))], 3)).toEqual({ planned: 0, perfect: 0 });
        });
        // LIVE OPEN DAY (Jeremy, 2026-12-17; DECISIONS 2026-12-17 "Water tower counts today live"): "I plan a priority task
        // for tomorrow. tomorrow comes and I complete the task. completing that task should count toward water tower credit
        // when it is completed rather than at the day's close." The open record has no `pri.p` (closeDailyRecord writes it),
        // so the caller passes today's planned-slot count as `plannedToday`.
        test('the open day counts as soon as it qualifies, from plannedToday; other runs are ignored', () => {
            const open = plan(dated(2), 0, 2); // pri.p is 0 on an open record -- the plan count rides on plannedToday
            expect(VillageProgress.counters(ctx({ days: [plan(dated(1), 3, 2)], today: open, plannedToday: 3 })).bestdays).toBe(2);
            const other = Object.assign(plan(dated(3), 3, 3), { run: RUN + 1 });
            expect(VillageProgress.counters(ctx({ days: [other] })).bestdays).toBe(0);
            // an open day of ANOTHER run is still ignored, however well it was planned
            const openOther = Object.assign(plan(dated(2), 0, 3), { run: RUN + 1 });
            expect(VillageProgress.counters(ctx({ today: openOther, plannedToday: 3 })).bestdays).toBe(0);
        });
        test('the open day needs the same two things: every slot set ahead AND the finished minimum', () => {
            const two = ctx({ today: plan(dated(2), 0, 2), plannedToday: 3 });
            const one = ctx({ today: plan(dated(2), 0, 1), plannedToday: 3 });
            const short = ctx({ today: plan(dated(2), 0, 3), plannedToday: 2 }); // a slot was set on the day itself
            expect(VillageProgress.counters(two).bestdays).toBe(1);
            expect(VillageProgress.counters(one).bestdays).toBe(0);
            expect(VillageProgress.counters(short).bestdays).toBe(0);
        });
        test('an undo takes the open day back (pri.d decrements, like the Command Post)', () => {
            expect(VillageProgress.counters(ctx({ today: plan(dated(2), 0, 2), plannedToday: 3 })).bestdays).toBe(1);
            expect(VillageProgress.counters(ctx({ today: plan(dated(2), 0, 1), plannedToday: 3 })).bestdays).toBe(0);
        });
        test('a caller that passes no plannedToday (older wiring, tests) contributes nothing for the open day', () => {
            expect(VillageProgress.counters(ctx({ today: plan(dated(2), 0, 3) })).bestdays).toBe(0);
            expect(VillageProgress.counters(ctx({ today: plan(dated(2), 3, 3) })).bestdays).toBe(0); // a stray pri.p is not read either
        });
        test('a perfect plan is credited live too, so the card line agrees with its bar', () => {
            const c = ctx({ days: [plan(dated(1), 3, 3)], today: plan(dated(2), 0, 3), plannedToday: 3 });
            expect(VillageProgress.counters(c).bestdays).toBe(2);
            expect(VillageProgress.extras(c).perfectPlans).toBe(2);
            // two finished of three is a planned day but not a perfect one
            const part = ctx({ today: plan(dated(2), 0, 2), plannedToday: 3 });
            expect(VillageProgress.counters(part).bestdays).toBe(1);
            expect(VillageProgress.extras(part).perfectPlans).toBe(0);
        });
        test('openPlannedDay is pure and needs a record', () => {
            expect(VillageProgress.openPlannedDay(null, 3, 3, 2)).toEqual({ planned: false, perfect: false });
            expect(VillageProgress.openPlannedDay(plan(dated(2), 0, 2), 3, 3, 2)).toEqual({ planned: true, perfect: false });
            expect(VillageProgress.openPlannedDay(plan(dated(2), 0, 3), 3, 3, 2)).toEqual({ planned: true, perfect: true });
            expect(VillageProgress.openPlannedDay(plan(dated(2), 0, 3), 2, 3, 2)).toEqual({ planned: false, perfect: false });
            // the slot count and minimum are parameters here too
            expect(VillageProgress.openPlannedDay(plan(dated(2), 0, 1), 2, 2, 1)).toEqual({ planned: true, perfect: false });
        });
        test('the slot count and the finished minimum are parameters', () => {
            expect(VillageProgress.plannedDays([plan(dated(1), 2, 1)], 2, 1)).toEqual({ planned: 1, perfect: 0 });
            expect(VillageProgress.counters(ctx({ days: [plan(dated(1), 3, 1)], plannedMinDone: 1 })).bestdays).toBe(1);
        });
        test('the heavy-day counter and its config keys are gone', () => {
            expect(VillageProgress.heavyDays).toBeUndefined();
            expect(Object.keys(CONFIG).filter((k) => /^VILLAGE_HEAVY_DAY_/.test(k))).toEqual([]);
        });
    });
});

describe('extras (card flavour lines, never tiers)', () => {
    test('attendanceStreak counts consecutive perfect days ending at the latest closed day', () => {
        const p = n => day(dated(n), { att: { active: 1, perfect: 1 } });
        const miss = day(dated(3), { att: { active: 1, perfect: 0 } });
        expect(VillageProgress.attendanceStreak([p(1), p(2), miss, p(4), p(5)])).toBe(2);
        expect(VillageProgress.attendanceStreak([p(1), p(2), p(3), miss])).toBe(0);
        expect(VillageProgress.attendanceStreak([p(1), p(2), p(4)])).toBe(1); // gap at day 3 breaks it
        expect(VillageProgress.attendanceStreak([])).toBe(0);
    });
    test('comebackDays = a clean day right after a rough one', () => {
        const rough = day(dated(1), { due: { task: 3, habit: 0 }, missed: { task: 1, habit: 0 } });
        const clean = day(dated(2), { due: { task: 3, habit: 0 } });
        const hurt = day(dated(3), { due: { task: 3, habit: 0 }, dmg: { taken: 4, hits: 2, offline: 0 } });
        const clean2 = day(dated(5), { due: { task: 3, habit: 0 } }); // not the next calendar day: no comeback
        expect(VillageProgress.comebackDays([rough, clean, hurt, clean2])).toBe(1);
        expect(VillageProgress.comebackDays([rough, clean, hurt, day(dated(4), { due: { task: 2, habit: 0 } })])).toBe(2);
    });
    test('extras reads the run from ctx', () => {
        const days = [day(dated(1), { att: { active: 1, perfect: 1 } }), day(dated(2), { att: { active: 1, perfect: 1 } })];
        expect(VillageProgress.extras({ days, runNumber: RUN }).attendanceStreak).toBe(2);
    });
});

describe('DailyRecord routine attendance (feeds the High school)', () => {
    function rec() { return DailyRecord.fresh({ date: '2026-11-01', run: RUN }); }

    test('v2 and a zeroed att / empty rt on a fresh record', () => {
        expect(DailyRecord.V).toBe(19); // v19 (Lab stars: pg.credit); v18 (Planning ahead: pri.p); v17 (Not needed passes: ne); v16 (Journal: notes); v15 (Mood check-in: mood, moodHist); v14 (Momentum Build A: pri.q); v13 (Sub-task credit: missed.subtask); v12 (Iced zombies: ice); v11 (Goals Build C: pg.pts / items); v10 (Goals: pg); v9 (Priority slots: pri); v8 (Timer sessions: tcorr); v7 Village tier drops: drops; v6 Pushback charges Build B: pb; v5 goals; v4 was Build 2c timer edits
        const r = rec();
        expect(r.att).toEqual({ active: 0, perfect: 0 });
        expect(r.rt).toEqual({});
        expect(r.stars).toEqual({});
    });

    test('items without a routine leave the tally alone', () => {
        const r = rec();
        DailyRecord.bump(r, 'complete', { kind: 'task', category: 'health', hour: 9 });
        DailyRecord.bump(r, 'overdue', { kind: 'task', category: 'health', hour: 9 });
        expect(r.rt).toEqual({});
    });

    test('complete / overdue / late-complete tally per routine', () => {
        const r = rec();
        DailyRecord.bump(r, 'complete', { kind: 'habit', category: 'health', hour: 9, routineId: 7 });
        DailyRecord.bump(r, 'overdue', { kind: 'habit', category: 'health', hour: 10, routineId: 7 });
        DailyRecord.bump(r, 'complete', { kind: 'habit', category: 'health', hour: 11, routineId: 7, late: true });
        expect(r.rt['7']).toEqual([2, 1, 1]);
    });

    test('uncomplete reverses the tally and floors at 0', () => {
        const r = rec();
        DailyRecord.bump(r, 'complete', { kind: 'task', category: 'other', hour: 9, routineId: 2, late: true });
        DailyRecord.bump(r, 'uncomplete', { kind: 'task', category: 'other', hour: 9, routineId: 2, late: true });
        DailyRecord.bump(r, 'uncomplete', { kind: 'task', category: 'other', hour: 9, routineId: 2, late: true });
        expect(r.rt['2']).toEqual([0, 0, 0]);
    });

    test('an avoided bad habit in a routine is a done item; a slip is a miss', () => {
        const r = rec();
        DailyRecord.bump(r, 'complete', { kind: 'lurker', category: 'health', hour: 8, routineId: 4 });
        DailyRecord.bump(r, 'lurk', { outcome: 'slipped', routineId: 4 });
        DailyRecord.bump(r, 'lurk', { outcome: 'slipped' }); // standalone slip: lurk.* only
        expect(r.rt['4']).toEqual([1, 1, 0]);
        expect(r.lurk.slipped).toBe(2);
    });

    test('attendanceFromTally: perfect = every miss was finished late; inactive routines are skipped', () => {
        expect(DailyRecord.attendanceFromTally({
            a: [3, 0, 0],   // clean
            b: [2, 1, 1],   // missed once, finished late: still perfect
            c: [1, 2, 1],   // one miss never finished
            d: [0, 0, 0],   // no activity: not counted
            e: [0, 1, 0],   // did nothing, went overdue
        })).toEqual({ active: 4, perfect: 2 });
        expect(DailyRecord.attendanceFromTally(null)).toEqual({ active: 0, perfect: 0 });
    });

    test('close folds the tally into att and clears rt; a second close keeps att', () => {
        const r = rec();
        DailyRecord.bump(r, 'complete', { kind: 'task', category: 'other', hour: 9, routineId: 1 });
        DailyRecord.bump(r, 'overdue', { kind: 'task', category: 'other', hour: 9, routineId: 2 });
        const closed = DailyRecord.close(r, { run: RUN });
        expect(closed.att).toEqual({ active: 2, perfect: 1 });
        expect(closed.rt).toEqual({});
        expect(DailyRecord.isPerfectAttendance(closed)).toBe(false);
        const again = DailyRecord.close(closed, { run: RUN });
        expect(again.att).toEqual({ active: 2, perfect: 1 });
    });

    test('a day with every routine finished is perfect attendance; no routines is not', () => {
        const r = rec();
        DailyRecord.bump(r, 'complete', { kind: 'habit', category: 'other', hour: 21, routineId: 1 });
        DailyRecord.bump(r, 'complete', { kind: 'habit', category: 'other', hour: 21, routineId: 1 });
        expect(DailyRecord.isPerfectAttendance(DailyRecord.close(r, {}))).toBe(true);
        expect(DailyRecord.isPerfectAttendance(DailyRecord.close(rec(), {}))).toBe(false);
    });

    test('normalize keeps a mid-day tally across a reload and repairs bad data', () => {
        const r = rec();
        DailyRecord.bump(r, 'overdue', { kind: 'habit', category: 'other', hour: 9, routineId: 5 });
        const reloaded = DailyRecord.normalize(JSON.parse(JSON.stringify(r)));
        expect(reloaded.rt['5']).toEqual([0, 1, 0]);
        const bad = DailyRecord.normalize({ date: '2026-11-01', rt: { x: 'nope', y: [1, 'z', -4] } });
        expect(bad.rt).toEqual({ y: [1, 0, 0] });
        expect(DailyRecord.normalize({ date: '2026-11-01' }).att).toEqual({ active: 0, perfect: 0 });
    });

    test('an old v1 record (no att / rt) still normalizes and closes', () => {
        const old = rec(); delete old.att; delete old.rt; old.v = 1;
        const n = DailyRecord.normalize(old);
        expect(n.v).toBe(1);
        expect(n.att).toEqual({ active: 0, perfect: 0 });
        expect(DailyRecord.isPerfectAttendance(old)).toBe(false);
    });

    test('the month roll-up sums attendance', () => {
        const mk = (date, a) => Object.assign(DailyRecord.fresh({ date }), { att: a });
        const store = DailyRecord.addDay(DailyRecord.addDay(DailyRecord.emptyStore(),
            mk('2020-01-05', { active: 2, perfect: 2 })), mk('2020-01-06', { active: 1, perfect: 0 }));
        const rolled = DailyRecord.rollUp(store, new Date(2026, 9, 30));
        expect(rolled.months['2020-01'].att).toEqual({ active: 3, perfect: 2 });
    });
});

describe('Hospital reads good habits only (2026-10-31)', () => {
    const base = { nightsSurvived: 0, days: [], today: null, runNumber: 1, maxHp: 100 };
    test('uses goodHabitsCompleted when present, ignoring avoided bad habits in habitsCompleted', () => {
        const c = VillageProgress.counters({ ...base, runStats: { habitsCompleted: 30, goodHabitsCompleted: 12 } });
        expect(c.habits).toBe(12);
    });
    test('a run from before the field existed falls back to the old count', () => {
        expect(VillageProgress.counters({ ...base, runStats: { habitsCompleted: 30 } }).habits).toBe(30);
    });
});
