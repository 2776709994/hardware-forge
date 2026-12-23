import json
import os
import re
import subprocess
import sys
import imageio_ffmpeg

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
raw = os.path.join(ROOT, 'release', 'raw-demo.webm')
mp4 = os.path.join(ROOT, 'release', 'hardware-forge-demo.mp4')
gif = os.path.join(ROOT, 'release', 'hardware-forge-preview.gif')
cap_json = os.path.join(ROOT, 'release', 'captions.json')
ffscript = os.path.join(ROOT, 'release', 'subtitles.ffscript')

with open(cap_json, 'r', encoding='utf-8') as f:
    data = json.load(f)
wall_dur = data['durationSec']
caps = data['captions']

# Probe actual webm duration from ffmpeg stderr
p = subprocess.run([FFMPEG, '-hide_banner', '-i', raw], capture_output=True, text=True, encoding='utf-8', errors='ignore')
m = re.search(r'Duration: (\d+):(\d+):([\d.]+)', p.stderr)
vdur = wall_dur
if m:
    vdur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
print(f'wall_dur={wall_dur:.2f}s webm_dur={vdur:.2f}s')

ratio = vdur / wall_dur if wall_dur > 0 else 1.0

FONT_REG = 'C\\:/Windows/Fonts/msyh.ttc'
FONT_BOLD = 'C\\:/Windows/Fonts/msyhbd.ttc' if os.path.exists('C:/Windows/Fonts/msyhbd.ttc') else FONT_REG


def esc(s: str) -> str:
    s = s.replace('\\', '').replace("'", '’')
    s = s.replace(',', '，').replace(':', '：')
    return s


lines = [
    f"scale=1280:800:flags=lanczos,pad=1280:912:0:0:color=0x0b1511,drawbox=x=0:y=800:w=1280:h=2:color=0xf2b544@0.65:t=fill[vbase]"
]
# Split base into labeled streams via overlay of drawbox? Simpler: apply sequential drawtext filters directly to one chain
chain = f"scale=1280:800:flags=lanczos,pad=1280:912:0:0:color=0x0b1511,drawbox=x=0:y=800:w=1280:h=2:color=0xf2b544@0.7:t=fill"

for i, c in enumerate(caps):
    t0 = max(0.0, c['start'] * ratio)
    t1 = min(vdur - 0.05, max(t0 + 0.8, c['end'] * ratio))
    title = esc(c['title'])
    sub = esc(c['sub'])
    chain += (
        f",drawtext=fontfile='{FONT_BOLD}':text='{title}':fontsize=23:fontcolor=0xf2b544:x=36:y=813:enable='between(t,{t0:.2f},{t1:.2f})'"
    )
    chain += (
        f",drawtext=fontfile='{FONT_REG}':text='{sub}':fontsize=18:fontcolor=0xe9f1ec:x=36:y=849:enable='between(t,{t0:.2f},{t1:.2f})'"
    )

with open(ffscript, 'w', encoding='utf-8') as f:
    f.write(chain + '\n')

cmd = [
    FFMPEG, '-y', '-hide_banner', '-i', raw,
    '-filter_script:v', ffscript,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-r', '25', mp4,
]
res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='ignore')
if res.returncode != 0:
    print(res.stderr[-4000:])
    raise SystemExit('MP4 encode failed')
print('MP4 size MB:', round(os.path.getsize(mp4) / 1024 / 1024, 2))

# Build highlight GIF from two high-value moments found by caption titles
def find_start(prefix, fallback):
    for c in caps:
        if c['title'].startswith(prefix):
            return max(0, c['start'] * ratio)
    return fallback

s1 = find_start('Aha 时刻', 25.0) + 1.5
s2 = find_start('拖动滑块做真实世界激励', 50.0) - 0.5

gif_filter = (
    f"[0:v]trim=start={s1:.2f}:duration=8.0,setpts=PTS-STARTPTS[a];"
    f"[0:v]trim=start={s2:.2f}:duration=8.5,setpts=PTS-STARTPTS[b];"
    f"[a][b]concat=n=2:v=1:a=0,fps=10,scale=880:-1:flags=lanczos,split[x1][x2];"
    f"[x1]palettegen=max_colors=128:stats_mode=diff[pal];"
    f"[x2][pal]paletteuse=dither=bayer:bayer_scale=4[vout]"
)
gcmd = [FFMPEG, '-y', '-hide_banner', '-i', mp4, '-filter_complex', gif_filter, '-map', '[vout]', gif]
gres = subprocess.run(gcmd, capture_output=True, text=True, encoding='utf-8', errors='ignore')
if gres.returncode != 0:
    print(gres.stderr[-3000:])
    raise SystemExit('GIF encode failed')

print('GIF size MB:', round(os.path.getsize(gif) / 1024 / 1024, 2))

# Verify MP4 duration again
p2 = subprocess.run([FFMPEG, '-hide_banner', '-i', mp4], capture_output=True, text=True, encoding='utf-8', errors='ignore')
m2 = re.search(r'Duration: (\d+):(\d+):([\d.]+)', p2.stderr)
print('MP4 final duration:', m2.group(0) if m2 else 'unknown')
