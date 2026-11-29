from PIL import Image
import present as PR, scene as S
fld = Image.open('code_village-field_640x78.png')
def L(pre, storm=False, **k):
    n = 'storm-' if storm else ''
    return S.scene(1366, 480, 368, lane=Image.open(f'{pre}_{n}lane-2track_640x36.png'), yard=Image.open(f'{pre}_{n}lane-yard_360x36.png'), field=fld, lane_x0=234, **k)[0]
NB = dict(zombies=False, barricade=None)
PR.stack([('NOW', S.scene(1366,480,368)[0]), ('1  code version', L('code')), ('2  PixelLab redraw', L('pl'))], 'cmp_1_laptop.png', (0, 250, 1366, 480))
PR.stack([('1  code', L('code', **NB)), ('2  PixelLab', L('pl', **NB))], 'cmp_2_zoom.png', (300, 384, 900, 480), 3)
PR.stack([('1  code, storm', L('code', True)), ('2  PixelLab, storm', L('pl', True))], 'cmp_3_storm.png', (0, 250, 1366, 480))
