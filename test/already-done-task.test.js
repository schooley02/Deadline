/**
 * @jest-environment jsdom
 */
/**
 * Already done (2026-12-10, Jeremy): a task that got finished before it was added (a client call). The Add Task form's
 * "Already done" box adds it due today (Anytime, so on time), completes it at once and sets its Time Logged.
 */
const fs = require('fs');
const path = require('path');
const Forms = require('../js/ui/forms.js');

function mount() {
    global.Modal = { closeModal: jest.fn() };
    document.body.innerHTML = `<div id="taskFormModal">${Forms.createTaskFormHtml()}</div>`;
    const calls = [];
    const deps = {
        createTaskItemData: jest.fn((name, category, hp, dueDate, dueTime, parentId, start, anytime) =>
            ({ id: 7, name, category, dueDate, dueTime, start, anytime })),
        addItemToGame: jest.fn(() => calls.push('add')),
        setPriority: jest.fn(() => calls.push('priority')),
        completeItem: jest.fn(() => calls.push('complete')),
        setLoggedTime: jest.fn(() => calls.push('logged')),
        sortAndRenderActiveList: jest.fn(),
        updateTaskCountDisplay: jest.fn(),
        managementWindows: {},
    };
    Forms.attachModalEventListeners('task', deps);
    const modal = document.getElementById('taskFormModal');
    return { deps, calls, modal, q: (s) => modal.querySelector(s) };
}
function tickDone(q) { const box = q('#modalTaskAlreadyDone'); box.checked = true; box.dispatchEvent(new Event('change')); }

describe('Already done on Add Task', () => {
    test('the box hides the date / time rows and shows Time Logged, and the button says Add as Done', () => {
        const { q } = mount();
        expect(q('#modalTaskDoneTime').hidden).toBe(true);
        tickDone(q);
        expect(q('#modalTaskDoneTime').hidden).toBe(false);
        expect(q('#modalDueDate').closest('.form-row').hidden).toBe(true);
        expect(q('#modalDueTime').closest('.form-row-group').hidden).toBe(true);
        expect(q('#modalTaskAnytime').closest('.form-row').hidden).toBe(true);
        expect(q('#modalAddTaskButton').textContent).toBe('Add as Done');
        expect(q('label[for="modalDoneLoggedHours"]').textContent).toBe('Time Logged:');
    });

    test('adds it due today (Anytime), completes it, then logs the time', () => {
        const { deps, calls, q } = mount();
        q('#modalTaskName').value = 'Client call';
        q('#modalDueDate').value = '2030-01-01';
        tickDone(q);
        q('#modalDoneLoggedMinutes').value = '30';
        q('#modalAddTaskButton').click();
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const args = deps.createTaskItemData.mock.calls[0];
        expect(args[0]).toBe('Client call');
        expect(args[3]).toBe(today);
        expect(args[4]).toBe('23:59');
        expect(args[7]).toBe(true);
        expect(calls).toEqual(['add', 'complete', 'logged']);
        expect(deps.completeItem).toHaveBeenCalledWith(7);
        expect(deps.setLoggedTime).toHaveBeenCalledWith(7, 30 * 60000);
        expect(Modal.closeModal).toHaveBeenCalled();
    });

    test('no time typed: completes it and logs nothing', () => {
        const { deps, calls, q } = mount();
        q('#modalTaskName').value = 'Quick fix';
        tickDone(q);
        q('#modalAddTaskButton').click();
        expect(calls).toEqual(['add', 'complete']);
        expect(deps.setLoggedTime).not.toHaveBeenCalled();
    });

    test('a bad time shows an error and adds nothing', () => {
        const { deps, q } = mount();
        q('#modalTaskName').value = 'Call';
        tickDone(q);
        q('#modalDoneLoggedMinutes').value = '75';
        q('#modalAddTaskButton').click();
        expect(deps.addItemToGame).not.toHaveBeenCalled();
        expect(document.querySelector('.form-error').textContent).toMatch(/Minutes must be 0 to 59/);
    });

    test('unticking puts the form back to a normal Add Task', () => {
        const { q } = mount();
        tickDone(q);
        const box = q('#modalTaskAlreadyDone'); box.checked = false; box.dispatchEvent(new Event('change'));
        expect(q('#modalDueDate').closest('.form-row').hidden).toBe(false);
        expect(q('#modalTaskDoneTime').hidden).toBe(true);
        expect(q('#modalAddTaskButton').textContent).toBe('Add Task');
    });

    test('script.js hands the form completeItem and setLoggedTime', () => {
        const src = fs.readFileSync(path.join(__dirname, '../script.js'), 'utf8');
        const fd = src.slice(src.indexOf('function formsDeps()'));
        const body = fd.slice(0, fd.indexOf('\n    }'));
        expect(body).toMatch(/completeItem: \(id\) => Items\.completeItem\(id, itemsDeps\(\)\)/);
        expect(body).toMatch(/setLoggedTime: \(id, ms\) => setLoggedTime\(id, ms\)/);
    });
});
