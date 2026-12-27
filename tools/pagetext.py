"""Erases the printed text on book pages once and writes the text layout for the app.

Run: python3 tools/pagetext.py   (needs opencv-python-headless, pillow; fonts in /tmp/fonts/out)
Writes public/m/t/<page>.jpg (the text area with the text removed) and src/texts.ts.
"""
import json, os, re, sys
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(__file__))
from pagetext_spec import PAGES, TEMPLATE, ERASE, RED, LIGHT, BIG, PLAIN

ROOT = os.path.join(os.path.dirname(__file__), '..')
FONTS = os.environ.get('FONTS', '/tmp/fonts/out')
FONT_FILE = {'serif': 'serif.ttf', 'sans': 'sans.ttf', 'cond': 'cond.ttf', 'condb': 'condb.ttf', 'wide': 'wide.ttf', 'serifi': 'serifi.ttf'}
_fc = {}
def font(kind, px):
    k = (kind, round(px * 4) / 4)
    if k not in _fc: _fc[k] = ImageFont.truetype(os.path.join(FONTS, FONT_FILE[kind]), k[1])
    return _fc[k]

def forms(n):
    # template names only (the app does the real declension)
    return {'Айару': {'N': 'Айару', 'gen': 'Айарудың', 'dat': 'Айаруға', 'acc': 'Айаруды', 'da': 'да'},
            'Санжар': {'N': 'Санжар', 'gen': 'Санжардың', 'dat': 'Санжарға', 'acc': 'Санжарды', 'da': 'да'},
            'Айдай': {'N': 'Айдай', 'gen': 'Айдайдың', 'dat': 'Айдайға', 'acc': 'Айдайды', 'lat': 'Ayday', 'da': 'да'},
            'Алихан': {'N': 'Алихан', 'gen': 'Алиханның', 'dat': 'Алиханға', 'acc': 'Алиханды', 'da': 'да'},
            'Аңсар': {'N': 'Аңсар', 'gen': 'Аңсардың', 'dat': 'Аңсарға', 'acc': 'Аңсарды', 'ins': 'Аңсармен', 'da': 'да'}}[n]

def fill(t, f):
    return re.sub(r'\{N(?::(\w+))?\}|\{da\}', lambda m: f['da'] if m.group(0) == '{da}' else f[m.group(1) or 'N'], t)

def bands(mask, n):
    """Text rows: natural bands between empty rows, thin bits merged, tall bands split, until there are n."""
    rows = mask.sum(1).astype(float)
    on = rows > rows.max() * 0.06  # stray bits of the drawing give a few pixels per row, text gives many
    out, st = [], None
    for r, v in enumerate(list(on) + [False]):
        if v and st is None: st = r
        elif not v and st is not None: out.append([st, r]); st = None
    # bits of the frame above or below the text: little ink
    ink = lambda bd: rows[bd[0]:bd[1]].sum()
    while len(out) > n:
        med = sorted(ink(b) for b in out)[len(out) // 2]
        mh = sorted(b - a for a, b in out)[len(out) // 2]
        weak = lambda bd: ink(bd) < med * 0.3 and bd[1] - bd[0] < mh * 0.6
        if weak(out[0]): out.pop(0)
        elif weak(out[-1]): out.pop()
        else: break
    while True:
        hs = [b - a for a, b in out]
        med = sorted(hs)[len(hs) // 2]
        thin = [i for i, h in enumerate(hs) if h < med * 0.45]
        if not thin or len(out) < 2: break
        i = thin[0]
        gp = out[i][0] - out[i - 1][1] if i > 0 else 1e9
        gn = out[i + 1][0] - out[i][1] if i + 1 < len(out) else 1e9
        j = i - 1 if gp <= gn else i + 1
        out[min(i, j)] = [min(out[i][0], out[j][0]), max(out[i][1], out[j][1])]; del out[max(i, j)]
    while len(out) < n:
        i = max(range(len(out)), key=lambda k: out[k][1] - out[k][0])
        a, b = out[i]; h = b - a
        lo, hi = a + int(h * 0.25), b - int(h * 0.25)
        c = lo + int(np.argmin(rows[lo:hi]))
        out[i:i + 1] = [[a, c], [c, b]]
    # tighten each band to its ink
    res = []
    cuts = [0] + [(out[i][1] + out[i + 1][0]) // 2 for i in range(len(out) - 1)] + [len(rows)]
    for i, (a, b) in enumerate(out):
        a = max(cuts[i], a - 6); b = min(cuts[i + 1], b + 6)
        r = np.where(rows[a:b] > 2)[0]
        if not len(r): r = np.array([0, b - a - 1])
        res.append([a + int(r[0]), a + int(r[-1]) + 1])
    return res

def process(name, kind, region, text, report):
    pre = name.split('_')[0]
    tf = forms(TEMPLATE[pre])
    lines = text.split('\n')
    bold = [l.startswith('**') for l in lines]
    lines = [l[2:] if l.startswith('**') else l for l in lines]
    im = cv2.imread(os.path.join(ROOT, 'public/m', name.split('~')[0] + '.jpg'))  # name~2 = a second text block on the page
    x0, y0, x1, y1 = region[:4]
    crop = im[y0:y1, x0:x1].copy()
    g = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    thr = 125 if kind in ('serif', 'sans') else 150
    dark = (g < thr).astype(np.uint8)
    if name in LIGHT:  # white or gold letters on a picture
        dark = (g > 165).astype(np.uint8)
        if name == 'ans_8': dark = ((g > 228) & (cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)[..., 1] < 45)).astype(np.uint8)
        elif name in ('ans_4', 'ans_5'): dark = ((g > 205) & (cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)[..., 1] < 60)).astype(np.uint8)
    if name in RED:
        b_, g_, r_ = [crop[..., i].astype(int) for i in range(3)]
        dark = ((r_ - g_ > 60) & (r_ - b_ > 50)).astype(np.uint8)
    k, lab, st, _ = cv2.connectedComponentsWithStats(dark, connectivity=8)
    val = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)[..., 2].astype(float)
    vmean = np.bincount(lab.ravel(), val.ravel(), k) / np.maximum(np.bincount(lab.ravel(), minlength=k), 1)
    keep = np.zeros(k, bool)
    gone = np.zeros(k, bool)  # what gets erased: letters, also ones cut by the area edge
    for j in range(1, k):
        w, h, a = st[j, 2], st[j, 3], st[j, 4]
        x, y = st[j, 0], st[j, 1]
        edge = x == 0 or y == 0 or x + w >= g.shape[1] or y + h >= g.shape[0]
        line = ((h <= 3 and w > 25) or (w <= 3 and h > 25)) and not (name in PLAIN and w < 60)  # a dash in the text is not a frame line
        cx, cy = x + w / 2, y + h / 2
        corner = min(cx, g.shape[1] - cx) < 16 and min(cy, g.shape[0] - cy) < 16
        line = line or corner or (vmean[j] > 105 and name not in RED and name not in LIGHT and name not in PLAIN and kind in ('serif', 'sans'))  # gold and coloured ornaments are bright
        keep[j] = w < 260 and h < (90 if name in RED or name in BIG else 40) and a >= 2 and not edge and not line
        gone[j] = keep[j] or (kind in ('cond', 'wide') and w < 260 and h < 40 and not line)
        if name in RED: gone[j] = a >= 2 and not edge
    tm = keep[lab].astype(np.uint8)
    for ex in ERASE.get(name, []):  # stray text that is only erased
        ex0, ey0, ex1, ey1 = ex[0] - x0, ex[1] - y0, ex[2] - x0, ex[3] - y0
        tm[ey0:ey1, ex0:ex1] = 0
    bs = bands(tm, len(lines))
    if len(bs) != len(lines):
        report.append(f'{name}: found {len(bs)} lines, text has {len(lines)}'); return None
    extra = [[e[1] - y0, e[3] - y0] for e in ERASE.get(name, [])]
    out, exts = [], []
    for i, (a, b) in enumerate(bs):
        colsum = tm[a:b].sum(0)
        cols = np.where(colsum > 0)[0]
        groups, cur = [], [cols[0]]
        for c in cols[1:]:
            if c - cur[-1] > 22: groups.append(cur); cur = [c]
            else: cur.append(c)
        groups.append(cur)
        grp = max(groups, key=lambda gg: colsum[gg[0]:gg[-1] + 1].sum())
        lx0, lx1 = grp[0], grp[-1] + 1
        t0 = fill(lines[i], tf)
        fk = 'condb' if bold[i] else kind
        l, t, r, bb = font(fk, 100).getbbox(t0, anchor='ls')
        size = 100 * (lx1 - lx0) / (r - l)
        if name in RED or name in BIG:  # big decorative letters: match the height, the original face is narrower
            l, t, r, bb = font(fk, 100).getbbox(t0, anchor='ls'); size = 100 * (b - a) / (bb - t)
        l, t, r, bb = font(fk, size).getbbox(t0, anchor='ls')
        # baseline: the last row of the letter bodies (descenders give only a few pixels per row)
        prof = tm[a:b, lx0:lx1].sum(1)
        body = np.where(prof >= prof.max() * 0.35)[0]
        base = a + int(body[-1]) + 1
        hdiff = (b - a) - (bb - t)
        if abs(hdiff) > 4: report.append(f'{name} line {i}: height {b-a} vs font {bb-t:.0f}')
        exts.append((x0 + lx0, x0 + lx1))
        out.append({'t': lines[i], 'x': round(x0 + (lx0 + lx1) / 2, 1), 'y': round(y0 + base, 1), 's': round(size, 2), **({'b': 1} if bold[i] else {})})
    # sizes: lines that were one size in the original should stay one size
    # text colour
    px = crop[tm > 0]
    lum = px.sum(1)
    col = np.median(px[lum >= np.percentile(lum, 70)] if name in LIGHT else px[lum <= np.percentile(lum, 30)], 0)[::-1]
    color = '#%02x%02x%02x' % tuple(int(c) for c in col)
    # erase every dark pixel of the text (also stray lines below), with a halo for the antialiasing
    er = np.zeros_like(tm)
    er[max(0, bs[0][0] - 6):bs[-1][1] + 6] = 1  # every letter (and dot) from the first line to the last
    for a, b in extra:
        er[max(0, a - 2):b + 2] = 1
    letters = gone[lab].astype(np.uint8)
    for ex in ERASE.get(name, []):
        letters[ex[1] - y0:ex[3] - y0, ex[0] - x0:ex[2] - x0] = (g[ex[1] - y0:ex[3] - y0, ex[0] - x0:ex[2] - x0] < 200)
    soft = cv2.dilate(letters, np.ones((3, 3), np.uint8), iterations=3 if name in LIGHT else 2) & er
    clean = cv2.inpaint(crop, soft * 255, 5, cv2.INPAINT_TELEA)
    cv2.imwrite(os.path.join(ROOT, 'public/m/t', name + '.jpg'), clean, [cv2.IMWRITE_JPEG_QUALITY, 92])
    # new lines never get wider than the widest old line (nor than the box)
    f0, f1 = (region[4], region[5]) if len(region) > 4 else (region[0] + 3, region[2] - 3)
    c = (f0 + f1) / 2 if len(region) > 4 else float(np.median([(e[0] + e[1]) / 2 for e in exts]))
    half = (f1 - f0) / 2 if len(region) > 4 else max(max(c - e[0], e[1] - c) for e in exts) + 2
    fit = [c - half, c + half]
    return {'font': kind, 'color': color, 'box': region[:4], 'fit': [int(fit[0]), int(fit[1])], 'lines': out}

def render(name, spec, nameforms, scale=2):
    """Same drawing as the app (src/texts.ts), for checking."""
    x0, y0, x1, y1 = spec['box']
    page = Image.open(os.path.join(ROOT, 'public/m', name + '.jpg')).convert('RGB')
    W, H = page.size
    page = page.resize((W * scale, H * scale), Image.LANCZOS)
    patch = Image.open(os.path.join(ROOT, 'public/m/t', name + '.jpg')).resize(((x1 - x0) * scale, (y1 - y0) * scale), Image.LANCZOS)
    page.paste(patch, (x0 * scale, y0 * scale))
    d = ImageDraw.Draw(page)
    fx0, fx1 = spec['fit']
    maxw = fx1 - fx0
    for ln in spec['lines']:
        t = fill(ln['t'], nameforms)
        fk = 'condb' if ln.get('b') else spec['font']
        s = ln['s']
        w = font(fk, s).getlength(t)
        if w > maxw: s *= maxw / w
        ww = min(w, maxw); cx = min(max(ln['x'], fx0 + ww / 2), fx1 - ww / 2)
        d.text((cx * scale, ln['y'] * scale), t, font=font(fk, s * scale), fill=spec['color'], anchor='ms')
    return page

if __name__ == '__main__':
    report, data = [], {}
    only = sys.argv[1:]
    for name, (kind, region, text) in PAGES.items():
        if only and name not in only: continue
        r = process(name, kind, region, text, report)
        if r: data[name] = r
    print('\n'.join(report) or 'all lines found')
    os.makedirs('/tmp/tl', exist_ok=True)
    json.dump(data, open('/tmp/tl/texts.json', 'w'), ensure_ascii=False, indent=1)
    if not only:
        body = ',\n'.join(f'  {json.dumps(k + ".jpg")}: {json.dumps(v, ensure_ascii=False)}' for k, v in data.items())
        open(os.path.join(ROOT, 'src/texts.data.ts'), 'w').write(
            '// Generated by tools/pagetext.py: text blocks of the book pages, {N} = child\'s name.\n'
            'import type { PageText } from \'./texts\'\n\n'
            'export const TEXTS: Record<string, PageText> = {\n' + body + ',\n}\n')
