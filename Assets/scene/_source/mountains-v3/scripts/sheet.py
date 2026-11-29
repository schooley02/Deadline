import sys; sys.path.insert(0, '/home/claude/work')
from PIL import Image, ImageDraw, ImageFont
import scene as S
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15)
WK = '/home/claude/work/'
NEW = dict(lane=Image.open(WK + 'code_lane-2track_640x36.png'), yard=Image.open(WK + 'code_lane-yard_360x36.png'), field=Image.open(WK + 'code_village-field_640x78.png'), lane_x0=234)
def sc(W, H, bw, mt=None, **k): return S.scene(W, H, bw, mountains=Image.open(mt).convert('RGBA') if mt else None, **NEW, **k)[0]
def stack(rows, name, crop, scale=1):
    w = (crop[2] - crop[0]) * scale; h = (crop[3] - crop[1]) * scale
    s = Image.new('RGB', (w, (h + 8) * len(rows) - 8), (36, 36, 36)); d = ImageDraw.Draw(s)
    for i, (t, c) in enumerate(rows):
        s.paste(c.convert('RGB').crop(crop).resize((w, h), Image.NEAREST), (0, i * (h + 8)))
        tw = d.textlength(t, font=F); d.rectangle([8, i * (h + 8) + 8, 20 + tw, i * (h + 8) + 32], fill=(0, 0, 0)); d.text((14, i * (h + 8) + 11), t, fill=(255, 255, 255), font=F)
    s.save(name)
if __name__ == '__main__':
    opts = [('NOW', None)] + [(a.split('=')[0], a.split('=')[1]) for a in sys.argv[2:]]
    tag = sys.argv[1]
    stack([(t, sc(1366, 480, 368, m)) for t, m in opts], f'{tag}_laptop.png', (0, 90, 1366, 480))
    stack([(t, sc(800, 306, 188, m)) for t, m in opts], f'{tag}_phone.png', (0, 0, 800, 306))
