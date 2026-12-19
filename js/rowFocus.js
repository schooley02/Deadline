/**
 * rowFocus.js -- tap an enemy, the list focuses its row (Jeremy, 2026-12-18; DECISIONS 2026-12-18 (row focus)).
 *
 * While an enemy is selected its list row keeps full brightness and scrolls into view; every other row and
 * group heading dims and blurs (css/heroSpotlight.css, `.row-focus` on the list container). Dimmed rows stay
 * tappable, so a tap moves the selection. A canvas tap opens the zombie card ONLY in phone landscape (the list
 * is not on screen beside the scene there); upright phone and desktop just focus the row.
 *
 * PURE: no DOM, no State.
 */
const RowFocus = (() => {
    /** The media query for "phone landscape" -- the same one css/responsive.css and the continuous list use. */
    const PHONE_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 500px)';

    /** Does a canvas enemy tap open the card (window)? Only in phone landscape, never on game over. */
    function opensCard(phoneLandscape, gameOver) {
        return !gameOver && !!phoneLandscape;
    }

    /** True when the list should be dimmed: an item is selected. */
    function isFocused(selectedItemId) {
        return selectedItemId !== null && selectedItemId !== undefined;
    }

    /** Should the selected row be scrolled into view now? Only when the selection changed to a new item. */
    function shouldScroll(prevId, nextId) {
        return isFocused(nextId) && prevId !== nextId;
    }

    return { PHONE_LANDSCAPE_QUERY, opensCard, isFocused, shouldScroll };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = RowFocus;
}
