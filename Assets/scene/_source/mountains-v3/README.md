# Mountains v3 (2026-11-29, Claude app session, Fable 5.2; Jeremy picked each step)

ART DONE and WIRED 2026-11-29 (sw v453; DECISIONS 2026-11-29 "mountains v3"; docs/ART_STYLE.md "Mountains v3").
In the game: `Assets/scene/mountains.png` = `mountains_final_pixellab_1280x240.png`. The v2 file it replaces is kept as `mountains_v2_2026-11-26.png`.

What Jeremy picked:
1. Round 1 (`mocks/round1_*`): A (v2-style range, soft light) / B (same, bolder light) / C (fewer, bigger massifs). Leaned to **C**, with the snow caps
   a little bigger and a peak in the empty gap behind the tree line on small devices.
2. The gap was the moon valley (tile col 270) repeating 640 px to the left, so the tile became **1280 wide** with one valley (`massif2` layout).
3. Round 2 (`mocks/round2_*`): code version vs PixelLab redraw. Picked **2, the PixelLab redraw**.
5. Round 4 (`mocks/round4_*`): snow caps "mostly on the higher peaks": a snowline at about row 64 (`scripts/snowline.py`); the version before it is
   `mountains_before-snowline_1280x240.png`. The gallery halves below were replaced with this final.
4. Round 3 (`mocks/round3_*`): the left shoulder of the massif at col ~770 looked cut off (a vertical wall); eased into a slope and that window redrawn.

Files: `mountains_code_1280x240.png` (the code layout the redraw follows), `option_*_640x240.png` (round-1 options),
`pixellab/` (the four 352x176 windows sent, `seg*_in.png`, and their redraws, seeds 7100-7103; `fix_in.png` / `fix_0.png` = the shoulder window,
cols 594-945, seed 7102), `scripts/` (see ART_STYLE "Mountains v3"; paths inside are the session's, a record, not runnable as is; the PixelLab
key is read from the session workspace and never stored here).

CSS: `.scene-mountains` `background-size: 1280px 240px`, `background-position: right calc(var(--moon-right, 30px) + 29px - 1010px) top 0`.

PixelLab gallery (the final, as two 640x240 halves; the gallery caps width at 1024): left half `d9e5fd17-cbb7-4cf9-abff-e8f1ac823318`, right half `6fe44d3b-ce8e-4348-baa6-39a07a32ce25`.
