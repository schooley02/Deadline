/**
 * Clock — timeline positioning + midnight line (Milestone 2 extraction, 2026-07-17).
 *
 * Pure time/position math extracted from script.js (calculateTimelinePosition,
 * updateMidnightLine). Deliberately excludes offline catch-up, even though
 * docs/ARCHITECTURE.md's target layout lists it under clock.js — that logic
 * is tangled with damage application and DOM animation state
 * (offlineCatchUpActive, .catching-up class, applyOfflineDamage) and is
 * staying in script.js until the damage extraction instead of splitting a
 * freshly-playtested feature across two files. See docs/DECISIONS.md.
 *
 * script.js previously closed over GAME_SCREEN_WIDTH/BASE_WIDTH/ENEMY_WIDTH/
 * HABIT_ENEMY_WIDTH — module-scoped `let`s computed from the DOM in
 * initGame(). Extracted functions take them as an explicit `dims` object
 * instead of relying on a shared closure, matching persistence.js's pattern
 * of explicit inputs (dims = { gameScreenWidth, baseWidth, enemyWidth,
 * habitEnemyWidth }).
 *
 * Usage (see script.js):
 *   Clock.calculateTimelinePosition(item, currentTime, dims)
 *   Clock.updateMidnightLine(currentTime, dims, midnightLineElement?)
 *   Clock.getWalkUrgencyTier(item, currentTime) -> 'calm'|'approaching'|'urgent'|null
 *       ([P2-GAME-010] Stage 1, 2026-07-19 session 60 — CSS-only "fake walk"
 *       ahead of real animated sprites; see DECISIONS.md.)
 */
const Clock = (() => {
    const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
    const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

    // Optional START time (2026-11-01, Jeremy): when the player plans to begin. An item
    // with a valid `startDateTime` strictly BEFORE its dueDateTime has a work window
    // [start, due). The zombie walks the lane toward the church by its START time, then
    // waits at the church (idle, no attack, no damage) until the due time arrives.
    // Anything else (missing, invalid, start >= due) behaves exactly as before.
    function hasWorkWindow(item) {
        if (!item || !(item.startDateTime instanceof Date) || !(item.dueDateTime instanceof Date)) return false;
        const s = item.startDateTime.getTime();
        const d = item.dueDateTime.getTime();
        return !isNaN(s) && !isNaN(d) && s < d;
    }

    // True while now is inside [start, due): arrived at the church, waiting for the due time.
    function isInWorkWindow(item, currentTime) {
        if (!hasWorkWindow(item)) return false;
        const now = (currentTime instanceof Date) ? currentTime.getTime() : Number(currentTime);
        return now >= item.startDateTime.getTime() && now < item.dueDateTime.getTime();
    }

    // The moment the zombie is meant to REACH the church: start time when there is a
    // work window, otherwise the due time. Walk position and walk-urgency use this.
    function arrivalDateTime(item) {
        return hasWorkWindow(item) ? item.startDateTime : item.dueDateTime;
    }

    // Calculate position based on timeline system with 2-hour and 4-hour marks
    function calculateTimelinePosition(item, currentTime, dims) {
        const { gameScreenWidth, baseWidth, enemyWidth, habitEnemyWidth } = dims;
        const currentItemWidth = (item.type === 'habit') ? habitEnemyWidth : enemyWidth;
        const currentTimeMs = currentTime.getTime();
        const arrival = arrivalDateTime(item);
        const taskDueMs = arrival.getTime();

        // Calculate next midnight from the task's due date, not current time
        const taskDueDate = new Date(arrival);
        const nextMidnight = new Date(taskDueDate);
        nextMidnight.setDate(taskDueDate.getDate() + 1);
        nextMidnight.setHours(0, 0, 0, 0);

        // Available screen width for positioning (from base to right edge)
        const totalWidth = gameScreenWidth - baseWidth - currentItemWidth;

        if (taskDueMs <= currentTimeMs) {
            // Task is overdue - position at base
            return baseWidth;
        } else if (taskDueMs >= nextMidnight.getTime()) {
            // Task is due next day or later - initial position off-screen right
            return gameScreenWidth;
        } else {
            // Calculate position based on time remaining until due
            const timeToDue = taskDueMs - currentTimeMs;
            const timeUntilMidnight = nextMidnight.getTime() - currentTimeMs;

            if (timeToDue <= TWO_HOURS_MS) {
                // Within 2 hours: Position linearly from base (0%) to 50% of screen
                const progress = timeToDue / TWO_HOURS_MS; // 1 = due in 2 hours, 0 = due now
                return baseWidth + (totalWidth * 0.5 * progress);
            } else if (timeToDue <= FOUR_HOURS_MS) {
                // Between 2-4 hours: Position linearly from 50% to 75% of screen
                const progress = (timeToDue - TWO_HOURS_MS) / TWO_HOURS_MS; // 0 = due in 2 hours, 1 = due in 4 hours
                return baseWidth + (totalWidth * 0.5) + (totalWidth * 0.25 * progress);
            } else {
                // More than 4 hours: Position linearly from 75% to 100% of screen
                const remainingTime = timeUntilMidnight - FOUR_HOURS_MS;
                const progress = remainingTime > 0 ? (timeToDue - FOUR_HOURS_MS) / remainingTime : 0;
                return baseWidth + (totalWidth * 0.75) + (totalWidth * 0.25 * progress);
            }
        }
    }

    // [P2-GAME-010] Stage 1 (2026-07-19, session 60): urgency tier, reusing the
    // SAME 2h/4h zone boundaries calculateTimelinePosition already uses.
    // NO LONGER SETS A WALK SPEED (Jeremy, 2026-12-17; DECISIONS 2026-12-17
    // "one walk speed"): every walking zombie runs one rate wherever it stands
    // in the lane, because the old three buckets ran the whole 0-2 h band at
    // the doorstep rate. The tier is still live and still needed -- 'calm'
    // selects the IDLE sprite row for an item parked at the right edge
    // (css/enemyAnim.css), and all three gate the static-PNG fallback bob
    // (css/enemyStatus.css). Deliberately returns null once an
    // item is overdue/arrived — items.js's markAsOverdue already adds
    // `.enemy-at-base` (border + pulse glow) for that state, and a "walking"
    // animation on an item that has stopped advancing (position is clamped
    // at baseWidth once overdue — see loop.js) doesn't read as walking
    // anymore. Pure — no DOM, no ctx object needed (only needs the item's
    // own due date + current time, unlike position which needs screen dims).
    function getWalkUrgencyTier(item, currentTime) {
        const dueMs = arrivalDateTime(item).getTime();
        const currentTimeMs = currentTime.getTime();
        if (dueMs <= currentTimeMs) return null; // overdue/arrived (or waiting at the church) — enemy-at-base owns this state instead
        const timeToDue = dueMs - currentTimeMs;
        if (timeToDue <= TWO_HOURS_MS) return 'urgent';
        if (timeToDue <= FOUR_HOURS_MS) return 'approaching';
        return 'calm';
    }

    // Pure position math for the 8pm+ "midnight approaching" line.
    function calculateMidnightLinePosition(currentTime, dims) {
        const { gameScreenWidth, baseWidth } = dims;
        const midnight = new Date(currentTime);
        midnight.setHours(24, 0, 0, 0);
        const currentTimeMs = currentTime.getTime();
        const timeUntilMidnight = midnight.getTime() - currentTimeMs;
        const totalWidth = gameScreenWidth - baseWidth;

        if (timeUntilMidnight <= TWO_HOURS_MS) {
            // Within 2 hours: Position linearly from base to 50% of screen
            const progress = timeUntilMidnight / TWO_HOURS_MS;
            return baseWidth + (totalWidth * 0.5 * progress);
        } else if (timeUntilMidnight <= FOUR_HOURS_MS) {
            // Between 2-4 hours: Position linearly from 50% to 75% of screen
            const progress = (timeUntilMidnight - TWO_HOURS_MS) / TWO_HOURS_MS;
            return baseWidth + (totalWidth * 0.5) + (totalWidth * 0.25 * progress);
        } else {
            // More than 4 hours: Already off-screen right
            return gameScreenWidth;
        }
    }

    function shouldShowMidnightLine(currentTime) {
        return currentTime.getHours() >= 20;
    }

    // DOM side-effect wrapper — script.js calls this directly from the game loop.
    function updateMidnightLine(currentTime, dims, midnightLineElement) {
        const el = midnightLineElement || document.getElementById('midnightLine');
        if (!el) return;

        if (shouldShowMidnightLine(currentTime)) {
            el.style.display = 'block';
            el.style.left = calculateMidnightLinePosition(currentTime, dims) + 'px';
        } else {
            el.style.display = 'none';
        }
    }

    // True when the item is due on a LATER local calendar day than `now` (2026-11-02, Jeremy:
    // the canvas shows only the selected day's zombies; tomorrow's appear on tomorrow's pager
    // page). Overdue items (earlier days) and today's items are false. calculateTimelinePosition
    // is deliberately unchanged -- the day pager's ghosts still use it for their own day.
    function isDueAfterDay(item, now) {
        if (!item || !(item.dueDateTime instanceof Date) || isNaN(item.dueDateTime.getTime())) return false;
        const ref = (now instanceof Date) ? now : new Date(now);
        if (isNaN(ref.getTime())) return false;
        const d = item.dueDateTime;
        const dKey = d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
        const rKey = ref.getFullYear() * 10000 + ref.getMonth() * 100 + ref.getDate();
        return dKey > rKey;
    }

    return {
        isDueAfterDay,
        hasWorkWindow,
        isInWorkWindow,
        arrivalDateTime,
        calculateTimelinePosition,
        getWalkUrgencyTier,
        calculateMidnightLinePosition,
        shouldShowMidnightLine,
        updateMidnightLine
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = Clock;
}
