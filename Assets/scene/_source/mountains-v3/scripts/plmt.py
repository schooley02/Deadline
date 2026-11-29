import sys, random, concurrent.futures as cf
sys.path.insert(0, '/home/claude/work')
import numpy as np
from PIL import Image
import plrun as P
SKY = (41, 45, 76); SEG, OV, HH = 352, 32, 176
P.DESC['mt'] = ("Repaint this rough layout as finished, detailed pixel art, keeping the exact layout, silhouettes, proportions and framing: a rugged snow-capped "
                "mountain range at night under moonlight coming from the upper right, seen from far away against a plain dark blue night sky. Sharp rocky ridges "
                "branching down from each summit, gullies between them, moonlit faces on the right of each ridge and deep shadow faces on the left, snow caps with "
                "streaks of snow running down the gullies, darker lower foothills in front. Muted blue-violet palette, flat clean tones, crisp pixel clusters, "
                "realistic, gritty, not cartoonish, no dithering, no speckle noise, no outline. Keep the sky plain and empty: no stars, no moon, no clouds, no trees.")
def segs(W): return [(-OV // 2 + i * (SEG - OV), ) for i in range(W // (SEG - OV))]
if __name__ == '__main__':
    src = np.array(Image.open(sys.argv[1]).convert('RGBA')); W = src.shape[1]; seed0 = int(sys.argv[2])
    bg = np.zeros((HH, W, 3), np.uint8); bg[:] = SKY; m = src[:HH, :, 3] > 0; bg[m] = src[:HH][m][:, :3]
    starts = [s for (s,) in segs(W)]; ims = []
    for i, s in enumerate(starts):
        idx = [(s + k) % W for k in range(SEG)]; im = Image.fromarray(bg[:, idx], 'RGB'); im.save(f'pl/seg{i}_in.png'); ims.append(im)
    b0 = P.balance()
    with cf.ThreadPoolExecutor(len(ims)) as ex:
        res = list(ex.map(lambda t: P.run('mt', seed0 + t[0], t[1]), enumerate(ims)))
    for i, (seed, lr) in enumerate(res):
        if isinstance(lr, str): print(seed, lr[:300]); continue
        print(seed, 'saved', P.save_images(lr, f'pl/seg{i}_{seed}'))
    print('used', b0 - P.balance(), 'left', P.balance())
