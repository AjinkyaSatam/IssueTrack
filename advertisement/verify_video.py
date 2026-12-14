from pathlib import Path
import sys, subprocess, json, re
from PIL import Image
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/".deps"))
import imageio_ffmpeg
ff=imageio_ffmpeg.get_ffmpeg_exe()
video=ROOT/"IssueTrack-Commercial-1080p.mp4"
if not video.exists(): raise SystemExit("The final render is not available yet.")
result=subprocess.run([ff,"-hide_banner","-i",str(video)],capture_output=True,text=True)
print(result.stderr)
decoded=subprocess.run([ff,"-v","error","-i",str(video),"-f","null","-"],capture_output=True,text=True)
if decoded.returncode: raise RuntimeError(decoded.stderr)
sheet=ROOT/"encoded-video-check.jpg"
subprocess.run([ff,"-y","-v","error","-i",str(video),"-vf","fps=1/5,scale=640:360,tile=3x2","-frames:v","1",str(sheet)],check=True)
measure=subprocess.run([ff,"-hide_banner","-i",str(video),"-af","loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json","-vn","-f","null","-"],capture_output=True,text=True)
matches=re.findall(r"\{[\s\S]*?\}",measure.stderr)
tail=matches[-1] if matches else "{}"
try: levels=json.loads(tail)
except Exception: levels={"report":measure.stderr[-1500:]}
report={"file":video.name,"bytes":video.stat().st_size,"decode":"passed","audio":levels}
(ROOT/"verification.json").write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2))
print("Full audio/video decode passed. Encoded contact sheet saved.")
