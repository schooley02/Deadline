import sys, json, base64, io, time, urllib.request, concurrent.futures as cf
from PIL import Image
KEY = open('/home/claude/.plkey').read().strip(); API = 'https://api.pixellab.ai/v2'
def call(path, body=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None, method='POST' if body is not None else 'GET',
                                 headers={'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=120) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, {'error': e.read().decode()[:600]}
def b64(im):
    b = io.BytesIO(); im.save(b, 'PNG'); return {'type': 'base64', 'base64': base64.b64encode(b.getvalue()).decode(), 'format': 'png'}
def balance(): return call('/balance')[1]['subscription']['generations']
DESC = {
 'lane': ("Repaint this rough layout as finished, detailed pixel art, keeping the exact layout, shapes, proportions and framing: a dark grassy field "
          "at night seen from a low side angle, crossed by two narrow worn tire tracks of packed grey gravel running left to right, with a strip of "
          "dark grass between them and a line of taller dark roadside grass along the top. Calm flat tones in soft clumps, small separate grass tufts, "
          "a few separate small pebbles in the tracks. Muted, desaturated, moonlit, dark, gritty, realistic, not cartoonish, no speckle noise. Keep the "
          "track positions and widths exactly. No puddles, no objects, no people, no outline, no glow."),
 'yard': ("Repaint this rough layout as finished, detailed pixel art, keeping the exact layout, shapes, proportions and framing: on the left, bare trampled "
          "dark dirt of a churchyard; on the right, a dark grassy field with two narrow worn gravel tire tracks that run into the dirt and fade into it, "
          "the grass breaking up into small clumps and tufts where it meets the dirt. Calm flat tones, a few separate small stones, faint scuffs. Muted, "
          "desaturated, moonlit, dark, gritty, realistic, not cartoonish, no speckle noise. No puddles, no objects, no outline, no glow."),
}
def run(kind, seed, im):
    w, h = im.size
    st, r = call('/edit-images-v2', {'method': 'edit_with_text', 'edit_images': [{'image': b64(im), 'width': w, 'height': h}],
                                    'image_size': {'width': w, 'height': h}, 'description': DESC[kind], 'seed': seed, 'no_background': False})
    if st not in (200, 202): return seed, 'ERR %s %s' % (st, r)
    job = r.get('background_job_id')
    if not job: return seed, r
    for _ in range(100):
        time.sleep(6); st, j = call('/background-jobs/' + job)
        if j.get('status') == 'completed': return seed, j['last_response']
        if j.get('status') == 'failed': return seed, 'FAILED %s' % json.dumps(j)[:400]
    return seed, 'TIMEOUT'
def save_images(lr, name):
    out = []
    def walk(o):
        if isinstance(o, dict):
            if 'base64' in o and isinstance(o['base64'], str): out.append(o['base64'])
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(lr)
    for i, s in enumerate(out):
        Image.open(io.BytesIO(base64.b64decode(s))).save(f'{name}_{i}.png')
    return len(out)
if __name__ == '__main__':
    kind, src = sys.argv[1], sys.argv[2]; seeds = [int(s) for s in sys.argv[3:]]
    im = Image.open(src).convert('RGBA'); bg = Image.new('RGBA', im.size, (26, 24, 48, 255)); bg.alpha_composite(im)
    b0 = balance()
    with cf.ThreadPoolExecutor(len(seeds)) as ex:
        for seed, lr in ex.map(lambda s: run(kind, s, bg.convert('RGB')), seeds):
            if isinstance(lr, str): print(seed, lr); continue
            print(seed, 'saved', save_images(lr, f'pl/{kind}_{seed}'))
    print('used', b0 - balance(), 'left', balance())
