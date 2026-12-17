/**
 * Finished goals can be edited (2026-12-17): Goals.editRecord / removeRecord, FinishedGoalForm.validate / html, the Edit button in the
 * Goals window roster, and the wiring. Habit goal badges (goalsForItem) live in test/goalBadges.test.js.
 */
global.CONFIG = require('../js/config.js');
const Goals = require('../js/goals.js');
const FinishedGoalForm = require('../js/ui/finishedGoalForm.js');
const GoalsPane = require('../js/ui/goalsPane.js');

const goals = () => ({ active: [], done: [
    { id: 7, name: 'Run 5k', kind: 'milestone', reward: 'New shoes', claimed: true, finishedAt: 1 },
    { id: 8, name: 'Read daily', kind: 'recurring', reward: '', claimed: false, finishedAt: 2 },
] });

describe('Goals.editRecord', () => {
    test('changes the name and reward of one record, leaves the rest', () => {
        const g = goals();
        const next = Goals.editRecord(g, '7', { name: 'Run 10k', reward: 'Massage' });
        expect(next.done[0]).toMatchObject({ id: 7, name: 'Run 10k', reward: 'Massage', kind: 'milestone', finishedAt: 1 });
        expect(next.done[1]).toBe(g.done[1]);
    });
    test('clearing the reward clears Claimed; an unchanged reward keeps it', () => {
        expect(Goals.editRecord(goals(), 7, { name: 'Run 5k', reward: '' }).done[0].claimed).toBe(false);
        expect(Goals.editRecord(goals(), 7, { name: 'Run 10k', reward: 'New shoes' }).done[0].claimed).toBe(true);
    });
    test('same goals object when nothing changes, the name is empty or the id is unknown', () => {
        const g = goals();
        expect(Goals.editRecord(g, 7, { name: 'Run 5k', reward: 'New shoes' })).toBe(g);
        expect(Goals.editRecord(g, 7, { name: '   ', reward: 'x' })).toBe(g);
        expect(Goals.editRecord(g, 99, { name: 'x', reward: 'y' })).toBe(g);
    });
});

describe('Goals.removeRecord', () => {
    test('removes one record by id (string or number)', () => {
        expect(Goals.removeRecord(goals(), '8').done.map(r => r.id)).toEqual([7]);
    });
    test('same object for an unknown id', () => {
        const g = goals();
        expect(Goals.removeRecord(g, 99)).toBe(g);
    });
});

describe('FinishedGoalForm', () => {
    test('validate: name required, trimmed; reward optional', () => {
        expect(FinishedGoalForm.validate('  ', 'x')).toMatchObject({ ok: false, field: 'fgName' });
        expect(FinishedGoalForm.validate(' Run ', ' Treat ')).toEqual({ ok: true, fields: { name: 'Run', reward: 'Treat' } });
        expect(FinishedGoalForm.validate('Run', null).fields.reward).toBe('');
    });
    test('html escapes the record text and offers Save, Delete and Cancel', () => {
        const h = FinishedGoalForm.html({ name: 'A <b>"x"</b>', reward: "it's" });
        expect(h).not.toContain('<b>');
        expect(h).toContain('&lt;b&gt;');
        ['save', 'delete', 'cancel'].forEach(a => expect(h).toContain(`data-action="${a}"`));
    });
});

describe('Goals window roster', () => {
    test('each finished row carries an Edit button with its record id', () => {
        // rosterHtml is internal; the exported rosterRows feeds it and the source holds the markup
        const fs = require('fs'), path = require('path');
        const src = fs.readFileSync(path.join(__dirname, '..', 'js/ui/goalsPane.js'), 'utf8');
        expect(src).toContain('data-action="edit-record"');
        expect(src).toContain('d.onEditRecord(edit.dataset.record)');
        expect(GoalsPane.rosterRows(goals().done)[0].id).toBe(7);
    });
});

describe('wiring (source text; script.js is never loaded by Jest)', () => {
    const fs = require('fs'), path = require('path');
    const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
    test('script.js opens the form and saves through State; the file is loaded and cached', () => {
        const s = read('script.js');
        expect(s).toContain('onEditRecord: (recordId)');
        expect(s).toContain('State.editFinishedGoal(recordId, fields)');
        expect(s).toContain('State.deleteFinishedGoal(recordId)');
        expect(read('index.html')).toContain('js/ui/finishedGoalForm.js');
        expect(read('sw.js')).toContain("'js/ui/finishedGoalForm.js'");
    });
    test('habit badges: script.js looks up the owning routine for the badge', () => {
        const s = read('script.js');
        expect(s).toContain('function goalRoutineIdOf(item)');
        expect(s).toContain('GoalsPane.badgeSignature(items, active, goalRoutineIdOf)');
    });
});
