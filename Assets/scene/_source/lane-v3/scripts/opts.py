import sys, numpy as np
from PIL import Image
import lane3 as L3, apron as AP, scene as S
def to_img(a): return Image.fromarray(np.clip(a, 0, 255).astype('uint8'), 'RGBA')
def make(far, near, seed=7, **kw):
    a, info = L3.build(far=far, near=near, seed=seed, **kw); a = L3.tufts(a, info, seed, skip_top=(kw.get('top') == 'break'))
    if kw.get('top') == 'break': a = L3.weeds(a, info, seed)
    y, yi = AP.build(a, info)
    return to_img(a), to_img(y), info
def field_haze(k=0.6):
    f = np.array(Image.open(S.A + '/scene/village-field.png').convert('RGBA')).astype(float)
    g = (f[..., 1] > f[..., 0] + 6) & (f[..., 3] > 0)
    # push the grass toward the far-strip tones (lighter, cooler); the darkest rows at the tree line stay
    tgt = f[..., :3] * np.array([1.10, 1.10, 1.20]) + np.array([4, 5, 8])
    w = np.clip((np.arange(f.shape[0])[:, None] - 18) / 14.0, 0, 1) * k
    f[..., :3] = np.where(g[..., None], f[..., :3] * (1 - w[..., None]) + tgt * w[..., None], f[..., :3])
    return to_img(np.round(f))
def sheet(rows, name, crop=(0, 300, 1366, 480), scale=1):
    from PIL import ImageDraw
    w = (crop[2] - crop[0]) * scale; h = (crop[3] - crop[1]) * scale
    s = Image.new('RGB', (w, (h + 6) * len(rows) - 6), (40, 40, 40)); d = ImageDraw.Draw(s)
    for i, (t, c) in enumerate(rows):
        im = c.convert('RGB').crop(crop).resize((w, h), Image.NEAREST); s.paste(im, (0, i * (h + 6)))
        d.rectangle([6, i * (h + 6) + 6, 16 + 6.3 * len(t), i * (h + 6) + 23], fill=(0, 0, 0)); d.text((10, i * (h + 6) + 9), t, fill=(255, 255, 255))
    s.save(name)
if __name__ == '__main__':
    cur, _ = S.scene(1366, 480, 368)
    A = make((10, 13), (29, 33), top='break', brk_line=6.0)
    C = make((9, 14), (28, 34), top='break', brk_line=5.0)
    sa, _ = S.scene(1366, 480, 368, lane=A[0], yard=A[1], lane_x0=234)
    sb, _ = S.scene(1366, 480, 368, lane=A[0], yard=A[1], lane_x0=234, field=field_haze())
    sc, _ = S.scene(1366, 480, 368, lane=C[0], yard=C[1], lane_x0=234)
    rows = [('NOW', cur), ('A', sa), ('B = A + far field hazed', sb), ('C medium ruts', sc)]
    sheet(rows, 'sheet_full.png')
    bare = lambda **k: S.scene(1366, 480, 368, zombies=False, barricade=None, **k)[0]
    rows2 = [('NOW', bare()), ('A', bare(lane=A[0], yard=A[1], lane_x0=234)), ('B', bare(lane=A[0], yard=A[1], lane_x0=234, field=field_haze())), ('C', bare(lane=C[0], yard=C[1], lane_x0=234))]
    sheet(rows2, 'sheet_join.png', crop=(260, 372, 810, 480), scale=3)
    sheet(rows2, 'sheet_vil.png', crop=(520, 340, 1070, 480), scale=3)
    sheet(rows2, 'sheet_bare.png')
