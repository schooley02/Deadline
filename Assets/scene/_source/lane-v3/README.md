# Lane art v3 (2026-11-29, Claude app session, Fable 5.2 then Opus 5.5; Jeremy picked each step)

ART DONE and WIRED 2026-11-29 (sw v452; DECISIONS 2026-11-29 "lane art v3"; docs/ART_STYLE.md "Lane art v3").

Jeremy: the lane "abruptly ends into the church dirt", the tire marks were too wide, and the lane should read as further in front of the village ground.

What he picked (round 1 = `mocks/round1_*`, round 2 = `mocks/round2_*`):
1. **A** narrow ruts: far rut art rows 10-13 (4 rows), near rut rows 29-33 (5 rows) of the 36-row strip (were ~7 and ~10 rows). Over C (medium).
2. **B** depth: a darker roadside-grass shoulder along the lane's far edge (the break line at row ~6, tall dark blades standing on it) with a
   flat far-grass strip above it, PLUS the village field (`village-field.png`) hazed lighter and cooler toward the lane. Over A (shoulder only).
3. The dark roadside line: "good". The church join: "looks good" (the ruts run on into the dirt as tapering tongues, gravel -> dirt; the grass
   breaks up into clumps and loose tufts on the apron).
4. **Code version** over the PixelLab redraw (`pixellab/`: lane halves seeds 6102 + 6111, yard seed 6201; PixelLab caps width at 512, so the lane
   was redrawn as two 352-wide overlapping halves and blended).

Files (all in the game under `Assets/scene/`):
- `code_lane-2track_640x36.png` = `lane-2track.png`; `code_storm-lane-2track_640x36.png` = `storm-lane-2track.png` (wet tone + 8 puddles in the
  ruts, only in lane cols 300-639 and 0-39; cols 40-299 sit under the barricade / apron).
- `code_lane-yard_360x36.png` = `lane-yard.png` (was 280x36: the old yard's 280 cols plus the apron); `code_storm-lane-yard_360x36.png` =
  `storm-lane-yard.png` (the old storm yard where the old dry pixel is unchanged, wet tone elsewhere).
- `code_village-field_640x78.png` = `village-field.png` (option B grass, hazed lighter/cooler from row 18 down).
- Alignment: yard col i sits on lane col i - 75 (landscape: yard at --base-w - 384, lane at --base-w - 234, both 2x; strip: -192 / -117, 1:1).

Scripts (`scripts/`; paths inside are the session's, a record, not runnable as is): `lane3.py` (lane strip), `apron.py` (yard + apron),
`opts.py` (options, field haze), `finals.py` (dry + storm finals), `scene.py` (scene compositor for mocks), `present.py` / `compare.py`
(mock sheets), `plrun.py` / `plassemble.py` (PixelLab calls; the key is read from the session workspace, never stored here).

PixelLab gallery (code finals, `save-to-asset`): lane dry `987f882b-075a-4e91-9e9e-1cd2087a3041`, yard dry `367d2eff-b0a8-4d03-8213-ae439d06fb01`,
lane storm `62977ec3-e2d5-477d-b7f3-b4e79e435154`, yard storm `ee665d0e-02a4-44f8-bf6c-977c0fd7f23d`, field `f5a5b895-216c-4505-be0b-066f7448a478`.
