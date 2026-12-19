const RowFocus = require('../js/rowFocus.js');
const fs = require('fs');
const path = require('path');

describe('RowFocus (2026-12-18)', () => {
    test('the card opens only in phone landscape and never on game over', () => {
        expect(RowFocus.opensCard(true, false)).toBe(true);
        expect(RowFocus.opensCard(false, false)).toBe(false);
        expect(RowFocus.opensCard(true, true)).toBe(false);
    });
    test('focused only while an item is selected (id 0 counts)', () => {
        expect(RowFocus.isFocused(null)).toBe(false);
        expect(RowFocus.isFocused(undefined)).toBe(false);
        expect(RowFocus.isFocused(0)).toBe(true);
        expect(RowFocus.isFocused(12)).toBe(true);
    });
    test('scrolls only when the selection moves to a new item', () => {
        expect(RowFocus.shouldScroll(null, 5)).toBe(true);
        expect(RowFocus.shouldScroll(5, 5)).toBe(false);
        expect(RowFocus.shouldScroll(5, 6)).toBe(true);
        expect(RowFocus.shouldScroll(5, null)).toBe(false);
    });
    test('phone landscape query matches the continuous-list one', () => {
        const src = fs.readFileSync(path.join(__dirname, '../css/dayPager.css'), 'utf8');
        expect(src).toContain('(orientation: landscape) and (max-height: 500px)');
        expect(RowFocus.PHONE_LANDSCAPE_QUERY).toBe('(orientation: landscape) and (max-height: 500px)');
    });
    test('wiring: shell lists the module, css dims non-selected rows, script uses it', () => {
        const root = path.join(__dirname, '..');
        expect(fs.readFileSync(path.join(root, 'index.html'), 'utf8')).toContain('js/rowFocus.js');
        expect(fs.readFileSync(path.join(root, 'sw.js'), 'utf8')).toContain("'js/rowFocus.js'");
        expect(fs.readFileSync(path.join(root, 'css/heroSpotlight.css'), 'utf8')).toContain('.row-focus');
        const s = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
        expect(s).toContain('RowFocus.opensCard');
        expect(s).toContain("toggle('row-focus'");
    });
});
