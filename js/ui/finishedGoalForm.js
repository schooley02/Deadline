/**
 * FinishedGoalForm -- edit a FINISHED goal's roster card (2026-12-17, Jeremy: "list completed goals somewhere with option to edit").
 *
 * The roster of finished goals lives in the Goals window ("Finished: N"). A card keeps what happened (kind, dates, streak, whether the
 * reward was claimed), so only the two things the player wrote can change here: the name and the reward text. Delete removes the card
 * (asked first, through Dialog.confirm: no native box). Baseline rule: engine words only; no theme nouns in this file.
 *
 * PURE / DOM split: validate and html are pure and unit-tested (test/finishedGoalForm.test.js); open is DOM.
 */
const FinishedGoalForm = (() => {
    const NAME_MAX = 80;
    const REWARD_MAX = 80;
    const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, c => ESC[c]);
    }

    /** { ok, fields } or { ok: false, message, field }. The name is required; the reward may be empty (that also clears Claimed). */
    function validate(name, reward) {
        const n = String(name == null ? '' : name).trim().slice(0, NAME_MAX);
        if (!n) return { ok: false, message: 'Give the goal a name.', field: 'fgName' };
        return { ok: true, fields: { name: n, reward: String(reward == null ? '' : reward).trim().slice(0, REWARD_MAX) } };
    }

    function html(record) {
        const r = record || {};
        return `<h3>Edit finished goal</h3>`
            + `<div class="form-row"><label for="fgName">Name</label><input type="text" id="fgName" maxlength="${NAME_MAX}" value="${esc(r.name)}"></div>`
            + `<div class="form-row"><label for="fgReward">Reward I promised myself</label>`
            + `<input type="text" id="fgReward" maxlength="${REWARD_MAX}" value="${esc(r.reward)}" placeholder="Optional"></div>`
            + `<p class="goal-form-hint">What happened (dates, streak, targets) stays as it was.</p>`
            + `<div class="modal-buttons"><button type="button" class="secondary-button" data-action="cancel">Cancel</button>`
            + `<button type="button" class="danger-button" data-action="delete">Delete</button>`
            + `<button type="button" class="primary-button" data-action="save">Save</button></div>`;
    }

    function showError(root, message, fieldId) {
        const field = fieldId ? document.getElementById(fieldId) : null;
        if (typeof Forms !== 'undefined' && Forms && typeof Forms.showFormError === 'function') { Forms.showFormError(message, field); return; }
        root.querySelectorAll('.form-error[data-inline-error]').forEach(el => el.remove());
        const el = document.createElement('div');
        el.className = 'form-error';
        el.setAttribute('data-inline-error', '');
        el.setAttribute('role', 'alert');
        el.textContent = message;
        const buttons = root.querySelector('.modal-buttons');
        if (buttons && buttons.parentNode) buttons.parentNode.insertBefore(el, buttons);
    }

    /** d: { record, save(fields) -> boolean, remove() -> boolean, onDone() }. */
    function open(d) {
        if (typeof Modal === 'undefined' || !d || !d.record) return null;
        const overlay = Modal.open(
            `<div class="modal-overlay goal-form-overlay"><div class="modal-content goal-form-modal" role="dialog" aria-label="Edit finished goal">${html(d.record)}</div></div>`,
            { dedupeSelector: '.goal-form-overlay' });
        if (!overlay) return null;
        const content = overlay.querySelector('.goal-form-modal');
        const close = () => overlay.remove(); // only this window (same as GoalForm); closeModal() would nuke every overlay
        content.addEventListener('click', (e) => {
            const btn = e.target.closest ? e.target.closest('[data-action]') : null;
            if (!btn) return;
            e.stopPropagation();
            const action = btn.dataset.action;
            if (action === 'cancel') { close(); return; }
            if (action === 'save') {
                const v = validate(document.getElementById('fgName').value, document.getElementById('fgReward').value);
                if (!v.ok) { showError(content, v.message, v.field); return; }
                d.save(v.fields);
                close();
                if (typeof d.onDone === 'function') d.onDone();
                return;
            }
            if (action === 'delete') {
                const ask = (typeof Dialog !== 'undefined')
                    ? Dialog.confirm('Delete this finished goal? It leaves the list for good.', { title: 'Delete goal?', confirmLabel: 'Delete', cancelLabel: 'Keep it', danger: true })
                    : Promise.resolve(false);
                ask.then((yes) => {
                    if (!yes) return;
                    d.remove();
                    close();
                    if (typeof d.onDone === 'function') d.onDone();
                });
            }
        });
        const first = document.getElementById('fgName');
        if (first) first.focus();
        return overlay;
    }

    return { validate, html, open, NAME_MAX, REWARD_MAX };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = FinishedGoalForm;
