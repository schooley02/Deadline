/** @jest-environment node */
// The spore pop never shows on a frozen zombie (2026-12-10, Jeremy).
const fs = require('fs');
const path = require('path');

test('an iced or thawing zombie hides its spore pop', () => {
    const css = fs.readFileSync(path.join(__dirname, '../css/enemyAnim.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.enemy\.enemy-iced \.enemy-spore-pop,\s*\.enemy\.enemy-thawing \.enemy-spore-pop\s*\{\s*display: none !important;/);
});
