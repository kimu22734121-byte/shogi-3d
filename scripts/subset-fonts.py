# フォントのサブセット化（使っている文字だけを抜き出して軽量化）
# 使い方: python3 scripts/subset-fonts.py <元フォントのフォルダ>
import sys, glob, os
from fontTools import subset
src = sys.argv[1]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
chars = set()
for f in glob.glob(os.path.join(root, 'src', '*.js')) + [os.path.join(root, 'docs', 'index.html')]:
    chars |= set(open(f, encoding='utf-8').read())
chars |= set(''.join(chr(c) for c in range(0x20, 0x7f)))
chars |= set('一二三四五六七八九十０１２３４５６７８９ー・、。「」（）！？…：／％')
text = ''.join(sorted(c for c in chars if ord(c) >= 0x20))
jobs = [('YujiSyuku-Regular.ttf', 'YujiSyuku-subset.woff2'), ('YujiMai-Regular.ttf', 'YujiMai-subset.woff2'),
        ('ShipporiMincho-Regular.ttf', 'ShipporiMincho-subset.woff2'), ('ShipporiMincho-Bold.ttf', 'ShipporiMincho-Bold-subset.woff2')]
for a, b in jobs:
    opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']
    font = subset.load_font(os.path.join(src, a), opts)
    s = subset.Subsetter(opts); s.populate(text=text); s.subset(font)
    out = os.path.join(root, 'docs', 'fonts', b)
    subset.save_font(font, out, opts)
    print(out, os.path.getsize(out))
