/**
 * sw.js — PWA installable-shell service worker (2026-07-20,
 * MOBILE_PWA_PLAN.md sub-session 3). Installable-shell scope only, per
 * Jeremy's call (see DECISIONS.md session 74): cache the app shell for
 * offline load + "Add to Home Screen." NO background sync, NO game-state
 * caching/reconciliation — the game is already localStorage-only
 * client-side, so real save data is never touched by this file.
 *
 * Strategy: cache-first for every shell asset (this app has no backend API
 * to go stale against — script.js/css/js are the whole "backend"), with a
 * network fallback + install-time cache so first load online still works
 * offline afterward.
 *
 * BUMP CACHE_NAME on any shell-file change (new/removed <script>/<link>,
 * edited CSS/JS) so returning users pick up the update instead of serving a
 * stale cached shell forever — the whole point of a version string here.
 */
const CACHE_NAME = 'deadline-shell-v480';

const APP_SHELL = [
    './',
    'index.html',
    'manifest.json',
    'script.js',

    // css/*.css — exact list from index.html's <link> tags (2026-07-20).
    'css/base.css',
    'css/gameCanvas.css',
    'css/enemySprites.css',
    'css/enemyStatus.css',
    'css/agendaList.css',
    'css/startedMarker.css',
    'css/fabMenu.css',
    'css/managementWindows.css',
    'css/forms.css',
    'css/routineViews.css',
    'css/modal.css',
    'css/popups.css',
    'css/checkIn.css',
    'css/frozenNotice.css',
    'css/shop.css',
    'css/stats.css',
    'css/settings.css',
    'css/gameOverReview.css',
    'css/heroes.css',
    'css/heroSpotlight.css',
    'css/heroTray.css',
    'css/goalsPane.css',
    'css/levelPanel.css',
    'css/mood.css',
    'css/journal.css',
    'css/villageCard.css',
    'css/villagePanel.css',
    'css/memorialPanel.css',
    'css/markerPanel.css',
    'css/howItWorks.css',
    'css/barricade.css',
    'css/prioritySlots.css',
    'css/basePanel.css',
    'css/timeSlider.css',
    'css/dayPager.css',
    'css/viewTimeLook.css',
    'css/enemyAnim.css',
    'css/enemyIce.css',
    'css/graveyard.css',
    'css/village.css',
    'css/climate.css',
    'css/weatherPanel.css',
    'css/devPanel.css',
    'css/glanceStrip.css',
    'css/responsive.css',

    // js/*.js + js/ui/*.js — exact list from index.html's <script> tags
    // (2026-07-20). Keep in sync if index.html's load order ever changes.
    'js/config.js',
    'js/listOrder.js',
    'js/layout.js',
    'js/sceneScale.js',
    'js/graveyardLayout.js',
    'js/villageLayout.js',
    'js/settings.js',
    'js/mood.js',
    'js/moodHelp.js',
    'js/journal.js',
    'js/runStats.js',
    'js/runCarryover.js',
    'js/dailyRecord.js',
    'js/goalCheck.js',
    'js/anytimeCheck.js',
    'js/villageProgress.js',
    'js/memorial.js',
    'js/momentum.js', // defended-night rule + Nights Survived (2026-11-11, Momentum Build A)
    'js/milestoneMarkers.js', // milestone marker rule (2026-11-08)
    'js/villageDrops.js',
    'js/runClimate.js',
    'js/skyPick.js',
    'js/rainSim.js',
    'js/devDemo.js',
    'js/achievements.js',
    'js/schedule.js',
    'js/dayRollover.js',
    'js/persistence.js',
    'js/clock.js',
    'js/movement.js',
    'js/timeSlider.js',
    'js/viewTimeLook.js',
    'js/spriteAnim.js',
    'js/spawning.js',
    'js/damage.js',
    'js/progression.js',
    'js/heroes.js',
    'js/economy.js',
    'js/pointsInfo.js',
    'js/pushback.js',
    'js/notNeeded.js',
    'js/shop.js',
    'js/raiders.js', // pure raider rules + item earn log (2026-12-01, Raider Build A)
    'js/baseModel.js',
    'js/frozenSlots.js',
    'js/habits.js',
    'js/routines.js',
    'js/dayPager.js',
    'js/theme.js',
    'js/goalMetrics.js',
    'js/goals.js',
    'js/prioritySlots.js',
    'js/items.js',
    'js/state.js',
    'js/timerSessions.js',
    'js/ice.js',
    'js/family.js',
    'js/iceOverlay.js',
    'js/timer.js',
    'js/startedMarker.js',
    'js/rowFocus.js',
    'js/priorityGroup.js',
    'js/enemyRing.js',
    'js/ui/timerView.js',
    'js/loop.js',
    'js/ui/modal.js',
    'js/ui/journalView.js',
    'js/ui/dialog.js',
    'js/ui/hud.js',
    'js/ui/fabMenu.js',
    'js/ui/managementWindows.js',
    'js/ui/shopView.js',
    'js/ui/statsView.js',
    'js/ui/settingsView.js',
    'js/ui/gameOverView.js',
    'js/ui/forms.js',
    'js/ui/sessionsView.js',
    'js/ui/pushbackHelp.js',
    'js/ui/howItWorks.js',
    'js/ui/prioritySlotsView.js',
    'js/ui/popups.js',
    'js/ui/checkIn.js',
    'js/ui/frozenNotice.js',
    'js/ui/agendaList.js',
    'js/ui/routineViews.js',
    'js/ui/heroes.js',
    'js/ui/heroSpotlight.js',
    'js/ui/heroTray.js',
    'js/ui/goalsPane.js',
    'js/ui/goalCard.js',
    'js/ui/goalForm.js',
    'js/ui/finishedGoalForm.js',
    'js/ui/moodView.js',
    'js/ui/levelPanel.js',
    'js/ui/basePanel.js',
    'js/ui/viewTimeLookView.js',
    'js/ui/timeSliderView.js',
    'js/ui/nightsSurvivedView.js',
    'js/ui/barricadeWindow.js',
    'js/ui/barricadeView.js', // the barricade on the canvas (2026-11-11, Momentum Build C)
    'js/ui/graveyardView.js',
    'js/ui/villageView.js',
    'js/ui/climateView.js',
    'js/ui/rainFx.js',
    'js/ui/canvasThump.js',
    'js/ui/weatherPanel.js',
    'js/ui/devPanel.js',
    'js/ui/villageCard.js',
    'js/ui/villagePanel.js',
    'js/ui/memorialPanel.js',
    'js/ui/markerPanel.js',
    'js/ui/hudButtons.js',
    'js/ui/ghostCard.js',
    'js/ui/dayPagerView.js',
    'js/IdCounter.js',

    // Runtime art actually used by the game (Zombies + Base sprite states +
    // the PWA icons). Deliberately NOT a blanket Assets/* cache — the
    // Assets/ folder also holds .psd/reference files (see CLAUDE.md
    // "Never open .pdf/.psd/..." rule) that are never fetched at runtime
    // and shouldn't be shipped to every installed client.
    'Assets/Barricade/barricade_none.png', // PixelLab art (2026-11-12); all four tiers are 80x152
    'Assets/Barricade/barricade_partial.png', // PixelLab art (2026-11-12)
    'Assets/Barricade/barricade_solid.png', // PixelLab art (2026-11-12)
    'Assets/Barricade/barricade_reinforced.png', // PixelLab art (2026-11-12)
    'Assets/Base/base_000.png',
    'Assets/Base/base_000_anim.png',
    'Assets/Base/base_025.png',
    'Assets/Base/base_025_anim.png',
    'Assets/Base/base_025_attack.png',
    'Assets/Base/base_025_smoke_layer.png',
    'Assets/Base/base_050.png',
    'Assets/Base/base_050_anim.png',
    'Assets/Base/base_050_attack.png',
    'Assets/Base/base_075.png',
    'Assets/Base/base_075_anim.png',
    'Assets/Base/base_075_attack.png',
    'Assets/Base/base_100.png',
    'Assets/Base/base_100_anim.png',
    'Assets/Base/base_100_attack.png',
    'Assets/Effects/ice/ice_form.png',
    'Assets/Effects/ice/ice_hold.png',
    'Assets/Effects/ice/ice_hold_cracked.png',
    'Assets/Effects/ice/ice_burst.png',
    'Assets/Zombies/career-zombie.png',
    'Assets/Zombies/career-zombie-64.png',
    'Assets/Zombies/creativity-zombie.png',
    'Assets/Zombies/creativity-zombie-64.png',
    'Assets/Zombies/financial-zombie.png',
    'Assets/Zombies/financial-zombie-64.png',
    'Assets/Zombies/health-zombie.png',
    'Assets/Zombies/health-zombie-64.png',
    'Assets/Zombies/lifestyle-zombie.png',
    'Assets/Zombies/lifestyle-zombie-64.png',
    'Assets/Zombies/other-zombie.png',
    'Assets/Zombies/other-zombie-64.png',
    'Assets/Zombies/relationships-zombie.png',
    'Assets/Zombies/relationships-zombie-64.png',
    'Assets/Zombies/spiritual-zombie.png',
    'Assets/Zombies/spiritual-zombie-64.png',
    // Animated sprite atlases ([P2-GAME-010] Stage 2a). NOT anim/_source/ (reference only).
    'Assets/Zombies/anim/career.png',
    'Assets/Zombies/anim/creativity.png',
    'Assets/Zombies/anim/financial.png',
    'Assets/Zombies/anim/health.png',
    'Assets/Zombies/anim/spore-pop.png',
    'Assets/Zombies/anim/lifestyle.png',
    'Assets/Zombies/anim/relationships.png',
    'Assets/Zombies/anim/spirituality.png',
    'Assets/Zombies/anim/other.png',
    // Hero art (HERO_SPOTLIGHT_PLAN sub-session 4, 2026-10-25): atlas + 32x32 head crop per art category.
    'Assets/Heroes/anim/other.png',
    'Assets/Heroes/other-head.png',
    'Assets/Heroes/anim/spirituality.png',
    'Assets/Heroes/spirituality-head.png',
    'Assets/Heroes/anim/relationships.png',
    'Assets/Heroes/relationships-head.png',
    'Assets/Heroes/anim/lifestyle.png',
    'Assets/Heroes/lifestyle-head.png',
    'Assets/Heroes/anim/health.png',
    'Assets/Heroes/health-head.png',
    'Assets/Heroes/anim/financial.png',
    'Assets/Heroes/financial-head.png',
    'Assets/Heroes/anim/creativity.png',
    'Assets/Heroes/creativity-head.png',
    'Assets/Heroes/anim/career.png',
    'Assets/Heroes/career-head.png',
    // Lane art (2026-11-22): two-track gravel lane + churchyard, dry + storm; ONE set of 640x36 / 280x36 files, drawn 2x in landscape (css/gameCanvas.css, css/climate.css) and 1:1 on the portrait strip (css/glanceStrip.css). The *-strip.png lane files are unused. NOT the old floor-tile / strip-floor files (kept on disk, unused) or scene/_source/.
    'Assets/Village/punctuality_t1.png',
    'Assets/Village/punctuality_t2.png',
    'Assets/Village/punctuality_t3.png',
    'Assets/Village/punctuality_t4.png',
    'Assets/Village/punctuality_t5.png',
    'Assets/Village/defense_t1.png',
    'Assets/Village/defense_t2.png',
    'Assets/Village/defense_t3.png',
    'Assets/Village/defense_t4.png',
    'Assets/Village/defense_t5.png',
    'Assets/Village/slain_t1.png',
    'Assets/Village/slain_t2.png',
    'Assets/Village/slain_t3.png',
    'Assets/Village/slain_t4.png',
    'Assets/Village/slain_t5.png',
    'Assets/Village/nights_t1.png',
    'Assets/Village/nights_t2.png',
    'Assets/Village/nights_t3.png',
    'Assets/Village/nights_t4.png',
    'Assets/Village/nights_t5.png',
    'Assets/Village/lurkers_t1.png',
    'Assets/Village/lurkers_t2.png',
    'Assets/Village/lurkers_t3.png',
    'Assets/Village/lurkers_t4.png',
    'Assets/Village/lurkers_t5.png',
    'Assets/Village/heroes_t1.png',
    'Assets/Village/heroes_t2.png',
    'Assets/Village/heroes_t3.png',
    'Assets/Village/heroes_t4.png',
    'Assets/Village/heroes_t5.png',
    'Assets/Village/habits_t1.png',
    'Assets/Village/habits_t2.png',
    'Assets/Village/habits_t3.png',
    'Assets/Village/habits_t4.png',
    'Assets/Village/habits_t5.png',
    'Assets/Village/bestdays_t1.png', // Water tower, 128x208 (2026-11-25; was the windmill placeholder)
    'Assets/Village/bestdays_t2.png',
    'Assets/Village/bestdays_t3.png',
    'Assets/Village/bestdays_t4.png',
    'Assets/Village/bestdays_t5.png',
    'Assets/Village/goals_t1.png', // Lab, 160x160 (2026-11-26; art from _source/lab-3q/ship)
    'Assets/Village/goals_t2.png',
    'Assets/Village/goals_t3.png',
    'Assets/Village/goals_t4.png',
    'Assets/Village/goals_t5.png',
    'Assets/Village/memorial_t1.png', // Memorial obelisk (2026-11-08)
    'Assets/Village/memorial_t2.png',
    'Assets/Village/memorial_t3.png',
    'Assets/Village/memorial_t4.png',
    'Assets/Village/memorial_t5.png',
    'Assets/scene/lane-2track.png',
    'Assets/scene/lane-yard.png',
    'Assets/scene/storm-lane-2track.png',
    'Assets/scene/storm-lane-yard.png',
    'Assets/scene/storm-graveyard-ground.png',
    'Assets/scene/clouds-tile.png',
    'Assets/scene/fog-tile.png',
    'Assets/scene/moon.png',
    'Assets/scene/mountains.png', // backdrop (2026-11-07)
    'Assets/scene/treeline.png',
    'Assets/scene/village-field.png',
    'Assets/scene/village-pad.png', // asphalt under the village (2026-11-26)
    'Assets/scene/village-road.png', // road into town + its two signs (2026-11-26)
    'Assets/scene/village-stop-sign.png',
    'Assets/scene/village-traffic-light.png',
    // contact shadows under the village buildings (2026-11-26), one per building per star
    'Assets/Village/shadows/bestdays_t1.png',
    'Assets/Village/shadows/bestdays_t2.png',
    'Assets/Village/shadows/bestdays_t3.png',
    'Assets/Village/shadows/bestdays_t4.png',
    'Assets/Village/shadows/bestdays_t5.png',
    'Assets/Village/shadows/defense_t1.png',
    'Assets/Village/shadows/defense_t2.png',
    'Assets/Village/shadows/defense_t3.png',
    'Assets/Village/shadows/defense_t4.png',
    'Assets/Village/shadows/defense_t5.png',
    'Assets/Village/shadows/goals_t1.png',
    'Assets/Village/shadows/goals_t2.png',
    'Assets/Village/shadows/goals_t3.png',
    'Assets/Village/shadows/goals_t4.png',
    'Assets/Village/shadows/goals_t5.png',
    'Assets/Village/shadows/habits_t1.png',
    'Assets/Village/shadows/habits_t2.png',
    'Assets/Village/shadows/habits_t3.png',
    'Assets/Village/shadows/habits_t4.png',
    'Assets/Village/shadows/habits_t5.png',
    'Assets/Village/shadows/heroes_t1.png',
    'Assets/Village/shadows/heroes_t2.png',
    'Assets/Village/shadows/heroes_t3.png',
    'Assets/Village/shadows/heroes_t4.png',
    'Assets/Village/shadows/heroes_t5.png',
    'Assets/Village/shadows/lurkers_t1.png',
    'Assets/Village/shadows/lurkers_t2.png',
    'Assets/Village/shadows/lurkers_t3.png',
    'Assets/Village/shadows/lurkers_t4.png',
    'Assets/Village/shadows/lurkers_t5.png',
    'Assets/Village/shadows/nights_t1.png',
    'Assets/Village/shadows/nights_t2.png',
    'Assets/Village/shadows/nights_t3.png',
    'Assets/Village/shadows/nights_t4.png',
    'Assets/Village/shadows/nights_t5.png',
    'Assets/Village/shadows/punctuality_t1.png',
    'Assets/Village/shadows/punctuality_t2.png',
    'Assets/Village/shadows/punctuality_t3.png',
    'Assets/Village/shadows/punctuality_t4.png',
    'Assets/Village/shadows/punctuality_t5.png',
    'Assets/Village/shadows/slain_t1.png',
    'Assets/Village/shadows/slain_t2.png',
    'Assets/Village/shadows/slain_t3.png',
    'Assets/Village/shadows/slain_t4.png',
    'Assets/Village/shadows/slain_t5.png',
    'Assets/scene/graveyard-ground.png', // graveyard v3 (2026-11-23): flat ground + back fence + front fence, shown at 2x
    'Assets/scene/graveyard-fence-back.png',
    'Assets/scene/graveyard-fence-front.png',
    'Assets/scene/headstone-0.png', // milestone markers (Headstones v2, 24x24 shown at 2x, 2026-11-23): cross, flat marker, rough stone, granite, marble
    'Assets/scene/headstone-1.png',
    'Assets/scene/headstone-2.png',
    'Assets/scene/headstone-3.png',
    'Assets/scene/headstone-4.png',
    'Assets/fonts/press-start-2p-latin-400-normal.woff2',
    'Assets/icons/icon-192.png',
    'Assets/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            // cache:'reload' bypasses the browser's HTTP cache. GitHub Pages sends
            // max-age=600, so a plain addAll() within 10 min of a deploy copied
            // the OLD css/js into the NEW cache (new version number, old files).
            .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    // Only handle same-origin GETs — anything else (POST, cross-origin,
    // devtools requests) passes straight through to the network untouched.
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;

    event.respondWith(
        caches.match(event.request).then((cached) => {
            if (cached) return cached;
            return fetch(event.request).then((response) => {
                // Cache-as-you-go for anything not in the install-time list
                // (e.g. a future asset), so a SECOND offline visit after a
                // successful online one still finds it. Only cache OK
                // responses to avoid poisoning the cache with 404s.
                if (response && response.status === 200) {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
                }
                return response;
            }).catch(() => {
                // Offline + not cached + it's a navigation request: fall
                // back to the shell so the app still boots (it reads its
                // own save from localStorage once script.js runs).
                if (event.request.mode === 'navigate') {
                    return caches.match('index.html');
                }
                return undefined;
            });
        })
    );
});
