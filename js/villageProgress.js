/**
 * VillageProgress -- the achievement village's tier model, pure core (built 2026-10-30, Build 1;
 * decisions in docs/DECISIONS.md "Village tiers", plan in docs/WORLD_FEEDBACK_PLAN.md
 * "Village tiers + building cards").
 *
 * Tier = progress in the CURRENT run: it only ever goes up and every new run starts at T1. Each
 * building reads ONE per-run counter against [T2, T3, T4, T5] thresholds (CONFIG.VILLAGE_TIER_THRESHOLDS):
 *
 *   nights       Radio tower   nights survived this run
 *   slain        Command Post  priority tasks finished this run, at most PRIORITY_SLOTS_PER_DAY (3) a day, by completion day
 *                              (closed days + the open day). Was the Armory's kill count until 2026-11-09; the kind id stays `slain`
 *                              (saved keys). docs/COMMAND_POST_PLAN.md
 *   punctuality  Clock tower   items completed on time (done minus late; closed days + the open day)
 *   habits       Hospital      habit check-ins this run
 *   lurkers      Gym           days with no slips (at least one bad habit resolved, none slipped)
 *   defense      Police station nights the church ended at >= 50% health (was 75% until 2026-12-17) AND the day was defended (Momentum, 2026-11-11)
 *   heroes       High school   hero stars banked: each closed day adds every routine's star rating at day close (0-5 each)
 *   bestdays     Water tower   planned days (Jeremy, 2026-11-25; the OPEN day counts live since 2026-12-17): every priority slot of the day was SET AHEAD (DailyRecord v18 `pri.p`) and at
 *                              least two priorities were finished (`pri.d`). A perfect plan (all slots finished) is a card line, never a star
 *
 *   goals        Lab           Lab credit (tenths of a person cured; DailyRecord v19 `pg.credit`, closed days + the open day). docs/LAB_PLAN.md
 *
 * Same pattern as runStats.js / dailyRecord.js: pure functions, no DOM, no State or CONFIG reads
 * (the caller passes everything in), so it is unit-tested directly. Day-based counters use this
 * run's CLOSED daily records (a day only counts once it can no longer change); `punctuality` also
 * adds the open day. Days recorded before a field existed simply do not count.
 *
 * ctx for counters / compute / extras:
 *   { runStats,        currentRunStats (tasksCompleted, subtasksCompleted, habitsCompleted)
 *     nightsSurvived,  Damage.computeDaysSurvived()
 *     days,            closed daily records: an array, or the `deadline.days` store / its `.days` map
 *     today,           the open day's record (save.today) or null
 *     runNumber,       the current run (runHistory.length + 1); only days with rec.run === runNumber count
 *     maxHp,           CONFIG.MAX_BASE_HEALTH
 *     countsAsNight?,  (rec) => boolean, Momentum.countsAsNight bound to the save's start day; the Police station also needs it (absent = every day counts)
 *     thresholds?,     defaults to DEFAULT_THRESHOLDS (a test checks it matches CONFIG)
 *     defenseFrac?, prioritySlots?, plannedMinDone? }   defaults mirror CONFIG
 */
const VillageProgress = (() => {
    const KINDS = ['punctuality', 'defense', 'slain', 'nights', 'lurkers', 'heroes', 'habits', 'bestdays', 'goals'];

    // Mirrors CONFIG.VILLAGE_TIER_THRESHOLDS (test/villageProgress.test.js checks they match).
    const DEFAULT_THRESHOLDS = {
        nights: [4, 18, 50, 100],
        slain: [8, 36, 100, 200],
        punctuality: [25, 120, 350, 750],
        habits: [20, 80, 250, 500],
        lurkers: [3, 14, 40, 80],
        defense: [3, 14, 40, 80],
        heroes: [10, 75, 300, 750],
        bestdays: [2, 5, 15, 30],
        goals: [10, 60, 180, 400],
    };
    const DEFAULT_DEFENSE_FRAC = 0.5;
    const DEFAULT_PRIORITY_SLOTS = 3; // mirrors CONFIG.PRIORITY_SLOTS_PER_DAY (the Command Post's daily cap)
    const DEFAULT_PLANNED_MIN_DONE = 2; // priorities that must be finished for a planned day to count (the Water tower)
    const MAX_TIER = 5;

    function num(v) { return Number.isFinite(v) && v > 0 ? v : 0; }

    /**
     * Where a counter value sits on a [T2..T5] ladder. tier 1..5; `prevAt` = the value that reached the current
     * tier (0 at T1); `nextAt` = the value that reaches the next tier (null at T5); `toNext` = how many are left;
     * `fraction` = 0..1 progress within the current tier (1 at T5).
     */
    function tierFor(value, thresholds) {
        const v = num(value);
        const ladder = Array.isArray(thresholds) ? thresholds : [];
        let tier = 1;
        for (let i = 0; i < ladder.length && tier < MAX_TIER; i++) {
            if (v >= ladder[i]) tier = i + 2; else break;
        }
        const maxed = tier >= MAX_TIER || tier - 1 >= ladder.length;
        const prevAt = tier === 1 ? 0 : ladder[tier - 2];
        const nextAt = maxed ? null : ladder[tier - 1];
        const toNext = maxed ? 0 : Math.max(0, nextAt - v);
        const fraction = maxed ? 1 : (nextAt > prevAt ? Math.min(1, Math.max(0, (v - prevAt) / (nextAt - prevAt))) : 0);
        return { tier, value: v, prevAt, nextAt, toNext, maxed, fraction };
    }

    /** This run's closed daily records, oldest first. `days` = array | store | its days map. */
    function runDays(days, runNumber) {
        let list;
        if (Array.isArray(days)) list = days;
        else if (days && typeof days === 'object') {
            const map = (days.days && typeof days.days === 'object') ? days.days : days;
            list = Object.keys(map).map((k) => map[k]);
        } else list = [];
        return list
            .filter((r) => r && typeof r === 'object' && r.date && r.run === runNumber)
            .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    }

    function dueTotal(r) { return num(r && r.due && r.due.task) + num(r && r.due && r.due.habit); }
    function missedTotal(r) { return num(r && r.missed && r.missed.task) + num(r && r.missed && r.missed.habit); }
    function doneTotal(r) {
        const d = (r && r.done) || {};
        return num(d.task) + num(d.habit); // v13 (2026-11-11): sub-tasks are recorded but never counted toward the Clock tower
    }
    /** Command Post: priority tasks finished that day (DailyRecord v9 `pri.d`), capped at the daily slot count. Days before v9 count 0. */
    function priorityDone(r, cap) { return Math.min(num(r && r.pri && r.pri.d), cap); }
    /** Lab credit a day recorded (DailyRecord v19 `pg.credit`, tenths of a person); days before v19 count 0. */
    function creditOf(r) { return num(r && r.pg && r.pg.credit); }
    function onTimeTotal(r) { return Math.max(0, doneTotal(r) - num(r && r.done && r.done.late)); }

    function dayIndex(dateStr) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr));
        if (!m) return NaN;
        return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
    }
    function consecutive(a, b) { return dayIndex(b.date) - dayIndex(a.date) === 1; }

    /** Stars a closed day banked: the sum of its per-routine `stars` map (0 when the field is absent). */
    function starsTotal(r) {
        const st = r && r.stars;
        if (!st || typeof st !== 'object') return 0;
        return Object.keys(st).reduce((sum, k) => sum + num(st[k]), 0);
    }

    function isPerfectAttendance(r) {
        const a = r && r.att;
        return !!(a && a.active >= 1 && a.perfect === a.active);
    }

    /** Gym: a day with at least one bad habit resolved and none slipped. */
    function isNoSlipDay(r) {
        const l = (r && r.lurk) || {};
        return num(l.avoided) > 0 && num(l.slipped) === 0;
    }

    /** Police station: the church ended the day at >= frac of max health. */
    function churchHeld(r, maxHp, frac) {
        const hp = r && r.base && r.base.endHp;
        if (hp == null || !Number.isFinite(hp) || !(maxHp > 0)) return false;
        return hp >= maxHp * frac;
    }

    /**
     * Water tower (Jeremy, 2026-11-25; replaced the Windmill's "heavy days handled"): a day is PLANNED when every priority slot of that day was
     * set on an earlier day (`pri.p` >= `slots`) and at least `minDone` priorities were finished (`pri.d`). A day is a PERFECT plan when all
     * `slots` were finished too. A "not needed today" priority is moved to another day, so it never counts as finished. Days recorded
     * before DailyRecord v18 have no `pri.p` and count 0.
     */
    function plannedDayFrom(p, d, need, min) {
        if (p < need) return { planned: false, perfect: false };
        return { planned: d >= min, perfect: d >= need };
    }
    function plannedDays(days, slots, minDone) {
        const need = slots > 0 ? Math.floor(slots) : DEFAULT_PRIORITY_SLOTS;
        const min = minDone > 0 ? Math.floor(minDone) : DEFAULT_PLANNED_MIN_DONE;
        let planned = 0, perfect = 0;
        for (let i = 0; i < days.length; i++) {
            const r = days[i];
            if (num(r && r.pri && r.pri.p) < need) continue;
            const one = plannedDayFrom(num(r.pri.p), num(r.pri.d), need, min);
            if (one.planned) planned += 1;
            if (one.perfect) perfect += 1;
        }
        return { planned, perfect };
    }

    /**
     * The OPEN day's planned-day credit (Jeremy, 2026-12-17; DECISIONS 2026-12-17 "Water tower counts today live"):
     * "I plan a priority task for tomorrow. tomorrow comes and I complete the task. completing that task should count
     * toward water tower credit when it is completed rather than at the day's close." The Water tower was the ONLY
     * counter reading closed days alone (`slain`, `punctuality` and `goals` already add the open day), so a day you
     * planned and finished sat at its old tier until midnight.
     *
     * The open record carries no `pri.p` -- it is written by `State.closeDailyRecord` from `State.priorityPlanned` --
     * so the caller hands today's planned-slot count over as `plannedToday`. Today's plan is already frozen and
     * authoritative: a future day's slots are a free draft, but "from its rollover a slot stays spent (and planned)"
     * (js/dailyRecord.js, v18). Credit can still go back DOWN within the day: `pri.d` decrements on an undo, exactly
     * like the Command Post's live count, and village tiers already fall and re-climb without double-paying a drop
     * (`currentRunStats.villageDropsPaid`).
     */
    function openPlannedDay(today, plannedToday, slots, minDone) {
        if (!today) return { planned: false, perfect: false };
        const need = slots > 0 ? Math.floor(slots) : DEFAULT_PRIORITY_SLOTS;
        const min = minDone > 0 ? Math.floor(minDone) : DEFAULT_PLANNED_MIN_DONE;
        return plannedDayFrom(num(plannedToday), num(today.pri && today.pri.d), need, min);
    }

    /** Water tower flavour line: a clean day (something due, nothing missed) right after a rough one (misses or damage). */
    function comebackDays(days) {
        let n = 0;
        for (let i = 1; i < days.length; i++) {
            const prev = days[i - 1], cur = days[i];
            if (!consecutive(prev, cur)) continue;
            const rough = missedTotal(prev) > 0 || num(prev.dmg && prev.dmg.taken) > 0;
            const clean = dueTotal(cur) > 0 && missedTotal(cur) === 0;
            if (rough && clean) n += 1;
        }
        return n;
    }

    /** High school flavour line: consecutive perfect-attendance days ending at the latest closed day. */
    function attendanceStreak(days) {
        let n = 0;
        for (let i = days.length - 1; i >= 0; i--) {
            if (!isPerfectAttendance(days[i])) break;
            if (i < days.length - 1 && !consecutive(days[i], days[i + 1])) break;
            n += 1;
        }
        return n;
    }

    function opts(ctx) {
        const c = ctx || {};
        return {
            thresholds: c.thresholds || DEFAULT_THRESHOLDS,
            defenseFrac: c.defenseFrac != null ? c.defenseFrac : DEFAULT_DEFENSE_FRAC,
            prioritySlots: c.prioritySlots > 0 ? Math.floor(c.prioritySlots) : DEFAULT_PRIORITY_SLOTS,
            plannedMinDone: c.plannedMinDone > 0 ? Math.floor(c.plannedMinDone) : DEFAULT_PLANNED_MIN_DONE,
        };
    }

    /** The nine per-run counter values, keyed by building kind. */
    function counters(ctx) {
        const c = ctx || {};
        const o = opts(c);
        const days = runDays(c.days, c.runNumber);
        const rs = c.runStats || {};
        const today = c.today && c.today.run === c.runNumber ? c.today : null;
        return {
            nights: num(c.nightsSurvived),
            // Command Post (2026-11-09): priority tasks finished, capped per day so marking easy tasks all day cannot farm it.
            slain: days.reduce((sum, r) => sum + priorityDone(r, o.prioritySlots), 0) + (today ? priorityDone(today, o.prioritySlots) : 0),
            punctuality: days.reduce((s, r) => s + onTimeTotal(r), 0) + (today ? onTimeTotal(today) : 0),
            // Hospital = good habits only (2026-10-31); a run from before the field existed falls back to the old count.
            habits: Number.isFinite(rs.goodHabitsCompleted) ? num(rs.goodHabitsCompleted) : num(rs.habitsCompleted),
            lurkers: days.filter(isNoSlipDay).length,
            // Momentum Build A (2026-11-11): the church must have held AND the day must count as a night (`countsAsNight`, from Momentum;
            // absent = every day counts, the old rule). An empty day used to pass the health test for free.
            defense: days.filter((r) => churchHeld(r, c.maxHp, o.defenseFrac) && (typeof c.countsAsNight !== 'function' || c.countsAsNight(r))).length,
            // High school v2 (2026-10-31): banked hero stars, summed over this run's closed days. Days from before the field existed count 0.
            heroes: days.reduce((sum, r) => sum + starsTotal(r), 0),
            // Water tower (2026-11-25; the open day counts LIVE since 2026-12-17, Jeremy -- see openPlannedDay).
            bestdays: plannedDays(days, o.prioritySlots, o.plannedMinDone).planned
                + (openPlannedDay(today, c.plannedToday, o.prioritySlots, o.plannedMinDone).planned ? 1 : 0),
            // Lab (2026-11-26, docs/LAB_PLAN.md): Lab credit (tenths of a person cured) goals paid in this run: closed days' `pg.credit` plus the open day's.
            goals: days.reduce((s, r) => s + creditOf(r), 0) + (today ? creditOf(today) : 0),
        };
    }

    /** Tier progress for every building: { kind: { tier, value, prevAt, nextAt, toNext, maxed, fraction } }. */
    function compute(ctx) {
        const o = opts(ctx);
        const values = counters(ctx);
        const out = {};
        KINDS.forEach((k) => { out[k] = tierFor(values[k], o.thresholds[k]); });
        return out;
    }

    /** Card flavour lines that never drive a tier. */
    function extras(ctx) {
        const c = ctx || {};
        const o = opts(c);
        const days = runDays(c.days, c.runNumber);
        const today = c.today && c.today.run === c.runNumber ? c.today : null;
        return {
            attendanceStreak: attendanceStreak(days),
            comebackDays: comebackDays(days),
            // A perfect plan is credited live too, so the card line agrees with the bar above it (2026-12-17).
            perfectPlans: plannedDays(days, o.prioritySlots, o.plannedMinDone).perfect
                + (openPlannedDay(today, c.plannedToday, o.prioritySlots, o.plannedMinDone).perfect ? 1 : 0),
        };
    }

    return {
        KINDS,
        DEFAULT_THRESHOLDS,
        MAX_TIER,
        tierFor,
        runDays,
        counters,
        compute,
        extras,
        plannedDays,
        openPlannedDay,
        comebackDays,
        attendanceStreak,
        isPerfectAttendance,
        priorityDone,
        starsTotal,
        isNoSlipDay,
        churchHeld,
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = VillageProgress;
}
