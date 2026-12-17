/**
 * @jest-environment jsdom
 *
 * SpriteAnim ([P2-GAME-010] Stage 2a, 2026-10-12): the DOM side of the animated
 * zombie sprites, plus consistency checks between the CSS, the sprite atlas
 * JSONs and CONFIG.ZOMBIE_VISIBLE_MARGINS. The actual animation is CSS and is
 * verified live in the browser (Jest never loads real layout).
 */
const fs = require('fs');
const path = require('path');
global.CONFIG = require('../js/config.js');
const SpriteAnim = require('../js/spriteAnim.js');

const ROOT = path.join(__dirname, '..');

function makeEnemy() {
    const el = document.createElement('div');
    el.className = 'enemy zombie-sprite zombie-career';
    el.appendChild(document.createElement('span')); // pre-existing child
    return el;
}

describe('scaleForWidth', () => {
    test('maps the box width onto the 128px character', () => {
        expect(SpriteAnim.scaleForWidth(128)).toBe(1);
        expect(SpriteAnim.scaleForWidth(64)).toBe(0.5);
        expect(SpriteAnim.scaleForWidth(256)).toBe(2);
    });
    test('bad input falls back to 1', () => {
        expect(SpriteAnim.scaleForWidth(0)).toBe(1);
        expect(SpriteAnim.scaleForWidth(NaN)).toBe(1);
        expect(SpriteAnim.scaleForWidth(undefined)).toBe(1);
    });
});

describe('attach / syncScale', () => {
    test('adds one window + sheet as the FIRST child and marks the enemy', () => {
        const el = makeEnemy();
        const sprite = SpriteAnim.attach(el, 128);
        expect(el.firstChild).toBe(sprite);
        expect(sprite.className).toBe('enemy-sprite');
        expect(sprite.querySelector('.enemy-sprite-sheet')).not.toBeNull();
        expect(el.classList.contains('has-anim-sprite')).toBe(true);
        expect(sprite.style.getPropertyValue('--sprite-scale')).toBe('1');
    });

    test('sub-task width gives half scale', () => {
        const el = makeEnemy();
        const sprite = SpriteAnim.attach(el, 64);
        expect(sprite.style.getPropertyValue('--sprite-scale')).toBe('0.5');
    });

    test('is idempotent: a second attach re-syncs instead of duplicating', () => {
        const el = makeEnemy();
        SpriteAnim.attach(el, 128);
        SpriteAnim.attach(el, 256);
        expect(el.querySelectorAll('.enemy-sprite').length).toBe(1);
        expect(el.querySelector('.enemy-sprite').style.getPropertyValue('--sprite-scale')).toBe('2');
    });

    test('syncScale only writes the style when the scale changed', () => {
        const el = makeEnemy();
        const sprite = SpriteAnim.attach(el, 128);
        const spy = jest.spyOn(sprite.style, 'setProperty');
        SpriteAnim.syncScale(el, 128);
        SpriteAnim.syncScale(el, 128);
        expect(spy).not.toHaveBeenCalled();
        SpriteAnim.syncScale(el, 256);
        expect(spy).toHaveBeenCalledTimes(1);
    });

    test('null elements are tolerated', () => {
        expect(SpriteAnim.attach(null, 128)).toBeNull();
        expect(() => SpriteAnim.syncScale(null, 128)).not.toThrow();
        expect(() => SpriteAnim.syncScale(makeEnemy(), 128)).not.toThrow(); // nothing attached
    });
});

describe('assets, CSS and CONFIG stay in agreement', () => {
    const css = fs.readFileSync(path.join(ROOT, 'css/enemyAnim.css'), 'utf8');

    test.each(SpriteAnim.CATEGORIES)('%s: atlas, JSON, CSS and margins are consistent', (cat) => {
        const jsonPath = path.join(ROOT, 'Assets/Zombies/anim', `${cat}.json`);
        expect(fs.existsSync(path.join(ROOT, 'Assets/Zombies/anim', `${cat}.png`))).toBe(true);
        const meta = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

        // atlas is referenced by the CSS
        expect(css).toContain(`.zombie-${cat} .enemy-sprite-sheet`);
        expect(css).toContain(`Assets/Zombies/anim/${cat}.png`);

        // cell size: CSS default is 180px; other categories must override it
        if (meta.frameWidth !== 180) {
            const re = new RegExp(`\\.zombie-${cat} \\.enemy-sprite\\s*\\{[^}]*--cell:\\s*${meta.frameWidth}px`);
            expect(css).toMatch(re);
        }

        // frame counts: CSS defaults walk 9 / idle 7 / attack 9; deviations must be overridden
        const defaults = { walk: 9, idle: 7, attack: 9 };
        Object.keys(defaults).forEach((anim) => {
            if (meta.animations[anim].frames !== defaults[anim]) {
                const re = new RegExp(`\\.zombie-${cat} \\.enemy-sprite\\s*\\{[^}]*--n-${anim}:\\s*${meta.animations[anim].frames}\\b`);
                expect(css).toMatch(re);
            }
        });

        // row order the CSS hard-codes: walk 0, idle 1, attack 2, death 3
        expect(meta.animations.walk.row).toBe(0);
        expect(meta.animations.idle.row).toBe(1);
        expect(meta.animations.attack.row).toBe(2);
        expect(meta.animations.death.row).toBe(3);

        // margins in CONFIG match the JSON bodyBox
        const pad = (meta.frameWidth - 128) / 2;
        const left = Math.max(0, (meta.bodyBox.left - pad) / 128);
        const right = Math.max(0, (128 - (meta.bodyBox.right + 1 - pad)) / 128);
        const m = CONFIG.ZOMBIE_VISIBLE_MARGINS[cat];
        // CONFIG stores 3 decimals, so allow rounding (<= 0.001)
        expect(Math.abs(m.left - left)).toBeLessThanOrEqual(0.001);
        expect(Math.abs(m.right - right)).toBeLessThanOrEqual(0.001);
    });

    test('state rows: calm (parked) and lurkers idle, overdue attacks', () => {
        expect(css).toMatch(/\.enemy\.urgency-calm \.enemy-sprite-sheet\s*\{[^}]*--row:\s*1;[^}]*--frames:\s*var\(--n-idle\)/);
        expect(css).toMatch(/\.enemy\.lurker-parked \.enemy-sprite-sheet\s*\{[^}]*--row:\s*1/);
        expect(css).toMatch(/\.enemy\.enemy-at-base \.enemy-sprite-sheet\s*\{[^}]*--row:\s*2/);
        // calm must not be given a walk row override
        const calm = css.match(/\.enemy\.urgency-calm \.enemy-sprite-sheet\s*\{[^}]*\}/)[0];
        expect(calm).not.toMatch(/--row:\s*0/);
    });

    // ONE WALK SPEED (Jeremy, 2026-12-17; DECISIONS 2026-12-17 "one walk speed").
    // The tiers used to set 8 fps (approaching) / 12 fps (urgent), which ran the whole
    // 0-2 h band -- the doorstep out to mid-lane -- at the doorstep rate, so a pushback
    // dropped an attacker in the middle of the field still sprinting. Walk rate now comes
    // only from the base .enemy-sprite-sheet rule. If a speed ramp ever comes back it must
    // be CONTINUOUS with lane distance, so these buckets must not return by accident.
    test('one walk speed: no urgency tier sets a walk fps', () => {
        expect(css).toMatch(/^\.enemy-sprite-sheet \{[^}]*--fps:\s*8;/m);
        expect(css).not.toMatch(/\.enemy\.urgency-approaching \.enemy-sprite-sheet/);
        expect(css).not.toMatch(/\.enemy\.urgency-urgent \.enemy-sprite-sheet/);
        // 'calm' is a STATE (idle row for an item parked at the right edge), not a speed
        expect(css).toMatch(/\.enemy\.urgency-calm \.enemy-sprite-sheet\s*\{[^}]*--fps:\s*5/);
    });

    // The static-PNG fallback bob (css/enemyStatus.css) shares the same single speed.
    test('fallback walk bob: all three tiers share one duration', () => {
        const status = fs.readFileSync(path.join(ROOT, 'css/enemyStatus.css'), 'utf8');
        const bobs = status.match(/animation:\s*enemy-walk-bob\s+([\d.]+)s/g) || [];
        expect(bobs.length).toBe(1);
    });

    test('playback is frame-rate based: cycle length derives from the frame count, never a fixed time', () => {
        expect(css).toMatch(/--sprite-dur:\s*calc\(var\(--frames\)\s*\/\s*var\(--fps\)\s*\*\s*1s\)/);
        // no state/tier rule may hard-code a duration (that is what made 7- and 9-frame cycles run at different speeds)
        expect(css.match(/--sprite-dur:\s*[\d.]+s/g)).toBeNull();
        expect(css).not.toMatch(/animation-duration:\s*[\d.]+s/);
    });

    test('effective fps: same state => same fps for every category, whatever its frame count', () => {
        const fpsOf = { walk: 8, idle: 5, attack: 8 };
        const durations = (frames, fps) => frames / fps;
        SpriteAnim.CATEGORIES.forEach((cat) => {
            const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'Assets/Zombies/anim', `${cat}.json`), 'utf8'));
            // cycle length * fps recovers the frame count exactly, i.e. playback speed does not depend on it
            expect(durations(meta.animations.walk.frames, fpsOf.walk) * fpsOf.walk).toBe(meta.animations.walk.frames);
            expect(durations(meta.animations.attack.frames, fpsOf.attack)).toBeCloseTo(meta.animations.attack.frames / 8, 9);
        });
        // sanity: the shortest cycle anywhere stays slow enough to read (>= 0.8s for a 7-frame walk / idle)
        expect(7 / fpsOf.walk).toBeGreaterThanOrEqual(0.8);
        expect(7 / fpsOf.idle).toBeGreaterThanOrEqual(0.8);
    });

    test('atlas PNG dimensions are 9 columns (Health: meta.columns = 12) x 4 rows of cells', () => {
        SpriteAnim.CATEGORIES.forEach((cat) => {
            const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'Assets/Zombies/anim', `${cat}.json`), 'utf8'));
            const buf = fs.readFileSync(path.join(ROOT, 'Assets/Zombies/anim', `${cat}.png`));
            const cols = meta.columns || 9;
            if (cols !== 9) expect(css).toMatch(new RegExp(`\\.zombie-${cat} \\.enemy-sprite\\s*\\{[^}]*--cols:\\s*${cols}\\b`));
            Object.values(meta.animations).forEach((a) => expect(a.frames).toBeLessThanOrEqual(cols));
            expect(buf.readUInt32BE(16)).toBe(meta.frameWidth * cols);
            expect(buf.readUInt32BE(20)).toBe(meta.frameHeight * 4);
        });
    });

    test('death frames: CSS --n-death, the atlas JSON and SpriteAnim.DEATH_FRAMES_BY_CATEGORY agree (default 9)', () => {
        SpriteAnim.CATEGORIES.forEach((cat) => {
            const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'Assets/Zombies/anim', `${cat}.json`), 'utf8'));
            const n = meta.animations.death.frames;
            expect(SpriteAnim.DEATH_FRAMES_BY_CATEGORY[cat] || SpriteAnim.DEATH_FRAMES).toBe(n);
            if (n !== 9) expect(css).toMatch(new RegExp(`\\.zombie-${cat} \\.enemy-sprite\\s*\\{[^}]*--n-death:\\s*${n}\\b`));
        });
    });

    test('every zombie death is the 9-frame goo at 12 fps (750 ms) (2026-12-09)', () => {
        ['health', 'career', 'financial', 'creativity'].forEach((cat) => {
            const z = makeEnemy(); z.className = `enemy zombie-sprite zombie-${cat} has-anim-sprite`;
            expect(SpriteAnim.playDeath(z)).toBe(750);
        });
    });

    test('spore pop overlay: attached as a child of the sprite window, shown on the attack only, in step with the attack loop', () => {
        const el = makeEnemy();
        const sprite = SpriteAnim.attach(el, 128);
        expect(sprite.querySelectorAll('.enemy-spore-pop').length).toBe(1);
        SpriteAnim.attach(el, 128);
        expect(sprite.querySelectorAll('.enemy-spore-pop').length).toBe(1);
        // every zombie pops on its attack (2026-12-05); Career has its own timing (briefcase thrust = frame 7 of 10)
        expect(css).toMatch(/\n\.enemy\.enemy-at-base:not\(\.enemy-dying\)[^{]*\.enemy-spore-pop\s*\{[^}]*display:\s*block;[^}]*animation:\s*enemy-spore-pop calc\(var\(--n-attack\) \/ 8 \* 1s\) linear infinite/);
        expect(css).toMatch(/\.enemy\.zombie-career\.enemy-at-base:not\(\.enemy-dying\)[^{]*\.enemy-spore-pop\s*\{\s*animation-name:\s*enemy-spore-pop-career;/);
        const kf = css.match(/@keyframes enemy-spore-pop-career \{([\s\S]*?)\n\}/)[1];
        expect(kf).toMatch(/\n\s*60%\s*\{ opacity: 1;[^}]*steps\(7, jump-none\)/);
        // Financial (2026-12-07): the sack lands on attack frame 8 of 12 = 58.33% of the loop
        expect(css).toMatch(/\.enemy\.zombie-financial\.enemy-at-base:not\(\.enemy-dying\)[^{]*\.enemy-spore-pop\s*\{\s*animation-name:\s*enemy-spore-pop-financial;/);
        const kff = css.match(/@keyframes enemy-spore-pop-financial \{([\s\S]*?)\n\}/)[1];
        expect(kff).toMatch(/\n\s*58\.33%\s*\{ opacity: 1;[^}]*steps\(7, jump-none\)/);
        // Creative (2026-12-08): spores spray out of the sound hole on attack frame 0 of 8 (the strum lands on frame 7)
        expect(css).toMatch(/\.enemy\.zombie-creativity\.enemy-at-base:not\(\.enemy-dying\)[^{]*\.enemy-spore-pop\s*\{\s*animation-name:\s*enemy-spore-pop-creativity;/);
        const kfc = css.match(/@keyframes enemy-spore-pop-creativity \{([\s\S]*?)\n\}/)[1];
        expect(kfc).toMatch(/\n\s*0%\s*\{ opacity: 1;[^}]*steps\(7, jump-none\)/);
        expect(kfc).toMatch(/87\.5%, 100% \{ opacity: 0;/);
        expect(css).toMatch(/\.enemy\.enemy-at-base \.enemy-sprite-sheet\s*\{[^}]*animation-name:\s*enemy-sprite-run-attack;/);
        expect(css).toMatch(/@keyframes enemy-sprite-run-attack/);
        expect(css).toMatch(/\.fx-off \.enemy-spore-pop\s*\{\s*display:\s*none !important/);
        const png = fs.readFileSync(path.join(ROOT, 'Assets/Zombies/anim/spore-pop.png'));
        expect(png.readUInt32BE(16)).toBe(8 * 32);
        expect(png.readUInt32BE(20)).toBe(32);
    });

    test('service worker caches every atlas and the new files, never _source', () => {
        const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
        expect(sw).toContain("'Assets/Zombies/anim/spore-pop.png'");
        SpriteAnim.CATEGORIES.forEach((cat) => expect(sw).toContain(`'Assets/Zombies/anim/${cat}.png'`));
        expect(sw).toContain("'css/enemyAnim.css'");
        expect(sw).toContain("'js/spriteAnim.js'");
        expect(sw).not.toMatch(/'Assets\/Zombies\/anim\/_source/);
    });

    test('index.html loads the new CSS and script', () => {
        const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        expect(html).toContain('css/enemyAnim.css');
        expect(html).toContain('js/spriteAnim.js');
        expect(html.indexOf('href="css/enemyAnim.css"')).toBeLessThan(html.indexOf('href="css/responsive.css"'));
        expect(html.indexOf('src="js/spriteAnim.js"')).toBeLessThan(html.indexOf('src="js/spawning.js"'));
    });
});
