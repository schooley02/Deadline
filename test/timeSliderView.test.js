/**
 * @jest-environment jsdom
 *
 * TimeSliderView tests (Milestone 4, "Time slider (Today, then Week/Month
 * scopes)", Today scope only this session, 2026-07-20).
 *
 * js/ui/timeSliderView.js reads TimeSlider as a bare global (movement.js/
 * clock.js precedent) — bind it (and its own Clock/CONFIG globals) before
 * requiring the view module. jsdom precedent: test/modal-behavior.test.js
 * (session 61) — first file to opt into the jsdom environment.
 */
global.CONFIG = require('../js/config.js');
global.Clock = require('../js/clock.js');
global.TimeSlider = require('../js/timeSlider.js');
const TimeSliderView = require('../js/ui/timeSliderView.js');

const DIMS = { gameScreenWidth: 1200, baseWidth: 100, habitEnemyWidth: 40 };

function makeItemEl() {
    const el = document.createElement('div');
    el.className = 'enemy';
    document.body.appendChild(el);
    return el;
}

function makeDeps(overrides = {}) {
    const sliderEl = document.createElement('input');
    sliderEl.type = 'range';
    document.body.appendChild(sliderEl);
    const labelEl = document.createElement('div');
    document.body.appendChild(labelEl);

    const calls = { midnightUpdates: [], previewActive: [] };
    const deps = {
        sliderEl,
        labelEl,
        getActiveItems: () => overrides.activeItems || [],
        isNonThreatening: (item) => !!item.isNegative,
        calculateTimelineXWithClustering: (item) => item.__x !== undefined ? item.__x : 300,
        updateMidnightLine: (t) => calls.midnightUpdates.push(t),
        dims: () => DIMS,
        setTimePreviewActive: (v) => calls.previewActive.push(v),
        ...overrides.deps,
    };
    return { deps, calls, sliderEl, labelEl };
}

afterEach(() => {
    document.body.innerHTML = '';
});

describe('TimeSliderView.init', () => {
    test('sets slider bounds and syncs the handle to now', () => {
        const { deps, sliderEl, labelEl } = makeDeps();
        TimeSliderView.init(deps);
        expect(Number(sliderEl.min)).toBe(0);
        expect(Number(sliderEl.max)).toBe(TimeSlider.MINUTES_PER_DAY);
        expect(labelEl.textContent).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
    });

    test('missing sliderEl degrades to a silent no-op', () => {
        const { deps } = makeDeps({ deps: { sliderEl: null } });
        expect(() => TimeSliderView.init(deps)).not.toThrow();
    });
});

describe('scrubbing (input event)', () => {
    test('activates preview, ghosts items, and repositions by the scrubbed time', () => {
        const el = makeItemEl();
        const item = { element: el, __x: 777 };
        const { deps, sliderEl, calls } = makeDeps({ activeItems: [item] });
        TimeSliderView.init(deps);

        sliderEl.value = '600'; // 10:00 AM
        sliderEl.dispatchEvent(new Event('input'));

        expect(calls.previewActive).toEqual([true]);
        expect(el.style.left).toBe('777px');
        expect(el.classList.contains('time-preview-ghost')).toBe(true);
        expect(calls.midnightUpdates.length).toBe(1);
    });

    test('position is clamped to baseWidth', () => {
        const el = makeItemEl();
        const item = { element: el, __x: 10 }; // below baseWidth (100)
        const { deps, sliderEl } = makeDeps({ activeItems: [item] });
        TimeSliderView.init(deps);

        sliderEl.value = '600';
        sliderEl.dispatchEvent(new Event('input'));

        expect(el.style.left).toBe('100px');
    });

    test('an item with no element is skipped without throwing', () => {
        const { deps, sliderEl } = makeDeps({ activeItems: [{ element: null }] });
        TimeSliderView.init(deps);
        expect(() => {
            sliderEl.value = '600';
            sliderEl.dispatchEvent(new Event('input'));
        }).not.toThrow();
    });
});

describe('release (change/pointerup/touchend/blur)', () => {
    // 2026-11-04 (Jeremy): a release no longer snaps back; the handle stays parked until returnToNow (the Now button).
    test('keeps the preview parked; returnToNow deactivates it and strips the ghost class', () => {
        const el = makeItemEl();
        const item = { element: el, __x: 777 };
        const { deps, sliderEl, calls } = makeDeps({ activeItems: [item] });
        TimeSliderView.init(deps);

        sliderEl.value = '600';
        sliderEl.dispatchEvent(new Event('input'));
        expect(el.classList.contains('time-preview-ghost')).toBe(true);

        sliderEl.dispatchEvent(new Event('change'));
        expect(calls.previewActive).toEqual([true]);
        expect(el.classList.contains('time-preview-ghost')).toBe(true);
        expect(sliderEl.value).toBe('600');
        expect(TimeSliderView.isParked()).toBe(true);

        TimeSliderView.returnToNow();
        expect(calls.previewActive).toEqual([true, false]);
        expect(el.classList.contains('time-preview-ghost')).toBe(false);
        expect(TimeSliderView.isParked()).toBe(false);
    });

    test('is idempotent across multiple release-style events', () => {
        const { deps, sliderEl, calls } = makeDeps();
        TimeSliderView.init(deps);
        sliderEl.dispatchEvent(new Event('change'));
        sliderEl.dispatchEvent(new Event('pointerup'));
        sliderEl.dispatchEvent(new Event('touchend'));
        sliderEl.dispatchEvent(new Event('blur'));
        expect(calls.previewActive.every((v) => v === false)).toBe(true);
    });
});

// Damage/routine-HP projection (2026-07-20, same session — "the preview
// also needs to show base damage and freezes"). One optional-collaborator
// group — omitted entirely by every test above, which must keep passing
// unchanged.
describe('damage/routine HP preview (optional collaborator group)', () => {
    // Pin "now" to 9:00 AM local (2026-10-26). These tests scrub to 11:00 PM and expect damage
    // to accrue between now and then; on the real clock after ~10:55 PM the preview
    // time is no longer in the future, so nothing is projected and two of them failed
    // (seen 2026-10-25 late evening). Fake timers also freeze Date / new Date().
    beforeEach(() => {
        jest.useFakeTimers({ now: new Date(new Date().setHours(9, 0, 0, 0)) });
    });
    afterEach(() => {
        jest.useRealTimers();
    });
    function makeDamageDeps(overrides = {}) {
        const baseElement = document.createElement('div');
        const baseHealthDisplayEl = document.createElement('span');
        const heroBaseZoneEl = document.createElement('div');
        document.body.append(baseElement, baseHealthDisplayEl, heroBaseZoneEl);

        const heroRenders = [];
        const routines = overrides.routines || [];
        const deps = {
            getBaseHealth: () => overrides.baseHealth != null ? overrides.baseHealth : 80,
            getLastRegenTickMs: () => null,
            baseElement,
            baseHealthDisplayEl,
            resolveBaseImage: (h) => `base_${h}.png`,
            getDefinedRoutines: () => routines,
            getRoutineIdForItem: overrides.getRoutineIdForItem || (() => null),
            renderHeroesAtBase: (routinesArg) => heroRenders.push(routinesArg),
            heroBaseZoneEl,
        };
        return { deps, baseElement, baseHealthDisplayEl, heroBaseZoneEl, heroRenders };
    }

    test('omitting the whole group is a silent no-op (existing tests keep passing)', () => {
        const { deps, sliderEl } = makeDeps();
        TimeSliderView.init(deps);
        expect(() => {
            sliderEl.value = '600';
            sliderEl.dispatchEvent(new Event('input'));
        }).not.toThrow();
    });

    test('scrubbing forward past an overdue item projects lower base health and ghosts the HUD', () => {
        const due = new Date(new Date().setHours(0, 1, 0, 0)); // overdue since just after midnight
        const item = { element: makeItemEl(), dueDateTime: due, __x: 300 };
        const { deps: baseDeps, sliderEl } = makeDeps({ activeItems: [item] });
        const { deps: dmgDeps, baseElement, baseHealthDisplayEl, heroBaseZoneEl } = makeDamageDeps({ baseHealth: 80 });
        const deps = { ...baseDeps, ...dmgDeps };
        TimeSliderView.init(deps);

        sliderEl.value = String(23 * 60); // 11:00 PM — many damage ticks would have fired
        sliderEl.dispatchEvent(new Event('input'));

        expect(Number(baseHealthDisplayEl.textContent)).toBeLessThan(80);
        expect(baseElement.style.backgroundImage).toContain('base_');
        expect(baseElement.classList.contains('time-preview-ghost')).toBe(true);
        expect(baseHealthDisplayEl.classList.contains('time-preview-ghost')).toBe(true);
        expect(heroBaseZoneEl.classList.contains('time-preview-ghost')).toBe(true);
    });

    test('returning to now restores the exact live base health and strips ghost classes', () => {
        const due = new Date(new Date().setHours(0, 1, 0, 0));
        const item = { element: makeItemEl(), dueDateTime: due, __x: 300 };
        const { deps: baseDeps, sliderEl } = makeDeps({ activeItems: [item] });
        const { deps: dmgDeps, baseElement, baseHealthDisplayEl } = makeDamageDeps({ baseHealth: 80 });
        const deps = { ...baseDeps, ...dmgDeps };
        TimeSliderView.init(deps);

        sliderEl.value = String(23 * 60);
        sliderEl.dispatchEvent(new Event('input'));
        sliderEl.dispatchEvent(new Event('change'));
        TimeSliderView.returnToNow(); // the Now button (release keeps the preview since 2026-11-04)

        expect(Number(baseHealthDisplayEl.textContent)).toBe(80);
        expect(baseElement.classList.contains('time-preview-ghost')).toBe(false);
        expect(baseHealthDisplayEl.classList.contains('time-preview-ghost')).toBe(false);
    });

    test('projects routine health for routine-owned overdue items, leaving other routines untouched', () => {
        const due = new Date(new Date().setHours(0, 1, 0, 0));
        const item = { element: makeItemEl(), dueDateTime: due, __x: 300, routineId: 'r1' };
        const routines = [{ id: 'r1', health: 90 }, { id: 'r2', health: 70 }];
        const { deps: baseDeps, sliderEl } = makeDeps({ activeItems: [item] });
        const { deps: dmgDeps, heroRenders } = makeDamageDeps({
            routines,
            getRoutineIdForItem: (i) => i.routineId || null,
        });
        const deps = { ...baseDeps, ...dmgDeps };
        TimeSliderView.init(deps);

        sliderEl.value = String(23 * 60);
        sliderEl.dispatchEvent(new Event('input'));

        const lastRender = heroRenders[heroRenders.length - 1];
        const r1 = lastRender.find((r) => r.id === 'r1');
        const r2 = lastRender.find((r) => r.id === 'r2');
        expect(r1.health).toBeLessThan(90);
        expect(r2.health).toBe(70); // untouched — no owning item overdue
        expect(routines.find((r) => r.id === 'r1').health).toBe(90); // real array never mutated
    });

    test('a KO\'d routine is never damaged further by the projection (matches items.js guard)', () => {
        const due = new Date(new Date().setHours(0, 1, 0, 0));
        const item = { element: makeItemEl(), dueDateTime: due, __x: 300, routineId: 'r1' };
        const routines = [{ id: 'r1', health: 0, koState: { koAt: Date.now() } }];
        const { deps: baseDeps, sliderEl } = makeDeps({ activeItems: [item] });
        const { deps: dmgDeps, heroRenders } = makeDamageDeps({
            routines,
            getRoutineIdForItem: (i) => i.routineId || null,
        });
        const deps = { ...baseDeps, ...dmgDeps };
        TimeSliderView.init(deps);

        sliderEl.value = String(23 * 60);
        sliderEl.dispatchEvent(new Event('input'));

        const lastRender = heroRenders[heroRenders.length - 1];
        expect(lastRender.find((r) => r.id === 'r1').health).toBe(0);
    });
});

// A fixed ordinary day for tests that assert MINUTES since midnight. The slider counts real elapsed minutes, so on a
// daylight-saving change day "today at 9:05" is 545 +/- 60 (the 2026-11-01 fall-back day made two of these fail). Mid-June
// never has a DST change anywhere, so the answer no longer depends on the day the suite runs (2026-11-01).
function atPinnedDay(hours, minutes = 0) {
    return new Date(2026, 5, 15, hours, minutes, 0, 0);
}

describe('TimeSliderView.syncHandle (live-tick hook)', () => {
    test('sets the slider value and label from a given time', () => {
        const { deps, sliderEl, labelEl } = makeDeps();
        TimeSliderView.init(deps);
        TimeSliderView.syncHandle(atPinnedDay(9, 5));
        expect(Number(sliderEl.value)).toBe(9 * 60 + 5);
        expect(labelEl.textContent).toBe('9:05 AM');
    });
});

describe('hero spotlight ghosting (2026-10-27)', () => {
    afterEach(() => { document.body.innerHTML = ''; });

    test('scrubbing marks #gameCanvas .time-previewing; returning to now clears it', () => {
        const canvas = document.createElement('div');
        canvas.id = 'gameCanvas';
        const hero = document.createElement('div');
        hero.id = 'heroSpotlight';
        hero.className = 'hero-spotlight active';
        canvas.appendChild(hero);
        document.body.appendChild(canvas);

        const { deps, sliderEl } = makeDeps();
        TimeSliderView.init(deps);

        sliderEl.value = '600';
        sliderEl.dispatchEvent(new Event('input'));
        expect(canvas.classList.contains('time-previewing')).toBe(true);

        // A hero re-render mid-scrub rewrites its own className; the canvas flag survives.
        hero.className = 'hero-spotlight hero-spotlight--normal hero-spotlight--atlas active';
        expect(canvas.classList.contains('time-previewing')).toBe(true);

        sliderEl.dispatchEvent(new Event('change'));
        expect(canvas.classList.contains('time-previewing')).toBe(true); // parked
        TimeSliderView.returnToNow();
        expect(canvas.classList.contains('time-previewing')).toBe(false);
    });
});

describe('scrub-coupled animation (2026-10-27)', () => {
    afterEach(() => { document.body.innerHTML = ''; delete global.CONFIG; });

    function fakeAnim({ duration = 1000, iterations = Infinity, delay = 0, currentTime = 0 } = {}) {
        return {
            playbackRate: 1,
            currentTime,
            effect: { getComputedTiming: () => ({ duration, iterations, delay }) },
        };
    }
    function mount(selectorParentId, cls, anims) {
        let parent = document.getElementById(selectorParentId);
        if (!parent) {
            parent = document.createElement('div');
            parent.id = selectorParentId;
            document.body.appendChild(parent);
        }
        const el = document.createElement('div');
        el.className = cls;
        el.getAnimations = () => anims;
        parent.appendChild(el);
        return el;
    }

    test('drag right steps loops forward, drag left in reverse, release resumes', () => {
        global.CONFIG = { SCRUB_ANIM_MS_PER_MINUTE: 10 };
        const walk = fakeAnim({ duration: 1000, currentTime: 100 });
        const hero = fakeAnim({ duration: 900, currentTime: 0 });
        const cloud = fakeAnim({ duration: 28000, currentTime: 5000 });
        const oneShot = fakeAnim({ duration: 900, iterations: 1, currentTime: 50 });
        mount('gameCanvas', 'enemy-sprite-sheet', [walk]);
        mount('heroSpotlight', 'hero-sprite-sheet', [hero, oneShot]);
        mount('graveyardScene', 'scene-clouds-drift', [cloud]);

        const { deps, sliderEl } = makeDeps();
        TimeSliderView.init(deps);
        TimeSliderView.syncHandle(atPinnedDay(10, 0)); // rest at 10:00, away from the ends
        const start = Number(sliderEl.value);
        expect(start).toBe(600);

        sliderEl.value = String(start + 30); // +30 min => +300 ms
        sliderEl.dispatchEvent(new Event('input'));
        expect(walk.playbackRate).toBe(0);
        expect(walk.currentTime).toBe(400);
        expect(hero.currentTime).toBe(300);
        expect(cloud.currentTime).toBe(5300);
        expect(oneShot.playbackRate).toBe(1); // finite one-shots untouched
        expect(oneShot.currentTime).toBe(50);

        sliderEl.value = String(start - 30); // -60 min => -600 ms, wraps
        sliderEl.dispatchEvent(new Event('input'));
        expect(walk.currentTime).toBe(800); // 400 - 600 = -200 -> 800
        expect(hero.currentTime).toBe(600); // 300 - 600 = -300 -> 600

        sliderEl.dispatchEvent(new Event('change'));
        // 2026-11-12 (Jeremy): releasing away from now HOLDS every looping animation until Now (it used to resume them).
        expect(walk.playbackRate).toBe(0);
        expect(hero.playbackRate).toBe(0);
        expect(cloud.playbackRate).toBe(0);
        expect(oneShot.playbackRate).toBe(1);

        TimeSliderView.returnToNow();
        expect(walk.playbackRate).toBe(1);
        expect(hero.playbackRate).toBe(1);
        expect(cloud.playbackRate).toBe(1);
    });
});

describe('everything on the canvas holds still while the slider is away from now (2026-11-12)', () => {
    afterEach(() => { document.body.innerHTML = ''; });

    function fakeAnim({ iterations = Infinity } = {}) {
        return {
            playbackRate: 1, currentTime: 0, playState: 'running',
            effect: { getComputedTiming: () => ({ duration: 1000, iterations, delay: 0 }) },
        };
    }
    // jsdom has no Element.getAnimations: hand #gameCanvas one that lists whatever is "running" in it right now.
    function mountCanvas(list) {
        const canvas = document.createElement('div');
        canvas.id = 'gameCanvas';
        canvas.getAnimations = jest.fn(() => list.slice());
        document.body.appendChild(canvas);
        return canvas;
    }

    test('a release away from now freezes every looping animation under the canvas (not just the scrub targets); one-shots finish; Now lets go', () => {
        const star = fakeAnim();           // scenery loop outside the scrub targets (stars, fog, glows, church idle, weather)
        const sprite = fakeAnim();
        const death = fakeAnim({ iterations: 1 }); // e.g. a zombie's death after a completion
        const canvas = mountCanvas([star, sprite, death]);
        const { deps, sliderEl } = makeDeps();
        TimeSliderView.init(deps);
        sliderEl.value = '600';
        sliderEl.dispatchEvent(new Event('input'));
        sliderEl.dispatchEvent(new Event('change'));
        expect(canvas.getAnimations).toHaveBeenCalledWith({ subtree: true });
        expect(star.playbackRate).toBe(0);
        expect(sprite.playbackRate).toBe(0);
        expect(death.playbackRate).toBe(1);
        expect(TimeSliderView.isAway()).toBe(true);

        TimeSliderView.returnToNow();
        expect(star.playbackRate).toBe(1);
        expect(sprite.playbackRate).toBe(1);
        expect(TimeSliderView.isAway()).toBe(false);
    });

    test('the tick hook freezes an animation that starts while away and lets go of everything once the slider is back on now', () => {
        const first = fakeAnim();
        const list = [first];
        mountCanvas(list);
        const { deps, sliderEl } = makeDeps();
        TimeSliderView.init(deps);
        sliderEl.value = '600';
        sliderEl.dispatchEvent(new Event('input'));
        sliderEl.dispatchEvent(new Event('change'));
        const late = fakeAnim(); // e.g. a new zombie sprite or a sky change while parked
        list.push(late);
        expect(late.playbackRate).toBe(1);
        TimeSliderView.holdAnimations();
        expect(late.playbackRate).toBe(0);
        // A finished / removed animation is forgotten rather than kept forever.
        late.playState = 'idle';
        TimeSliderView.holdAnimations();
        TimeSliderView.returnToNow();
        expect(first.playbackRate).toBe(1);
        TimeSliderView.holdAnimations(); // back on now: a no-op
        expect(first.playbackRate).toBe(1);
    });

    test('another day on screen counts as away: the tick hook holds the canvas still there too, and a release on that day keeps it held', () => {
        const loop = fakeAnim();
        mountCanvas([loop]);
        let offset = 2;
        const { deps, sliderEl } = makeDeps({ deps: { getViewedDayOffset: () => offset, getViewedDayStart: () => new Date(2026, 10, 14) } });
        TimeSliderView.init(deps);
        TimeSliderView.holdAnimations();
        expect(loop.playbackRate).toBe(0);
        sliderEl.dispatchEvent(new Event('change')); // releasing on another day does not hand it back
        expect(loop.playbackRate).toBe(0);
        offset = 0; // the pager is back on Today (and nothing is parked)
        TimeSliderView.holdAnimations();
        expect(loop.playbackRate).toBe(1);
    });

    test('the forecast TARGET pulse keeps running on a later day (2026-12-10, Jeremy: "it doesn\'t pulse")', () => {
        const ghost = document.createElement('div');
        ghost.className = 'forecast-target';
        const label = document.createElement('span');
        ghost.appendChild(label);
        const pulse = fakeAnim();
        pulse.effect.target = label;
        const loop = fakeAnim();
        mountCanvas([pulse, loop]).appendChild(ghost);
        const { deps } = makeDeps({ deps: { getViewedDayOffset: () => 2, getViewedDayStart: () => new Date(2026, 10, 14) } });
        TimeSliderView.init(deps);
        TimeSliderView.holdAnimations();
        expect(loop.playbackRate).toBe(0);
        expect(pulse.playbackRate).toBe(1);
        TimeSliderView.holdAnimations(); // every tick: still running
        expect(pulse.playbackRate).toBe(1);
    });

    test('live (not away): the tick hook touches nothing', () => {
        const loop = fakeAnim();
        const canvas = mountCanvas([loop]);
        const { deps } = makeDeps();
        TimeSliderView.init(deps);
        TimeSliderView.holdAnimations();
        expect(canvas.getAnimations).not.toHaveBeenCalled();
        expect(loop.playbackRate).toBe(1);
        expect(TimeSliderView.isAway()).toBe(false);
    });
});

describe('preview attackers get the red row (2026-10-27)', () => {
    afterEach(() => { document.body.innerHTML = ''; });

    function rowItem(dueHour, extra = {}) {
        const row = document.createElement('li');
        document.body.appendChild(row);
        return { element: makeItemEl(), listItemElement: row, dueDateTime: new Date(new Date().setHours(dueHour, 0, 0, 0)), ...extra };
    }

    test('rows whose zombie has reached the base at the previewed time turn red; returning to now clears', () => {
        const at11 = rowItem(11);
        const at15 = rowItem(15);
        const lurker = rowItem(11, { isNegative: true }); // non-threatening
        const live = rowItem(9, { isOverdue: true });
        live.listItemElement.classList.add('overdue-list-item');
        const { deps, sliderEl } = makeDeps({ activeItems: [at11, at15, lurker, live] });
        TimeSliderView.init(deps);
        TimeSliderView.syncHandle(new Date(new Date().setHours(10, 0, 0, 0)));

        sliderEl.value = String(12 * 60); // preview 12:00
        sliderEl.dispatchEvent(new Event('input'));
        expect(at11.listItemElement.classList.contains('preview-attack-list-item')).toBe(true);
        expect(at15.listItemElement.classList.contains('preview-attack-list-item')).toBe(false);
        expect(lurker.listItemElement.classList.contains('preview-attack-list-item')).toBe(false);
        expect(live.listItemElement.classList.contains('overdue-list-item')).toBe(true); // live red untouched

        sliderEl.value = String(16 * 60); // 16:00 — the 15:00 one arrives too
        sliderEl.dispatchEvent(new Event('input'));
        expect(at15.listItemElement.classList.contains('preview-attack-list-item')).toBe(true);

        sliderEl.value = String(10 * 60 + 30); // back to 10:30 — neither has arrived
        sliderEl.dispatchEvent(new Event('input'));
        expect(at11.listItemElement.classList.contains('preview-attack-list-item')).toBe(false);
        expect(at15.listItemElement.classList.contains('preview-attack-list-item')).toBe(false);

        sliderEl.value = String(20 * 60);
        sliderEl.dispatchEvent(new Event('input'));
        sliderEl.dispatchEvent(new Event('change'));
        TimeSliderView.returnToNow();
        expect(document.querySelectorAll('.preview-attack-list-item').length).toBe(0);
    });
});

describe('the "Preview only" note (2026-11-13)', () => {
    test('shows while the slider is away from now, hides again on Now', () => {
        const nowBtn = document.createElement('button');
        const note = document.createElement('div');
        note.id = 'timeSliderNote';
        note.hidden = true;
        document.body.appendChild(note);
        const { deps, sliderEl } = makeDeps({ deps: { nowButtonEl: nowBtn } });
        TimeSliderView.init(deps);
        expect(note.hidden).toBe(true);
        sliderEl.value = '600';
        sliderEl.dispatchEvent(new Event('input'));
        sliderEl.dispatchEvent(new Event('change'));
        expect(note.hidden).toBe(false);
        TimeSliderView.returnToNow();
        nowBtn.click();
        expect(TimeSliderView.isParked()).toBe(false);
        expect(note.hidden).toBe(true);
    });
});
