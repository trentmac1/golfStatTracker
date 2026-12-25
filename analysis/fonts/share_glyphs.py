"""Glyph outlines for the round's share picture (app 0.30.0).

The share picture (webapp/js/views/shareart.js) is an SVG that the phone
turns into a JPEG by drawing it onto a canvas. An SVG drawn as an image can't
use the page's web fonts, and Safari can draw one before a font embedded in
it has loaded (WebKit bug 219770), so the picture's words are drawn as
outlines of the app's own font, Barlow Condensed, from the table this script
writes (webapp/js/views/sharefont.js).

    pip install fonttools
    curl -LO https://raw.githubusercontent.com/jpt/barlow/main/fonts/ttf/BarlowCondensed-SemiBold.ttf
    curl -LO https://raw.githubusercontent.com/jpt/barlow/main/fonts/ttf/BarlowCondensed-Bold.ttf
    python3 analysis/fonts/share_glyphs.py BarlowCondensed-SemiBold.ttf BarlowCondensed-Bold.ttf

Barlow is under the SIL Open Font License 1.1 (Copyright 2017 The Barlow
Project Authors, https://github.com/jpt/barlow).

Each glyph is kept once, in font units (1000 to the em) with y pointing down:
its advance and either an outline (an absolute M, then relative commands, so
moving a glyph along a line only changes its first two numbers) or, for an
accented letter, the glyphs it's built from and where. Kerning: the font's
pair adjustments between the characters kept.
"""
import json
import re
import sys

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont

CHARS = ([chr(c) for c in range(0x20, 0x7F)] + list('©®°·–—−…‘’“”×')
         + [chr(c) for c in range(0xC0, 0x100) if chr(c) not in '×÷'])
WEIGHTS = {'SemiBold': 600, 'Bold': 700}
OUT = 'webapp/js/views/sharefont.js'


class RelPen(BasePen):
    """An outline as an absolute M, then relative commands (y down)."""

    def __init__(self):
        super().__init__(None)
        self.out, self.cur, self.start, self.first = [], (0, 0), (0, 0), True

    def _p(self, p):
        return (round(p[0]), round(-p[1]))

    def _rel(self, p):
        return f'{p[0] - self.cur[0]} {p[1] - self.cur[1]}'

    def _moveTo(self, p):
        p = self._p(p)
        self.out.append(f'M{p[0]} {p[1]}' if self.first else f'm{self._rel(p)}')
        self.first = False
        self.cur = self.start = p

    def _lineTo(self, p):
        p = self._p(p)
        self.out.append(f'l{self._rel(p)}')
        self.cur = p

    def _qCurveToOne(self, c, p):
        c, p = self._p(c), self._p(p)
        self.out.append(f'q{self._rel(c)} {self._rel(p)}')
        self.cur = p

    def _curveToOne(self, c1, c2, p):
        c1, c2, p = self._p(c1), self._p(c2), self._p(p)
        self.out.append(f'c{self._rel(c1)} {self._rel(c2)} {self._rel(p)}')
        self.cur = p

    def _closePath(self):
        self.out.append('z')
        self.cur = self.start


def tidy(d):
    # "l3 -4" → "l3-4": a minus starts a new number.
    return re.sub(r' -', '-', d)


def pair_kerning(font, names):
    """Pair adjustments (x advance) between the glyphs in `names`."""
    gpos = font['GPOS'].table
    out = {}
    keep = set(names)
    for lookup in gpos.LookupList.Lookup:
        for sub in lookup.SubTable:
            if lookup.LookupType == 9:
                sub = sub.ExtSubTable
            if getattr(sub, 'LookupType', lookup.LookupType) != 2:
                continue
            if sub.Format == 1:
                firsts = sub.Coverage.glyphs
                for first, ps in zip(firsts, sub.PairSet):
                    if first not in keep:
                        continue
                    for rec in ps.PairValueRecord:
                        v = getattr(rec.Value1, 'XAdvance', 0) if rec.Value1 else 0
                        if v and rec.SecondGlyph in keep:
                            out.setdefault((first, rec.SecondGlyph), v)
            elif sub.Format == 2:
                cov = sub.Coverage.glyphs
                c1 = sub.ClassDef1.classDefs
                c2 = sub.ClassDef2.classDefs
                seconds = [g for g in names if g in keep]
                for first in cov:
                    if first not in keep:
                        continue
                    row = sub.Class1Record[c1.get(first, 0)]
                    for second in seconds:
                        rec = row.Class2Record[c2.get(second, 0)]
                        v = getattr(rec.Value1, 'XAdvance', 0) if rec.Value1 else 0
                        if v:
                            out.setdefault((first, second), v)
    return out


def face(path):
    font = TTFont(path)
    cmap, glyf, hmtx = font.getBestCmap(), font['glyf'], font['hmtx']
    gs = font.getGlyphSet()
    table, chars = {}, {}

    def keep(name):
        if name in table:
            return
        g = glyf[name]
        adv = hmtx[name][0]
        if g.isComposite():
            parts = []
            for c in g.components:
                keep(c.glyphName)
                parts.append([c.glyphName, c.x, -c.y])
            table[name] = [adv, parts]
        else:
            pen = RelPen()
            gs[name].draw(pen)
            table[name] = [adv, tidy(''.join(pen.out))]

    for ch in CHARS:
        name = cmap.get(ord(ch))
        if not name:
            print('not in the font:', repr(ch), file=sys.stderr)
            continue
        keep(name)
        chars[ch] = name
    kern = pair_kerning(font, list(chars.values()))
    # Pairs between the plain characters only (an accented letter kerns as
    # its letter, sharetext.js), and only those that show (8 units or more).
    plain = {c: n for c, n in chars.items() if ord(c) < 0x7F or c in '‘’“”'}
    pairs = {}
    for (a, b), v in kern.items():
        if abs(v) < 8:
            continue
        for ca in [c for c, n in plain.items() if n == a]:
            for cb in [c for c, n in plain.items() if n == b]:
                pairs[ca + cb] = v
    os2 = font['OS/2']
    return {
        'asc': os2.sTypoAscender, 'desc': -os2.sTypoDescender,
        'cap': os2.sCapHeight, 'x': os2.sxHeight,
        'map': chars, 'g': table, 'k': pairs,
    }


def main(paths):
    faces = {}
    for p in paths:
        w = next((v for k, v in WEIGHTS.items() if p.endswith(f'-{k}.ttf')), None)
        if not w:
            sys.exit(f'Which weight is {p}? Expected -SemiBold.ttf or -Bold.ttf')
        faces[w] = face(p)
    js = ['// Generated by analysis/fonts/share_glyphs.py: Barlow Condensed outlines for',
          '// the share picture (views/shareart.js, views/sharetext.js). Do not edit.',
          '// Barlow: Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow),',
          '// SIL Open Font License 1.1 (https://openfontlicense.org).',
          '// Per weight: asc, desc, cap and x heights; map: character → glyph; g: glyph →',
          '// [advance, outline] or [advance, [[glyph, dx, dy], …]]; k: pair → kerning.',
          '// Font units, 1000 to the em, y down.',
          'export const UPM = 1000;',
          'export const FACES = {']
    for w, f in sorted(faces.items()):
        js.append(f'  {w}: {{')
        js.append(f"    asc: {f['asc']}, desc: {f['desc']}, cap: {f['cap']}, x: {f['x']},")
        js.append(f"    map: {json.dumps(f['map'], ensure_ascii=False, separators=(',', ':'))},")
        js.append('    g: {')
        for name, v in f['g'].items():
            js.append(f'      {json.dumps(name)}: {json.dumps(v, separators=(",", ":"))},')
        js.append('    },')
        js.append(f"    k: {json.dumps(f['k'], ensure_ascii=False, separators=(',', ':'))},")
        js.append('  },')
    js.append('};')
    with open(OUT, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(js) + '\n')
    print(OUT, sum(len(l) + 1 for l in js), 'bytes')


if __name__ == '__main__':
    main(sys.argv[1:])
