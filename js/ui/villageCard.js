/**
 * VillageCard -- the building card (V7 W2 village, Build 2, 2026-10-30; plan docs/WORLD_FEEDBACK_PLAN.md
 * "Village tiers + building cards"). Tapping a village building opens it through `Modal`, like the level panel.
 *
 * Shows: the sprite at 3x/2x when that fits, else fitted to the column height (3x for the 128px canvases, 2x for the Clock tower), the building's name, five tier STARS (filled = earned, in the header),
 * a progress bar "N / M <unit> to earn star <n+1>" ("Fully rebuilt" at T5), the flavour lines that never
 * drive a tier (school = attendance streak, water tower = comeback days), then "What we measure" and "Why it helps" (KINDS[kind].measures / .why). Two empty states: the gym with no bad
 * habit to resist, the school with no routine.
 *
 * PURE / DOM split like the other UI modules: `buildModel` and `cardHtml` are pure and unit-tested
 * (test/villageCard.test.js); `open` is DOM and live-checked. Global read at call time: Modal.
 *
 * buildModel(ctx): ctx = {
 *   kind,           'nights' | 'slain' | 'punctuality' | 'habits' | 'lurkers' | 'defense' | 'heroes' | 'bestdays' | 'goals' (the Lab, see LAB below)
 *   progress,       VillageProgress.compute(...)[kind] -> { tier, value, prevAt, nextAt, toNext, maxed, fraction }
 *   extras?,        VillageProgress.extras(...) -> { attendanceStreak, comebackDays, perfectPlans }  (the school no longer shows the streak)
 *   reportRows?,    Heroes.reportRows(...) -> one row per routine for the High school's report card
 *   hasBadHabit?,   true when at least one active (non-archived) negative habit exists (gym empty state)
 *   hasRoutine?,    true when at least one routine exists (school empty state)
 *   reward?,        the Clock tower's "Your reward" block: PushbackHelp.rewardModel(...) -> { current, next, maxed } (Build C)
 *   nextDrop?,      the item the NEXT star pays (village tier drops, 2026-11-03): { star, label } from VillageDrops.nextDrop + .label,
 *                   or null/absent. Shown as a "Next item" line under the progress bar; at the top star the card says all item rewards
 *                   are earned.
 *   perPerson?,     the Lab only: credit per person (CONFIG.GOAL_CREDIT.perPerson, default 10). The Lab's counter is in tenths of a person.
 *   hasGoal?,       the Lab only: false when the player has no active goal (Lab empty state)
 *   onOpenGoals?,   the Lab only: () => void. Given, the card shows a "View Goals" button that closes the card and calls it.
 *   spriteUrl?, spriteW?, spriteH?, spriteFlip?   the building's current sprite (mirrored like the scene when spriteFlip)
 * }
 */
const VillageCard = (() => {
    const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, c => ESC[c]);
    }

    const MAX_TIER = 5;

    // One entry per building kind: its name, one line on what it measures, and the unit used in the bar.
    const KINDS = {
        nights: {
            name: 'Broadcast tower', unit: 'nights',
            measures: 'Nights survived. Each midnight you make it through, the tower broadcasts: "We are still here."',
            why: 'Staying in the game is what counts. A long run of ordinary nights beats one heroic day, and every night is proof that you can keep showing up.',
        },
        slain: { // Command Post (the Armory until 2026-11-09; the kind id stays `slain`, it is a saved key). docs/COMMAND_POST_PLAN.md
            name: 'Command Post', unit: 'priorities',
            measures: 'Priority tasks you finished, up to three a day. Pick the three that matter most, then take them down. Finishing more than three still pays the points; the extras just don\u2019t count here. A sub-task covered by a Priority parent counts with the parent, not on its own.',
            why: 'Busy is not the same as winning. Three real targets a day, taken out, moves the line further than a dozen small kills. Decide in the morning, finish by night, and the day was yours whatever else happened.',
        },
        punctuality: {
            name: 'Clock tower', unit: 'on time',
            measures: 'Things you completed before their due time. Finishing late still counts as done, just not here. A task you pushed back inside its last 4 hours doesn\u2019t count here either; rescheduling while it\u2019s still more than 4 hours away is planning ahead, and still counts. Fixing the time within 10 minutes of creating a task doesn\u2019t count against you.',
            why: 'Done on time beats done late: it keeps the base safe and builds trust in your own schedule. Getting ahead of the clock, not just across the line, is what lowers stress.',
        },
        habits: {
            name: 'Hospital', unit: 'habits built',
            measures: 'Build Habits done: every habit you are building, checked off in its window. Habits you are breaking count at the Gym.',
            why: 'Habits grow through repetition. Every check-in is one more rep, and a long unbroken run of reps is how a habit starts to feel automatic instead of like effort.',
        },
        lurkers: {
            name: 'Gym', unit: 'clean days',
            measures: 'Days you had a Break Habit due and did not slip. Days with nothing to resist do not count.',
            why: 'Resisting something you are trying to quit is a skill that gets stronger with practice. Counting clean days shows how often you win the fight, not how rarely you lose it.',
        },
        defense: {
            name: 'Police station', unit: 'nights',
            measures: 'Nights the church ended the day at 50% health or better, after a day you defended.',
            why: 'A healthy base means you are not letting deadlines pile up. Protect and serve your future self: ending each day strong keeps you out of the hole, where catching up costs the most. A little damage is fine: pushing just past your limit is how you grow.',
        },
        heroes: {
            name: 'High school', unit: 'stars',
            measures: 'Hero stars banked: each night, every routine banks its star rating. Better routines, and more of them, fill the school faster.',
            why: "This game puts your routines to the test. If your routines aren't making the grade, you need to study why, learn new methods, and test them again to advance.",
        },
        bestdays: {
            name: 'Water tower', unit: 'planned days',
            measures: 'Days you planned ahead: all three priorities were set before the day began, and you finished at least two of them.',
            why: 'Planning is a skill, and it pays off. A day you planned before it began is a day you chose, not one that chose you. Set your three priorities ahead of time and finish at least two to bank a day here. Finish all three and it also counts as a Perfect plan, shown on this card but never worth extra stars.',
        },
    };

    // The Lab (kind `goals`). Card added 2026-11-26 (Jeremy: "I want the user to be able to preview the artwork for the building when they tap it like the
    // other buildings ... hide the current goal window behind a button in the building window? like a View Goals button"). Until then a tap on the Lab
    // opened the Goals window directly. It is NOT in KINDS on purpose: KINDS is the list the village panel walks for its eight whole-number buildings
    // (the panel builds the Lab's row itself), and the Lab's counter is in tenths of a person (`perPerson`). `action` is the card's button: shown only
    // when the card is given its handler.
    const LAB = {
        name: 'Lab', unit: 'people cured',
        measures: 'People cured this run. Every goal you keep pays toward the count. A repeating goal pays on the night you reach its target, once for each day, week or month. A one-time goal pays each time it climbs a stage, and pays more the longer it has been open. A period you miss pays nothing.',
        why: 'Getting through the night is not the same as getting somewhere. Goals are the long work that changes things, and they pay the most when you keep at them for weeks. Every star here is proof that you stayed on course, not that you had one big day.',
        action: { text: 'View Goals', action: 'open-goals', handler: 'onOpenGoals' },
    };

    // The words in an empty line that become a text-link button when the card is given a handler for it (2026-11-04,
    // Jeremy): the Gym's "Break Habit" opens the Add Habit form with Break Habit picked.
    const EMPTY_LINKS = {
        lurkers: { text: 'Break Habit', action: 'add-break-habit', handler: 'onAddBreakHabit' },
    };

    const EMPTY_TEXT = {
        lurkers: 'Add a Break Habit to start rebuilding.',
        heroes: 'Start a routine to open the school.',
        slain: 'Tick Priority on a task to start building.',
        goals: 'Set your first goal to start curing people.',
    };

    function count(n) { return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; }

    function plural(n, one, many) { return n === 1 ? one : many; }

    /** The five pips: done (below the current tier), current, or locked (above it). */
    function pipsFor(tier) {
        const t = Math.min(MAX_TIER, Math.max(1, Math.round(tier) || 1));
        const out = [];
        for (let n = 1; n <= MAX_TIER; n++) {
            out.push({ n, state: n < t ? 'done' : (n === t ? 'current' : 'locked') });
        }
        return out;
    }

    // Two-column card (art left, text right). Whole-number scales keep the pixels perfectly even, so the sprite uses 3x
    // (then 2x) when that fits the art column: 3x for the 128px-tall canvases, 2x for the 112x208 Clock tower (416px tall;
    // MAX_ART_H was 400 until 2026-11-24, when the tower was fitted at a non-whole scale). A canvas too tall even for 2x is
    // fitted to the column height (FIT_H): a non-whole scale that image-rendering: pixelated keeps crisp (some pixels come
    // out a hair wider than others).
    // 2026-11-26 (Jeremy, on the Lab's card: "can you make the artwork bigger"): the limits went from 384x416 to 480x480, so the three 160x160 squares
    // (Lab, Command Post, Police station) show at 3x (480px) like the 128px canvases, not 2x (320px). Every other shipped canvas keeps its scale. A sprite
    // shown wider than WIDE_ART_W gets the wider card (`.village-card--wide`, css/villageCard.css) so the text column keeps its width.
    const MAX_ART_W = 480;
    const MAX_ART_H = 480;
    const FIT_H = 384;
    const WIDE_ART_W = 384;
    // The sprite also carries its full shown height as --vc-h: on a short screen the CSS shows it at min(--vc-h, the card's inner height). Before 2026-11-26
    // the short-screen rule only set a max-height, which left the art at its 1x file size on a phone.
    function spriteScale(w, h) {
        for (let k = 3; k >= 2; k--) {
            if (w * k <= MAX_ART_W && h * k <= MAX_ART_H) return k;
        }
        if (!(w > 0) || !(h > 0)) return 1;
        return Math.round(Math.min(FIT_H / h, MAX_ART_W / w) * 100) / 100;
    }

    function buildModel(ctx) {
        const c = ctx || {};
        const isLab = c.kind === 'goals';
        const meta = isLab ? LAB : (KINDS[c.kind] || { name: 'Building', measures: '', why: '', unit: '' });
        const p = c.progress || {};
        const tier = Math.min(MAX_TIER, Math.max(1, Math.round(p.tier) || 1));
        const value = count(p.value);
        const maxed = !!p.maxed || tier >= MAX_TIER;
        const nextAt = (!maxed && Number.isFinite(p.nextAt)) ? p.nextAt : null;
        const fraction = maxed ? 1 : Math.min(1, Math.max(0, Number.isFinite(p.fraction) ? p.fraction : 0));

        // The Lab counts in tenths of a person: shown as people, to one decimal place (4 -> "0.4", 10 -> "1").
        const per = (isLab && Number.isFinite(c.perPerson) && c.perPerson > 0) ? c.perPerson : (isLab ? 10 : 1);
        const shown = (v) => (isLab ? String(Math.round((v / per) * 10) / 10) : String(v));
        let barText;
        if (maxed) barText = 'Fully rebuilt';
        else if (nextAt === null) barText = shown(value) + ' ' + meta.unit;
        else barText = shown(value) + ' / ' + shown(nextAt) + ' ' + meta.unit + ' to earn star ' + (tier + 1);

        const lines = [];
        const ex = c.extras || {};
        if (c.kind === 'bestdays') {
            const perfect = count(ex.perfectPlans);
            if (perfect > 0) lines.push('Perfect plans this run: ' + perfect + '. Every priority set ahead and finished. They never add stars.');
            const back = count(ex.comebackDays);
            if (back > 0) lines.push('Comeback days this run: ' + back + '. A clean day right after a rough one.');
        }

        let empty = null;
        if (c.kind === 'lurkers' && c.hasBadHabit === false) empty = EMPTY_TEXT.lurkers;
        const link = empty && EMPTY_LINKS[c.kind];
        const emptyLink = (link && typeof c[link.handler] === 'function') ? { text: link.text, action: link.action } : null;
        if (c.kind === 'heroes' && c.hasRoutine === false) empty = EMPTY_TEXT.heroes;
        if (c.kind === 'slain' && value === 0) empty = EMPTY_TEXT.slain; // Command Post: nothing counted yet (no link: the Priority box lives in the task forms)
        if (isLab && c.hasGoal === false) empty = EMPTY_TEXT.goals; // Lab: no active goal (the "View Goals" button below is the way in)
        const action = (meta.action && typeof c[meta.action.handler] === 'function') ? { text: meta.action.text, action: meta.action.action } : null;

        return {
            kind: c.kind,
            name: meta.name,
            measures: meta.measures,
            nextItem: (!maxed && c.nextDrop && Number.isFinite(c.nextDrop.star) && typeof c.nextDrop.label === 'string' && c.nextDrop.label)
                ? { star: Math.round(c.nextDrop.star), label: c.nextDrop.label } : null,
            reward: (c.kind === 'punctuality' && c.reward && typeof c.reward.current === 'string') ? {
                current: c.reward.current, next: c.reward.next || null, maxed: !!c.reward.maxed,
                credit: typeof c.reward.credit === 'string' ? c.reward.credit : '',
            } : null,
            why: meta.why || '',
            unit: meta.unit,
            tier,
            maxed,
            value,
            nextAt,
            toNext: maxed ? 0 : count(p.toNext),
            fraction,
            pips: pipsFor(tier),
            barText,
            lines,
            reportRows: (c.kind === 'heroes' && Array.isArray(c.reportRows)) ? c.reportRows : [],
            empty,
            emptyLink,
            action,
            spriteUrl: c.spriteUrl || null,
            spriteW: count(c.spriteW),
            spriteH: count(c.spriteH),
            spriteScale: spriteScale(count(c.spriteW), count(c.spriteH)),
            spriteFlip: !!c.spriteFlip,
        };
    }

    // Tier as five stars (2026-10-30, Jeremy): filled = earned (the current tier counts), empty = still to earn. One
    // shared builder: the card header, the village panel rows. `size` is the star's px width/height.
    const STAR_PATH = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z';
    function starsHtml(tier, size) {
        const t = Math.min(MAX_TIER, Math.max(1, Math.round(tier) || 1));
        const px = Number.isFinite(size) && size > 0 ? size : 18;
        let out = '';
        for (let n = 1; n <= MAX_TIER; n++) {
            out += `<svg class="vc-star${n <= t ? ' vc-star--on' : ''}" viewBox="0 0 24 24" width="${px}" height="${px}" aria-hidden="true" focusable="false"><path d="${STAR_PATH}"/></svg>`;
        }
        return `<span class="vc-stars" role="img" aria-label="Tier ${t} of ${MAX_TIER}" title="Tier ${t} of ${MAX_TIER}">${out}</span>`;
    }

    function cardHtml(model) {
        const m = model;
        const pct = Math.round(m.fraction * 100);
        const sprite = m.spriteUrl
            ? `<img class="vc-sprite" src="${esc(m.spriteUrl)}" alt="" draggable="false"${(m.spriteW || m.spriteFlip) ? ` style="${m.spriteW ? `width:${Math.round(m.spriteW * m.spriteScale)}px;` : ''}${m.spriteH ? `--vc-h:${Math.round(m.spriteH * m.spriteScale)}px;` : ''}${m.spriteFlip ? 'transform:scaleX(-1);' : ''}"` : ''}>`
            : '';
        // Clock tower only (Build C): the free pushbacks the current star gives and what the next star adds.
        const rewardHtml = m.reward
            ? `<p class="vc-label">Your reward</p><p class="vc-reward">Free pushbacks: ${esc(m.reward.current)}.</p>` +
              (m.reward.next ? `<p class="vc-reward vc-reward--next">${esc(m.reward.next)}.</p>`
                  : (m.reward.maxed ? '<p class="vc-reward vc-reward--next">Top star: nothing more to earn here.</p>' : '')) +
              (m.reward.credit ? `<p class="vc-reward">${esc(m.reward.credit)}</p>` : '')
            : '';
        // Village tier drops: the item the next star pays (always a fixed item), or a done line once every star is earned.
        const nextItemHtml = m.nextItem
            ? `<p class="vc-next-item"><span class="vc-next-item-label">Next item</span> Star ${m.nextItem.star}: ${esc(m.nextItem.label)}</p>`
            : (m.maxed ? '<p class="vc-next-item vc-next-item--done">All item rewards earned.</p>' : '');
        // An empty line's link words become a button (data-action, handled in open()); the rest stays escaped text.
        let emptyInner = m.empty ? esc(m.empty) : '';
        if (m.empty && m.emptyLink && m.empty.indexOf(m.emptyLink.text) >= 0) {
            const at = m.empty.indexOf(m.emptyLink.text);
            emptyInner = esc(m.empty.slice(0, at)) +
                `<button type="button" class="vc-text-link" data-action="${esc(m.emptyLink.action)}">${esc(m.emptyLink.text)}</button>` +
                esc(m.empty.slice(at + m.emptyLink.text.length));
        }
        const emptyHtml = m.empty ? `<p class="vc-empty">${emptyInner}</p>` : '';
        const linesHtml = m.lines.map(l => `<p class="vc-line">${esc(l)}</p>`).join('');
        // The card's own button (the Lab's "View Goals"): above the long text, so it is on screen without scrolling on a short phone.
        const actionHtml = m.action
            ? `<div class="vc-actions"><button type="button" class="primary-button vc-action" data-action="${esc(m.action.action)}">${esc(m.action.text)}</button></div>`
            : '';
        // High school report card (HeroesView loads before this module; tests without it simply skip the card).
        const reportHtml = (m.reportRows && m.reportRows.length && typeof HeroesView !== 'undefined' && HeroesView.reportCardHtml)
            ? HeroesView.reportCardHtml(m.reportRows) : '';
        return `
            <div class="modal-overlay village-card-overlay">
                <div class="modal-content village-card${(m.spriteUrl && m.spriteW * m.spriteScale > WIDE_ART_W) ? ' village-card--wide' : ''}" role="dialog" aria-label="${esc(m.name)}, tier ${m.tier}">
                    <div class="vc-body">
                        <div class="vc-art">${sprite}</div>
                        <div class="vc-info">
                            <div class="vc-head">
                                <h3>${esc(m.name)}</h3>
                                ${starsHtml(m.tier, 18)}
                            </div>
                            <div class="vc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span class="vc-fill" style="width:${pct}%"></span></div>
                            <p class="vc-bar-text${m.maxed ? ' vc-bar-text--maxed' : ''}">${esc(m.barText)}</p>
                            ${nextItemHtml}
                            ${emptyHtml}${linesHtml}
                            ${actionHtml}
                            ${reportHtml}
                            ${m.measures ? `<p class="vc-label">What we measure</p><p class="vc-measures">${esc(m.measures)}</p>` : ''}
                            ${rewardHtml}
                            ${m.why ? `<p class="vc-label">Why it helps</p><p class="vc-why">${esc(m.why)}</p>` : ''}
                        </div>
                    </div>
                    <button type="button" class="modal-close-x" data-action="close" aria-label="Close">
                        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path d="M2 2 L10 10 M10 2 L2 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                    </button>
                </div>
            </div>`;
    }

    /**
     * ctx: buildModel's ctx. Opens the card (one at a time). Whatever tap opens it MUST stopPropagation, or
     * Modal's document click handler closes the card in the same click. Closing: the small corner x, a tap on the
     * backdrop (Modal's document handler removes the overlay when the click lands on it), or Esc.
     */
    function open(ctx) {
        const model = buildModel(ctx);
        const overlay = Modal.open(cardHtml(model), { dedupeSelector: '.village-card-overlay' });
        if (!overlay) return;
        overlay.addEventListener('click', (e) => {
            const btn = e.target.closest ? e.target.closest('[data-action]') : null;
            if (!btn) return;
            e.stopPropagation();
            if (btn.dataset.action === 'close') overlay.remove();
            // "Break Habit" link on the Gym's empty line: close the card, then open the Add Habit form with
            // Break Habit picked (script.js openAddHabitForm). The click is already stopped above, so Modal's
            // outside-click dismiss can't close the new form.
            if (btn.dataset.action === 'add-break-habit' && typeof ctx.onAddBreakHabit === 'function') {
                overlay.remove();
                ctx.onAddBreakHabit();
            }
            // "View Goals" on the Lab's card: close the card, then open the Goals window (script.js). Same stopped click as above.
            if (btn.dataset.action === 'open-goals' && typeof ctx.onOpenGoals === 'function') {
                overlay.remove();
                ctx.onOpenGoals();
            }
        });
    }

    return { KINDS, LAB, MAX_TIER, EMPTY_TEXT, EMPTY_LINKS, pipsFor, starsHtml, spriteScale, buildModel, cardHtml, open };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = VillageCard;
}
