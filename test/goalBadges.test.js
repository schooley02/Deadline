/**
 * @jest-environment jsdom
 */
/**
 * Goal badges (Build B2, 2026-11-05; docs/GOALS_PLAN.md "Screens"): a task that counts toward a goal wears the goal's name on its agenda
 * row and in its details popup; tapping the badge opens the goal card. Pure model + DOM in js/ui/goalsPane.js; source-level checks for the seams.
 */
const fs = require('fs');
const path = require('path');
global.CONFIG = require('../js/config.js');
global.Goals = require('../js/goals.js');
global.Theme = require('../js/theme.js');
const GoalsPane = require('../js/ui/goalsPane.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const goals = [{ id: 4, name: 'Launch the site' }, { id: 5, name: 'Run <fast>' }];

function row(id) {
    const li = document.createElement('li');
    li.innerHTML = `<div class="item-info"><div class="details-wrap"><span class="item-details">Due: soon</span></div></div>`;
    document.body.appendChild(li);
    return li;
}

describe('badgeFor', () => {
    test('is the goal when the task is linked to an active goal, else null', () => {
        expect(GoalsPane.badgeFor({ goalId: 4 }, goals)).toMatchObject({ goalId: 4, name: 'Launch the site', extra: 0 });
        expect(GoalsPane.badgeFor({ goalId: '4' }, goals)).toMatchObject({ goalId: 4, name: 'Launch the site' });
        expect(GoalsPane.badgeFor({ goalId: 9 }, goals)).toBeNull();
        expect(GoalsPane.badgeFor({ goalId: null }, goals)).toBeNull();
        expect(GoalsPane.badgeFor({}, goals)).toBeNull();
        expect(GoalsPane.badgeFor(null, goals)).toBeNull();
    });
});

describe('badgeSignature', () => {
    test('changes when a link, a goal name or the set of items changes, and only then', () => {
        const a = [{ id: 1, goalId: 4 }, { id: 2 }];
        const sig = GoalsPane.badgeSignature(a, goals);
        expect(GoalsPane.badgeSignature([{ id: 1, goalId: 4 }, { id: 2 }], goals)).toBe(sig);
        expect(GoalsPane.badgeSignature([{ id: 1, goalId: 5 }, { id: 2 }], goals)).not.toBe(sig);
        expect(GoalsPane.badgeSignature(a, [{ id: 4, name: 'Renamed' }, goals[1]])).not.toBe(sig);
        expect(GoalsPane.badgeSignature([{ id: 1, goalId: 4 }], goals)).not.toBe(sig);
    });
});

describe('badgeHtml', () => {
    test('escapes the goal name and carries the goal id', () => {
        const html = GoalsPane.badgeHtml({ goalId: 5, name: 'Run <fast>' });
        expect(html).toContain('data-goal-id="5"');
        expect(html).toContain('Run &lt;fast&gt;');
        expect(html).not.toContain('<fast>');
        expect(html).toContain('class="goal-badge"');
    });
});

describe('applyBadges', () => {
    beforeEach(() => { document.body.innerHTML = ''; });

    test('puts a badge beside the due line of each linked row, removes it when the link goes, never doubles it', () => {
        const li = row();
        const item = { id: 1, goalId: 4, listItemElement: li };
        const opened = [];
        GoalsPane.applyBadges([item], goals, (id) => opened.push(id));
        GoalsPane.applyBadges([item], goals, (id) => opened.push(id));
        expect(li.querySelectorAll('.goal-badge')).toHaveLength(1);
        expect(li.querySelector('.goal-badge').textContent).toBe('Launch the site');
        item.goalId = null;
        GoalsPane.applyBadges([item], goals, () => {});
        expect(li.querySelectorAll('.goal-badge')).toHaveLength(0);
    });

    test('a changed goal name updates the badge text in place', () => {
        const li = row();
        const item = { id: 1, goalId: 4, listItemElement: li };
        GoalsPane.applyBadges([item], goals, () => {});
        GoalsPane.applyBadges([item], [{ id: 4, name: 'Renamed' }], () => {});
        expect(li.querySelectorAll('.goal-badge')).toHaveLength(1);
        expect(li.querySelector('.goal-badge').textContent).toBe('Renamed');
    });

    test('tapping a badge opens that goal and does not reach the row or the document', () => {
        const li = row();
        const item = { id: 1, goalId: 5, listItemElement: li };
        const opened = [];
        const rowTap = jest.fn();
        li.addEventListener('click', rowTap);
        GoalsPane.applyBadges([item], goals, (id) => opened.push(id));
        li.querySelector('.goal-badge').click();
        expect(opened).toEqual(['5']);
        expect(rowTap).not.toHaveBeenCalled();
    });

    test('an item with no row yet is skipped without throwing', () => {
        expect(() => GoalsPane.applyBadges([{ id: 3, goalId: 4 }, { id: 4, goalId: 4, listItemElement: null }], goals, () => {})).not.toThrow();
    });
});

describe('seams (source level)', () => {
    test('script.js refreshes the badges from renderGoals only when the signature changes', () => {
        const src = read('script.js');
        expect(src).toContain('GoalsPane.applyBadges(');
        expect(src).toContain('GoalsPane.badgeSignature(');
    });
    test('the details popup shows the goal line through deps and opens the card on a tap', () => {
        const popups = read('js/ui/popups.js');
        expect(popups).toContain('deps.goalBadgeHtml');
        expect(popups).toContain('deps.onOpenGoal');
        const src = read('script.js');
        expect(src).toMatch(/goalBadgeHtml: /);
        expect(src).toMatch(/onOpenGoal: \(goalId\) => GoalCard\.open\(goalId, goalCardDeps\(\)\)/);
    });
});

describe('goalsForItem: habits and routines (2026-12-17)', () => {
    const active = [
        { id: 1, name: 'Get fit', targets: [{ type: 'linked', habitDefIds: [5], routineIds: [] }] },
        { id: 2, name: 'Morning', targets: [{ type: 'number' }, { type: 'linked', habitDefIds: [], routineIds: [9] }] },
        { id: 3, name: 'Read', targets: [{ type: 'linked', habitDefIds: [6], routineIds: [9] }] },
    ];
    test('a Build Habit shows the goals whose linked target holds its definition', () => {
        expect(GoalsPane.goalsForItem({ type: 'habit', definitionId: 5 }, active, null).map(g => g.goalId)).toEqual([1]);
    });
    test('an item inside a linked routine shows that routine\'s goals; habit and routine can both match', () => {
        expect(GoalsPane.goalsForItem({ type: 'habit', definitionId: 6 }, active, 9).map(g => g.goalId)).toEqual([2, 3]);
        expect(GoalsPane.goalsForItem({ type: 'task', definitionId: 4 }, active, 9).map(g => g.goalId)).toEqual([2, 3]);
    });
    test('a task is not matched by a habit id, and a one-off with no link has no badge', () => {
        expect(GoalsPane.goalsForItem({ type: 'task', definitionId: 5 }, active, null)).toEqual([]);
        expect(GoalsPane.badgeFor({ type: 'habit', definitionId: 77 }, active, null)).toBeNull();
    });
    test('the row badge shows the first goal plus +N; the popup lists every goal', () => {
        const b = GoalsPane.badgeFor({ type: 'habit', definitionId: 6 }, active, 9);
        expect(b).toMatchObject({ goalId: 2, name: 'Morning', extra: 1 });
        expect(GoalsPane.badgeHtml(b)).toContain('Morning +1');
        const all = GoalsPane.badgesHtml(b);
        expect((all.match(/class="goal-badge"/g) || []).length).toBe(2);
    });
    test('the signature moves when a routine link appears', () => {
        const item = [{ id: 1, type: 'habit', definitionId: 6 }];
        expect(GoalsPane.badgeSignature(item, active, () => 9)).not.toBe(GoalsPane.badgeSignature(item, active, () => null));
    });
});
