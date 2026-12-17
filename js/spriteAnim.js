/**
 * spriteAnim.js — animated zombie sprite sheets ([P2-GAME-010] Stage 2a,
 * 2026-10-12). Replaces the static 64/128px background image + Stage 1 CSS
 * bob with a looping walk / idle / attack cycle from the per-category atlases
 * in Assets/Zombies/anim/ (layout + frame counts: docs/ART_STYLE.md).
 *
 * Design: ALL animation state lives in CSS (css/enemyAnim.css), derived from
 * classes the game already puts on the enemy — `.enemy-at-base` -> attack,
 * `.lurker-parked` (a negative habit parked at the base) -> idle, otherwise walk at ONE
 * speed wherever it stands in the lane (2026-12-17; `urgency-calm` still picks the idle
 * row for a far-out item, but no tier sets a walk rate any more), and `zombie-<category>`
 * picking the atlas. So the only JS job is to give each enemy one child
 * element and keep its scale in sync with the enemy's box width. Category
 * swaps, overdue transitions and restores need no extra hooks.
 *
 * DOM added to an enemy:
 *   <div class="enemy-sprite" style="--sprite-scale:1">      (fixed-size window)
 *     <div class="enemy-sprite-sheet"></div>                 (atlas, slid by steps())
 *     <div class="enemy-spore-pop"></div>                    (effect overlay; css shows it on every zombie's attack since 2026-12-05)
 *   </div>
 *   <span class="enemy-ring"></span>                         (ground ring: selected / started / family)
 * and the `has-anim-sprite` class on the enemy (hides the static fallback
 * background and the Stage 1 bob).
 *
 * Scale: the character is drawn at 128px in each cell, so scale = boxWidth /
 * 128 (tasks/habits 1, sub-tasks 0.5, snapped parents 2).
 */
const SpriteAnim = (() => {
    const CHARACTER_PX = 128;
    const CATEGORIES = [
        'career', 'creativity', 'financial', 'health',
        'lifestyle', 'relationships', 'spirituality', 'other'
    ];

    function scaleForWidth(boxWidthPx) {
        const w = Number(boxWidthPx);
        if (!isFinite(w) || w <= 0) return 1;
        return w / CHARACTER_PX;
    }

    // Idempotent: a second call on the same element only re-syncs the scale.
    // Returns the sprite window element (or null if there's nothing to attach to).
    function attach(enemyEl, boxWidthPx) {
        if (!enemyEl) return null;
        let sprite = enemyEl.querySelector(':scope > .enemy-sprite');
        if (!sprite) {
            sprite = document.createElement('div');
            sprite.className = 'enemy-sprite';
            const sheet = document.createElement('div');
            sheet.className = 'enemy-sprite-sheet';
            sprite.appendChild(sheet);
            const pop = document.createElement('div');
            pop.className = 'enemy-spore-pop';
            pop.setAttribute('aria-hidden', 'true');
            sprite.appendChild(pop);
            enemyEl.insertBefore(sprite, enemyEl.firstChild);
            enemyEl.classList.add('has-anim-sprite');
        }
        // Ground ring under the feet (2026-11-06, docs/ENEMY_HIGHLIGHT_PLAN.md): one child, drawn only when a state
        // class asks for it (css/enemyStatus.css). Appended AFTER the sprite so `firstChild` stays the sprite.
        if (!enemyEl.querySelector(':scope > .enemy-ring')) {
            const ring = document.createElement('span');
            ring.className = 'enemy-ring';
            ring.setAttribute('aria-hidden', 'true');
            enemyEl.appendChild(ring);
        }
        syncScale(enemyEl, boxWidthPx);
        return sprite;
    }

    // Only touches the style when the value actually changed (the loop calls
    // this every 50ms tick for top-level tasks).
    function syncScale(enemyEl, boxWidthPx) {
        if (!enemyEl) return;
        const sprite = enemyEl.querySelector(':scope > .enemy-sprite');
        if (!sprite) return;
        const scale = scaleForWidth(boxWidthPx);
        if (sprite._spriteScale === scale) return;
        sprite._spriteScale = scale;
        sprite.style.setProperty('--sprite-scale', String(scale));
        // The ice overlay (js/iceOverlay.js) scales with the zombie.
        if (typeof IceOverlay !== 'undefined') IceOverlay.syncScale(enemyEl, scale);
    }

    // Warm the browser cache so a freshly spawned zombie doesn't flash blank
    // while its atlas decodes. No-op outside a browser.
    function preload() {
        if (typeof Image === 'undefined') return;
        CATEGORIES.forEach(c => { const img = new Image(); img.src = `Assets/Zombies/anim/${c}.png`; });
        const pop = new Image(); pop.src = 'Assets/Zombies/anim/spore-pop.png';
    }

    // Death animation ([P2-GAME-010] Stage 2b, 2026-10-12): 9 frames, played
    // once at DEATH_FPS, holding the final splat frame (css/enemyAnim.css
    // `.enemy-dying`). Keep DEATH_FPS in sync with that rule.
    // A category can override the frame count (--n-death in css/enemyAnim.css, `death.frames` in its atlas JSON;
    // test/spriteAnim.test.js ties the three together). Since 2026-12-09 none does: every defeat is the 9-frame goo.
    const DEATH_FRAMES = 9;
    const DEATH_FRAMES_BY_CATEGORY = {}; // 2026-12-09: every zombie's defeat is the 9-frame green-goo explosion (Health 12, Career 12 and Financial 17 retired)
    const DEATH_FPS = 12;
    const DEATH_MS = Math.round(DEATH_FRAMES / DEATH_FPS * 1000);

    function deathFramesFor(enemyEl) {
        if (enemyEl && enemyEl.classList) {
            for (const c of CATEGORIES) {
                if (enemyEl.classList.contains(`zombie-${c}`) && DEATH_FRAMES_BY_CATEGORY[c]) return DEATH_FRAMES_BY_CATEGORY[c];
            }
        }
        return DEATH_FRAMES;
    }

    // True when a death animation would actually play: the enemy has an
    // animated sprite and motion isn't switched off (fx 'off' body class or
    // prefers-reduced-motion, same gating as the walk cycle).
    function canPlayDeath(enemyEl) {
        if (!enemyEl || !enemyEl.classList || !enemyEl.classList.contains('has-anim-sprite')) return false;
        if (typeof document !== 'undefined' && document.body && document.body.classList.contains('fx-off')) return false;
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
        return true;
    }

    // Starts the death animation. Returns its duration in ms, or 0 when it
    // can't play (caller then uses the plain fade). Idempotent.
    function playDeath(enemyEl) {
        if (!canPlayDeath(enemyEl)) return 0;
        enemyEl.classList.add('enemy-dying');
        return Math.round(deathFramesFor(enemyEl) / DEATH_FPS * 1000);
    }

    // Re-skin an existing enemy element after its category was edited
    // (2026-10-21). Removes EVERY category-*/zombie-<category> class (the
    // sprite atlas is chosen by the zombie-<category> class, so a leftover
    // old one wins by CSS order and the zombie keeps its old look), then adds
    // the new pair. Deliberately explicit rather than a /zombie-\w+/ regex:
    // that would also strip zombie-sprite / zombie-subtask. No-op on null.
    function setEnemyCategory(enemyEl, category) {
        if (!enemyEl || !enemyEl.classList) return;
        CATEGORIES.forEach(c => enemyEl.classList.remove(`category-${c}`, `zombie-${c}`));
        enemyEl.classList.add(`category-${category}`, `zombie-${category}`);
    }

    return { CHARACTER_PX, CATEGORIES, DEATH_FRAMES, DEATH_FRAMES_BY_CATEGORY, DEATH_FPS, DEATH_MS, deathFramesFor, scaleForWidth, attach, syncScale, preload, canPlayDeath, playDeath, setEnemyCategory };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = SpriteAnim;
}
