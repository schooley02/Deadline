/**
 * CheckIn — the daily check-in prompt (Milestone 3, sub-session 4,
 * [P1-DATA-005], 2026-07-19, NEGATIVE_HABITS_PLAN.md).
 *
 * The day-advance mechanism (session 32) and state.js's rollover routing
 * (this session) route the SINGLE most-recent prior day's unresolved
 * negative-habit lurker into a `pendingCheckIn` marker on the habit
 * definition instead of silently auto-resolving it. This module is the
 * surface that asks the player about each one: one card per pending habit,
 * binary "Successfully avoided" / "I indulged", plus the spec's subtle
 * "I'll check this later" snooze (PROJECT_SPEC.md ~646, 4-hour re-prompt).
 * Days OLDER than the previous day still auto-resolve as avoided
 * (session 26's generous default) — this surface never sees those.
 *
 * SCOPE: check-in surface only — NOT frozen routine slots (a separate later
 * ticket that eventually consumes this validation surface).
 *
 * Same shared-module pattern as popups.js: Modal is called as a bare stable
 * global (fully extracted, loaded first — index.html ~231). Actual
 * resolution logic (points/xp/streak) lives in js/items.js's
 * resolvePendingCheckIn; this module is DOM-only.
 *
 * Snooze is a plain in-page setTimeout, NOT persisted across reload — a
 * reload before the 4 hours elapse just re-prompts immediately next restore.
 * That's a deliberate simplification: this ticket builds the check-in
 * SURFACE, not a scheduling system (LIVE mid-session day-advance is its own
 * separate, deferred ticket — see ROADMAP.md).
 */
const CheckIn = (() => {

    // Every definedHabits entry carrying a pendingCheckIn marker (additive
    // field — absent on any habit that's never had a stale prior-day lurker;
    // see items.js's markPendingCheckIn).
    function collectPendingCheckIns(definedHabits) {
        return (definedHabits || []).filter(habitDef => !!habitDef.pendingCheckIn);
    }

    // --- Habit Goals Build 3 (2026-11-01): goal line + optional "How much?" on every Break-habit answer card ------------
    // An Amount goal asks for a number (stored on the entry as goalActual); a Time goal asks for minutes, which IS the logged
    // time (plan Decision 14). Note / none goals show no box. Always optional: a blank box records nothing.
    function goalLineHtml(goal, isNegative) {
        const text = (typeof Habits !== 'undefined' && Habits.formatGoal) ? Habits.formatGoal(goal, isNegative) : '';
        return text ? `<p class="check-in-goal">${escapeHtml(text)}</p>` : '';
    }

    function howMuchHtml(goal, entry) {
        const kind = (typeof GoalCheck !== 'undefined') ? GoalCheck.howMuchKind(goal) : null;
        if (!kind) return '';
        if (kind === 'amount') {
            const unit = goal.unit ? ` <span class="how-much-unit">(${escapeHtml(goal.unit)})</span>` : '';
            return `<label class="how-much"><span class="how-much-label">How much?${unit}</span>` +
                `<input type="number" class="how-much-input" data-kind="amount" inputmode="decimal" min="0" step="any" placeholder="optional"></label>`;
        }
        const logged = GoalCheck.loggedMinutes(entry);
        return `<label class="how-much"><span class="how-much-label">How many minutes?</span>` +
            `<input type="number" class="how-much-input" data-kind="time" data-logged="${logged === null ? '' : logged}" inputmode="numeric" min="0" max="1440" step="1" ` +
            `placeholder="optional"${logged === null ? '' : ` value="${logged}"`}></label>`;
    }

    // Reads the card's How much? box -> { actual?, loggedMinutes? }. Blank / invalid = nothing recorded. A Time goal reports its
    // minutes only when they differ from the prefilled logged time, so an untouched box never rewrites a precise value.
    function readHowMuch(card) {
        const out = {};
        const input = card && card.querySelector ? card.querySelector('.how-much-input') : null;
        if (!input || typeof GoalCheck === 'undefined') return out;
        const kind = input.getAttribute('data-kind');
        const n = GoalCheck.parseHowMuch(input.value, kind);
        if (n === null) return out;
        if (kind === 'amount') out.actual = n;
        else if (String(n) !== input.getAttribute('data-logged')) out.loggedMinutes = n;
        return out;
    }

    function timerHintHtml(item) {
        if (typeof Timer === 'undefined' || !Timer.hasLogged(item)) return '';
        return `<p class="check-in-hint">${escapeHtml(Timer.loggedText(item))}</p>`;
    }

    function buildCardHtml(habitDef) {
        // The goal and logged time come from the snapshot taken when the lurker was cleared at rollover; older markers fall
        // back to the habit definition's own goal.
        const snap = habitDef.pendingCheckIn && habitDef.pendingCheckIn.entry;
        const goal = (typeof Habits !== 'undefined' && Habits.goalOf) ? Habits.goalOf(snap && snap.goal ? snap : habitDef) : null;
        return `
            <div class="check-in-card" data-habit-id="${habitDef.id}">
                <p class="check-in-question">Did you resist <strong>${habitDef.name}</strong> yesterday?</p>
                ${goalLineHtml(goal, true)}${snap ? timerHintHtml(snap) : ''}${howMuchHtml(goal, snap || habitDef)}
                <div class="check-in-actions">
                    <button type="button" class="check-in-button avoid-btn negative-habit-button" data-outcome="avoided">Resisted</button>
                    <button type="button" class="check-in-button indulge-btn" data-outcome="indulged">Slipped</button>
                </div>
            </div>
        `;
    }

    /**
     * deps: { getDefinedHabits (getter), resolvePendingCheckIn(habitDefId, outcome) }
     * No-ops if nothing is pending (safe to call unconditionally on boot).
     */
    function showCheckInModal(deps) {
        const pending = collectPendingCheckIns(deps.getDefinedHabits());
        if (pending.length === 0) return;

        const cardsHtml = pending.map(buildCardHtml).join('');
        const modalHtml = `
            <div class="modal-overlay check-in-overlay">
                <div class="modal-content check-in-modal">
                    <h3>Yesterday's check-in</h3>
                    ${cardsHtml}
                    <p class="check-in-snooze"><a href="#" id="checkInSnoozeLink">I'll check this later</a></p>
                </div>
            </div>
        `;
        // Modal.open's dedupeSelector replaces the old hand-written "don't
        // stack a second check-in overlay" guard (e.g. a snooze timer firing
        // while one is somehow already open) — [P2-UI-011] Stage 2 sub-session 1.
        const overlay = Modal.open(modalHtml, { dedupeSelector: '.check-in-overlay' });
        if (!overlay) return;

        overlay.querySelectorAll('.check-in-card').forEach(card => {
            const habitDefId = card.getAttribute('data-habit-id');
            card.querySelectorAll('.check-in-button').forEach(button => {
                button.addEventListener('click', () => {
                    deps.resolvePendingCheckIn(habitDefId, button.getAttribute('data-outcome'), readHowMuch(card));
                    card.remove();
                    if (!overlay.querySelector('.check-in-card')) {
                        overlay.remove();
                    }
                });
            });
        });

        const snoozeLink = overlay.querySelector('#checkInSnoozeLink');
        if (snoozeLink) {
            snoozeLink.addEventListener('click', (e) => {
                e.preventDefault();
                overlay.remove();
                setTimeout(() => {
                    showCheckInModal(deps);
                }, CONFIG.CHECK_IN_SNOOZE_MS);
            });
        }
    }

    // --- Same-day "time has arrived" prompt (2026-10-21, Jeremy) ----------------
    // A negative habit's time passed while the game is open: ask indulged/avoided right
    // away instead of waiting for tomorrow's check-in. Several habits arriving together
    // stack as cards in ONE popup. Resolution reuses the lurker popup's own actions
    // (deps.completeItem = avoided, deps.indulgeHabit = indulged), so the economics are
    // identical. "Later" just closes it; tomorrow's check-in still settles the day.
    function escapeHtml(text) {
        return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function buildArrivalCardHtml(item) {
        const question = 'its time has arrived. Did you resist it?';
        return `
            <div class="check-in-card arrival-card" data-item-id="${item.id}">
                <p class="check-in-question"><strong>${escapeHtml(item.name)}</strong>: ${question}</p>
                <div class="check-in-actions">
                    <button type="button" class="check-in-button avoid-btn negative-habit-button" data-outcome="avoided">Resisted</button>
                    <button type="button" class="check-in-button indulge-btn" data-outcome="indulged">Slipped</button>
                </div>
            </div>
        `;
    }

    function wireArrivalCard(card, overlay, item, deps) {
        card.querySelectorAll('.check-in-button').forEach(button => {
            button.addEventListener('click', () => {
                if (button.getAttribute('data-outcome') === 'avoided') deps.completeItem(item.id);
                else deps.indulgeHabit(item.id);
                card.remove();
                if (!overlay.querySelector('.arrival-card')) overlay.remove();
            });
        });
    }

    function queueArrivalPrompt(item, deps) {
        const existing = document.querySelector('.arrival-overlay');
        if (existing) {
            if (existing.querySelector('.arrival-card[data-item-id="' + item.id + '"]')) return;
            const tmp = document.createElement('div');
            tmp.innerHTML = buildArrivalCardHtml(item);
            const card = tmp.firstElementChild;
            existing.querySelector('.arrival-cards').appendChild(card);
            wireArrivalCard(card, existing, item, deps);
            return;
        }
        const overlay = Modal.open(`
            <div class="modal-overlay arrival-overlay">
                <div class="modal-content check-in-modal">
                    <h3>Time's up</h3>
                    <div class="arrival-cards">${buildArrivalCardHtml(item)}</div>
                    <p class="check-in-snooze"><a href="#" class="arrival-later-link">Later</a></p>
                </div>
            </div>
        `, { dedupeSelector: '.arrival-overlay' });
        if (!overlay) return;
        wireArrivalCard(overlay.querySelector('.arrival-card'), overlay, item, deps);
        overlay.querySelector('.arrival-later-link').addEventListener('click', (e) => {
            e.preventDefault();
            overlay.remove();
        });
    }

    // --- Evening check (Habit Goals Build 3, plan Decision 7) -------------------------------------------------------------
    // One modal, one card per Break habit still unanswered today (and whose time has arrived): the goal line, a timer hint,
    // an optional How much?, and Resisted / Slipped / Later. "Later" leaves that habit unanswered (the arrival prompt and
    // the next-morning card still apply); closing the modal with cards left hides it until the next app open.
    // Anytime tasks (Anytime Build 2, 2026-11-02): the same modal also lists open "Anytime today" tasks, one card each, with
    // Done / Move to tomorrow / Keep today's deadline, don't ask again (data-outcome "leave"). The last one ANSWERS the card for tonight (no re-ask).
    // Closing the modal (or Later on a habit) silences what is left for tonight too (2026-11-27). All task deps are optional, so older callers keep working.
    // deps: { getCandidates() -> active items, completeItem(id, opts), indulgeHabit(id, opts), setLoggedMinutes(id, min),
    //         onDismiss(),
    //         getTaskCandidates() -> anytime tasks, completeTask(id), leaveTask(id), leaveHabit(id) (silence a habit for tonight),
    //         describeTomorrow(item) -> { text, blocked }  (what moving it to tomorrow costs),
    //         moveTaskToTomorrow(id) -> { ok } }.
    //         Returns the overlay, or null when there is nothing to ask / one is already open.
    function buildEveningCardHtml(item) {
        const goal = (typeof Habits !== 'undefined' && Habits.goalOf) ? Habits.goalOf(item) : null;
        return `
            <div class="check-in-card evening-card" data-item-id="${item.id}">
                <p class="check-in-question">Did you resist <strong>${escapeHtml(item.name)}</strong> today?</p>
                ${goalLineHtml(goal, true)}${timerHintHtml(item)}${howMuchHtml(goal, item)}
                <div class="check-in-actions">
                    <button type="button" class="check-in-button avoid-btn negative-habit-button" data-outcome="avoided">Resisted</button>
                    <button type="button" class="check-in-button indulge-btn" data-outcome="indulged">Slipped</button>
                    <button type="button" class="check-in-button check-in-later" data-outcome="later">Later</button>
                </div>
            </div>
        `;
    }

    // One card for an open anytime task. `tomorrow` = { text, blocked } from deps.describeTomorrow (blank when unknown).
    // mode 'morning' (Anytime Build 3): the next-morning card for a task that already attacked overnight; the move button
    // reads "Today" and the wording is past tense.
    // `credit` (morning only) = { left } from deps.getCredit: Done reads "Done (on time)" while a credit is left, else "Done (counts late)".
    function doneLabel(credit) {
        if (!credit) return 'Done';
        return credit.left > 0 ? 'Done (on time)' : 'Done (counts late)';
    }

    // The morning card's "It was due ..." words (2026-11-09: the card now also asks about timed tasks and tasks several days late).
    // "yesterday at midnight" / "Sat, Nov 7 at 3:00 PM". Midnight = the anytime 11:59 PM.
    function morningDueText(item, nowMs) {
        const due = item.dueDateTime instanceof Date ? item.dueDateTime : new Date(item.dueDateTime);
        if (isNaN(due.getTime())) return 'earlier';
        const now = new Date(typeof nowMs === 'number' ? nowMs : Date.now());
        const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
        const day = sameDay(due, yesterday) ? 'yesterday' : due.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
        const time = (due.getHours() === 23 && due.getMinutes() === 59) ? 'midnight' : due.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        return `${day} at ${time}`;
    }

    // `onTime` (morning only): this task may use the on-time credit (an anytime task due yesterday). Others say "counts late".
    function buildEveningTaskCardHtml(item, tomorrow, mode, credit, onTime) {
        const morning = mode === 'morning';
        const t = tomorrow || { text: '', blocked: false };
        // A parent with open sub-tasks cannot be completed (Items.completeItem refuses), so its card has NO Done button: a grey
        // disabled one read like an action and its tooltip never shows on a phone (2026-11-12, Jeremy). A plain line says why.
        const openSubCount = Array.isArray(item.subTasks) ? item.subTasks.length : 0;
        const label = !morning ? 'Done' : (onTime === false ? (credit ? 'Done (counts late)' : 'Done') : doneLabel(credit));
        const done = openSubCount > 0
            ? ''
            : `<button type="button" class="check-in-button avoid-btn" data-outcome="done"${morning && onTime !== false ? ' data-on-time="1"' : ''}>${label}</button>`;
        const subsNote = openSubCount > 0
            ? `<p class="check-in-goal evening-task-subs">${openSubCount === 1 ? '1 sub-task is' : openSubCount + ' sub-tasks are'} still open. Finish ${openSubCount === 1 ? 'it' : 'them'} to mark this done.</p>`
            : '';
        // 2026-11-12 (Jeremy): "Leave it" was unclear. 2026-11-27 (Jeremy): "Not tonight" / "Tomorrow" were still unclear, so each
        // button now says what it does: the evening skip keeps the midnight deadline and stops the questions for tonight.
        const skipLabel = morning ? "Don't ask again this morning" : "Keep today's deadline, don't ask again";
        const skipTitle = morning ? "Don't ask about this task again this morning" : "It stays due at midnight. No more questions about it tonight";
        const moveLabel = morning ? 'Move to today' : 'Move to tomorrow';
        return `
            <div class="check-in-card evening-card evening-task-card${morning ? ' morning-task-card' : ''}" data-card-kind="task" data-item-id="${item.id}">
                <p class="check-in-question">Did you finish <strong>${escapeHtml(item.name)}</strong>${morning ? '' : ' today'}?</p>
                <p class="check-in-goal">${morning ? `It was due ${escapeHtml(morningDueText(item))} and has already attacked.` : 'Due by midnight.'}${t.text ? ` Moving it to ${morning ? 'today' : 'tomorrow'}: <span class="evening-task-cost${t.blocked ? ' evening-task-cost--blocked' : ''}">${escapeHtml(t.text)}</span>` : ''}</p>
                ${subsNote}
                <div class="check-in-actions">
                    ${done}
                    <button type="button" class="check-in-button" data-outcome="${morning ? 'today' : 'tomorrow'}"${t.blocked ? ' disabled' : ''}>${moveLabel}</button>
                    <button type="button" class="check-in-button check-in-later" data-outcome="leave" title="${skipTitle}">${skipLabel}</button>
                </div>
            </div>
        `;
    }

    // What one task-card button does, shared by the evening and morning modals. `moveFn` is the modal's own move dep.
    // Returns true when the card was answered (remove it), false when a move was refused (keep the card, disable the button).
    function answerTaskCard(outcome, button, itemId, deps, moveFn) {
        if (outcome === 'done') {
            if (typeof deps.completeTask === 'function') deps.completeTask(itemId);
        } else if (outcome === 'tomorrow' || outcome === 'today') {
            const res = typeof moveFn === 'function' ? moveFn(itemId) : null;
            if (!res || res.ok === false) { button.disabled = true; return false; }
        } else if (typeof deps.leaveTask === 'function') {
            deps.leaveTask(itemId);
        }
        return true;
    }

    // A plain Close link (restored 2026-11-13): closes like an outside tap or Esc, so cards left unanswered still hide the check until the next app open.
    function wireCloseLink(overlay) {
        const link = overlay.querySelector('.check-in-close-link');
        if (link) link.addEventListener('click', (e) => { e.preventDefault(); overlay.remove(); });
    }

    function showEveningModal(deps) {
        const items = deps.getCandidates() || [];
        const tasks = typeof deps.getTaskCandidates === 'function' ? (deps.getTaskCandidates() || []) : [];
        if (items.length === 0 && tasks.length === 0) return null;
        const describe = typeof deps.describeTomorrow === 'function' ? deps.describeTomorrow : () => null;

        const overlay = Modal.open(`
            <div class="modal-overlay evening-overlay">
                <div class="modal-content check-in-modal">
                    <h3>Tonight's check-in</h3>
                    <p class="check-in-intro">Before the day ends: how did these go?${tasks.length ? " Keep today's deadline leaves a task due at midnight: if it isn't done by then, it attacks." : ''}</p>
                    <div class="evening-cards">${tasks.map(t => buildEveningTaskCardHtml(t, describe(t))).join('')}${items.map(buildEveningCardHtml).join('')}</div>
                    <p class="check-in-snooze"><a href="#" class="check-in-close-link">Close</a></p>
                </div>
            </div>
        `, { dedupeSelector: '.evening-overlay' });
        if (!overlay) return null;

        let skipped = false;
        const laterIds = [];   // Break habits answered "Later": silenced for tonight when the check closes (2026-11-27)
        wireCloseLink(overlay);
        overlay.querySelectorAll('.evening-card').forEach((card) => {
            const itemId = Number(card.getAttribute('data-item-id'));
            const isTaskCard = card.getAttribute('data-card-kind') === 'task';
            card.querySelectorAll('.check-in-button').forEach((button) => {
                button.addEventListener('click', () => {
                    const outcome = button.getAttribute('data-outcome');
                    if (isTaskCard) {
                        // Anytime task: Done completes it on time; Tomorrow pays through the pushback rules (a refused
                        // move leaves the card open and disables the button); Not tonight (outcome 'leave') just records tonight's answer.
                        if (!answerTaskCard(outcome, button, itemId, deps, deps.moveTaskToTomorrow)) return;
                    } else if (outcome === 'later') {
                        skipped = true;
                        laterIds.push(itemId);
                    } else {
                        const how = readHowMuch(card);
                        const opts = how.actual !== undefined ? { actual: how.actual } : undefined;
                        if (outcome === 'avoided') deps.completeItem(itemId, opts);
                        else deps.indulgeHabit(itemId, opts);
                        // A Time goal's How much? is the logged time: applied AFTER the answer (which stops a running timer).
                        if (how.loggedMinutes !== undefined && typeof deps.setLoggedMinutes === 'function') {
                            deps.setLoggedMinutes(itemId, how.loggedMinutes);
                        }
                    }
                    card.remove();
                    if (!overlay.querySelector('.evening-card')) overlay.remove();
                });
            });
        });

        // However it closes (answered, Later, Close, an outside tap or Esc; the "I'll check this later" link is gone, 2026-11-12): if any card was left unanswered, tell the
        // caller. 2026-11-27 (Jeremy: closing it brought it back every time he returned to the tab): closing also SILENCES every card
        // still showing (and every Later habit) for the rest of tonight, like "Keep today's deadline, don't ask again"; anything that
        // comes due later tonight still gets asked about once, and the next-morning cards stay the backstop.
        if (typeof MutationObserver !== 'undefined') {
            const observer = new MutationObserver(() => {
                if (overlay.isConnected) return;
                observer.disconnect();
                const left = Array.from(overlay.querySelectorAll('.evening-card'));
                left.forEach((card) => {
                    const id = Number(card.getAttribute('data-item-id'));
                    if (card.getAttribute('data-card-kind') === 'task') { if (typeof deps.leaveTask === 'function') deps.leaveTask(id); }
                    else if (typeof deps.leaveHabit === 'function') deps.leaveHabit(id);
                });
                if (typeof deps.leaveHabit === 'function') laterIds.forEach((id) => deps.leaveHabit(id));
                if ((skipped || left.length) && typeof deps.onDismiss === 'function') deps.onDismiss();
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
        return overlay;
    }

    // --- Next-morning card for anytime tasks (Anytime Build 3, 2026-11-02; DECISIONS 2026-11-02 night) --------------------
    // The first open after midnight asks about each anytime task that already attacked, in case the player fell asleep
    // before marking it. Done counts as ON TIME (the overnight damage stays), Today moves it to 11:59 PM today as an
    // overdue pushback, Not now (outcome 'leave') records the answer. Closing the modal with cards left hides it until the next app open.
    // Done counts as on time only while the player has a credit (2 per rolling week, 2026-11-02): deps.getCredit() -> { left, text }
    // is read again after every answer, so the line and the Done labels follow each spend.
    // deps: { getTaskCandidates() -> anytime tasks, completeTask(id), leaveTask(id), describeMove(item) -> { text, blocked },
    //         moveTaskToToday(id) -> { ok }, getCredit() -> { left, text }, onDismiss() }. Returns the overlay, or null when there is nothing to ask.
    function showMorningTaskModal(deps) {
        const tasks = typeof deps.getTaskCandidates === 'function' ? (deps.getTaskCandidates() || []) : [];
        if (tasks.length === 0) return null;
        const describe = typeof deps.describeMove === 'function' ? deps.describeMove : () => null;
        const getCredit = () => (typeof deps.getCredit === 'function' ? deps.getCredit() : null);
        const credit = getCredit();
        // 2026-11-09: only an anytime task due yesterday can count as on time; a caller without the dep keeps the old behaviour.
        const eligible = (t) => (typeof deps.isOnTimeEligible === 'function' ? !!deps.isOnTimeEligible(t) : true);
        const anyEligible = tasks.some(eligible);
        // 2026-11-27 (Jeremy): an on-time Done reports yesterday's work, so it does not secure today's momentum; the line says so.
        const creditNote = anyEligible ? " Done on an anytime task from yesterday counts as on time while you have credit. It counts as yesterday's work, so it doesn't secure today." : '';

        const overlay = Modal.open(`
            <div class="modal-overlay morning-task-overlay">
                <div class="modal-content check-in-modal">
                    <h3>Still unfinished</h3>
                    <p class="check-in-intro">These were due on an earlier day and have already attacked. Did you finish them? The damage stays.${creditNote}</p>
                    ${credit && anyEligible ? `<p class="morning-credit">${escapeHtml(credit.text)}</p>` : ''}
                    <div class="evening-cards morning-task-cards">${tasks.map(t => buildEveningTaskCardHtml(t, describe(t), 'morning', credit, eligible(t))).join('')}</div>
                    <p class="check-in-snooze"><a href="#" class="check-in-close-link">Close</a></p>
                </div>
            </div>
        `, { dedupeSelector: '.morning-task-overlay' });
        if (!overlay) return null;

        wireCloseLink(overlay);
        overlay.querySelectorAll('.morning-task-card').forEach((card) => {
            const itemId = Number(card.getAttribute('data-item-id'));
            card.querySelectorAll('.check-in-button').forEach((button) => {
                button.addEventListener('click', () => {
                    if (!answerTaskCard(button.getAttribute('data-outcome'), button, itemId, deps, deps.moveTaskToToday)) return;
                    card.remove();
                    if (!overlay.querySelector('.morning-task-card')) { overlay.remove(); return; }
                    // A Done may have spent the credit: refresh the line and the remaining Done labels.
                    const now = getCredit();
                    if (!now) return;
                    const line = overlay.querySelector('.morning-credit');
                    if (line) line.textContent = now.text;
                    overlay.querySelectorAll('.morning-task-card [data-outcome="done"][data-on-time]:not([disabled])').forEach((b) => { b.textContent = doneLabel(now); });
                });
            });
        });

        // However it closes: if any card was left unanswered, tell the caller. 2026-11-27: closing also answers every card still showing
        // as "Don't ask again this morning" (deps.leaveTask), so coming back to the tab does not bring it back until tomorrow morning.
        if (typeof MutationObserver !== 'undefined') {
            const observer = new MutationObserver(() => {
                if (overlay.isConnected) return;
                observer.disconnect();
                const left = Array.from(overlay.querySelectorAll('.morning-task-card'));
                if (typeof deps.leaveTask === 'function') left.forEach((card) => deps.leaveTask(Number(card.getAttribute('data-item-id'))));
                if (left.length && typeof deps.onDismiss === 'function') deps.onDismiss();
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
        return overlay;
    }

    return {
        collectPendingCheckIns,
        showCheckInModal,
        queueArrivalPrompt,
        showEveningModal,
        showMorningTaskModal,
        howMuchHtml,
        readHowMuch,
        goalLineHtml,
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = CheckIn;
}
