from pathlib import Path
import sys,subprocess
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/".deps"))
import imageio_ffmpeg
video=ROOT/"IssueTrack-Commercial-1080p.mp4"
temp=ROOT/"final-audio-and-captions.mp4"
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),"-y","-hide_banner","-loglevel","error",
 "-i",str(video),"-i",str(ROOT/"soundtrack.wav"),"-i",str(ROOT/"IssueTrack-Commercial.srt"),
 "-map","0:v:0","-map","1:a:0","-map","2:0","-c:v","copy","-c:a","aac","-b:a","192k","-ar","48000",
 "-af","loudnorm=I=-16:TP=-2:LRA=11","-c:s","mov_text","-metadata:s:s:0","language=eng",
 "-disposition:s:0","0","-movflags","+faststart","-t","32",str(temp)],check=True)
temp.replace(video)
print("Standard 48 kHz stereo audio and optional English subtitles added.")
