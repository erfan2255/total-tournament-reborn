# Generates crisp 2x Lanczos-resampled HD assets strictly for the 640x480 handheld build.
# Leaves the main PC/Web 4x HD assets in public/assets/hd/ and dist/assets/hd/ 100% untouched!
# On a 640x480 LCD (VIEW_W=448 -> 1.43x physical pixels per game pixel), 2x HD is visually
# indistinguishable from 4x HD while cutting Mali-G31 VRAM, bandwidth & load time by 4x!

import os
import shutil
import sys
from PIL import Image

repo = os.getcwd()
src_dist = os.path.join(repo, 'dist')
out_dist = os.path.join(repo, 'dist-handheld', 'dist')

if os.path.exists(out_dist):
    shutil.rmtree(out_dist)
os.makedirs(out_dist, exist_ok=True)

# Copy non-HD asset directories verbatim
for sub in ['assets/data', 'assets/img', 'assets/sfx', 'fonts']:
    src_p = os.path.join(src_dist, sub)
    dst_p = os.path.join(out_dist, sub)
    if os.path.isdir(src_p):
        shutil.copytree(src_p, dst_p)

src_hd = os.path.join(src_dist, 'assets', 'hd')
dst_hd = os.path.join(out_dist, 'assets', 'hd')
os.makedirs(dst_hd, exist_ok=True)

total_src_px = 0
total_dst_px = 0
count = 0

for fn in sorted(os.listdir(src_hd)):
    if fn == 'title_port.webp':
        # Portrait mobile title screen is never used on 4:3 landscape handhelds
        continue
    src_file = os.path.join(src_hd, fn)
    dst_file = os.path.join(dst_hd, fn)
    if not os.path.isfile(src_file):
        continue

    ext = os.path.splitext(fn)[1].lower()
    if ext not in ('.png', '.webp', '.jpg', '.jpeg'):
        shutil.copy2(src_file, dst_file)
        continue

    with Image.open(src_file) as im:
        w, h = im.size
        total_src_px += w * h
        nw = max(1, w // 2)
        nh = max(1, h // 2)
        total_dst_px += nw * nh

        # Preserve alpha cleanly with studio-grade Lanczos resampling
        if im.mode not in ('RGBA', 'RGB'):
            im = im.convert('RGBA')
        resized = im.resize((nw, nh), Image.Resampling.LANCZOS)

        if ext == '.webp':
            resized.save(dst_file, format='WEBP', quality=90, method=5)
        elif ext == '.png':
            resized.save(dst_file, format='PNG', optimize=True)
        else:
            resized.save(dst_file, quality=92)
        count += 1

print(f'[hd2x] Resampled {count} HD assets -> 2x Lanczos in {dst_hd}')
print(f'[hd2x] Decoded RGBA VRAM: {total_src_px*4/(1024*1024):.1f} MB -> {total_dst_px*4/(1024*1024):.1f} MB ({total_src_px/max(1,total_dst_px):.1f}x reduction!)')
