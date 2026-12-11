#!/usr/bin/env python3
"""Speed a tutorial walk-through up to at least `target`x overall while each caption stays
on screen for at least `hold` seconds of output time.

Caption changes are found by scene detection on the caption bar (bottom centre). The video is
cut at each change; a segment of length L plays at speed s (L/s seconds) unless that is under
`hold`, then it plays at L/hold. s is the smallest speed (searched upward) that makes the total
at most duration/target.
usage: [TH=<scene threshold, 0.08>] [GAP=<min seconds between captions, 0.6>] speedup.py in.mp4 out.mp4 [target=3] [hold=1.5]
Thresholds used for the 2026-12-11 videos (pick one whose segment count is near the recorder's caption count):
01, 02: TH=0.08 GAP=0.6; 03: TH=0.35 GAP=1.0; 04, 05: TH=0.15 GAP=0.8.
"""
import os, re, subprocess, sys

src, dst = sys.argv[1], sys.argv[2]
target = float(sys.argv[3]) if len(sys.argv) > 3 else 3.0
hold = float(sys.argv[4]) if len(sys.argv) > 4 else 1.5

dur = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src]))
log = subprocess.run(['ffmpeg', '-nostdin', '-i', src, '-vf', "crop=1100:56:170:826,select='gt(scene," + os.environ.get('TH', '0.08') + ")',showinfo", '-f', 'null', '-'],
                     capture_output=True, text=True).stderr
cuts = []
for t in (float(m) for m in re.findall(r'pts_time:([0-9.]+)', log)):
    if t > 0.3 and t < dur - 0.3 and (not cuts or t - cuts[-1] >= float(os.environ.get('GAP','0.6'))):
        cuts.append(t)
bounds = [0.0] + cuts + [dur]
segs = [(a, b) for a, b in zip(bounds, bounds[1:]) if b - a > 0.05]

def total(s):
    return sum(max((b - a) / s, min(hold, b - a)) for a, b in segs)

s = target
while total(s) > dur / target and s < 40:
    s += 0.05
outs = [max((b - a) / s, min(hold, b - a)) for a, b in segs]

parts, labels = [], []
for i, ((a, b), o) in enumerate(zip(segs, outs)):
    parts.append(f"[0:v]trim=start={a:.3f}:end={b:.3f},setpts=(PTS-STARTPTS)*{o / (b - a):.5f}[v{i}]")
    labels.append(f"[v{i}]")
graph = ';'.join(parts) + ';' + ''.join(labels) + f"concat=n={len(segs)}:v=1:a=0,fps=30[out]"
subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-i', src, '-filter_complex', graph, '-map', '[out]',
                '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', dst], check=True)
out = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst]))
print(f"{src.split('/')[-1]}: {len(segs)} segments, base speed {s:.2f}x, {dur:.1f}s -> {out:.1f}s ({dur / out:.2f}x)")
