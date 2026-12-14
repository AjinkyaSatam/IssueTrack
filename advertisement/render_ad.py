"""Render an original IssueTrack commercial. Uses Pillow, NumPy and a local FFmpeg wheel."""
from pathlib import Path
import math, sys, wave, subprocess, time, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / ".deps"))
import imageio_ffmpeg

W,H,FPS,DURATION = 1920,1080,24,32
ACCENT = (163,143,255)
WHITE = (248,248,255)
MUTED = (157,166,190)
MINT = (127,224,191)
STARTS = [0,4,7.5,14,21.5,27]
ENDS = [4,7.5,14,21.5,27,32]
FONT_DIR = Path("C:/Windows/Fonts")
FONTS = {}
def font(size, weight="regular"):
    key = (size,weight)
    if key not in FONTS:
        name = "segoeuib.ttf" if weight=="bold" else "seguisb.ttf" if weight=="semi" else "segoeui.ttf"
        FONTS[key] = ImageFont.truetype(str(FONT_DIR/name), size)
    return FONTS[key]
def ease(x):
    x = max(0,min(1,x)); return 1-(1-x)**3
def smooth(x):
    x=max(0,min(1,x)); return x*x*(3-2*x)
def lerp(a,b,p): return a+(b-a)*p
def text(im, value, xy, size=32, color=WHITE, weight="regular", anchor="lt"):
    ImageDraw.Draw(im).text(xy,value,font=font(size,weight),fill=color,anchor=anchor,stroke_width=0)
def line(im,xy,color,width=2):
    ImageDraw.Draw(im).line(xy, fill=color,width=width)
def rr(im,box,r=20,fill=(31,35,55),outline=None,width=1):
    ImageDraw.Draw(im).rounded_rectangle(tuple(map(int,box)),radius=r,fill=fill,outline=outline,width=width)
def check(im,x,y,size=36,color=WHITE,width=6):
    line(im,[(x,y+size*.5),(x+size*.33,y+size*.82),(x+size,y+size*.08)],color,width)
def logo(im,x,y,size=64,with_name=False):
    rr(im,(x,y,x+size,y+size),int(size*.28),(129,103,240))
    check(im,x+size*.24,y+size*.28,size*.53,WHITE,max(3,int(size*.07)))
    if with_name: text(im,"IssueTrack",(x+size+16,y+size*.02),int(size*.7),WHITE,"bold")
def label(im,value,x,y,color=ACCENT,size=22):
    text(im,value,(x,y),size,color,"semi")
def headline(im,lines,x,y,size,t,delay=0,colors=None,center=False):
    for i,value in enumerate(lines):
        p=ease((t-delay-i*.12)/.65)
        layer=Image.new("RGBA",(W,H))
        xx=W/2 if center else x
        text(layer,value,(xx,y+i*size*1.13+(1-p)*45),size,(colors or [WHITE]*len(lines))[i],"bold","mt" if center else "lt")
        layer.putalpha(layer.getchannel("A").point(lambda v:int(v*p)))
        im.alpha_composite(layer)
def pill(im,value,x,y,fill=(37,38,61),color=ACCENT,size=23,pad=18):
    width=int(ImageDraw.Draw(im).textlength(value,font=font(size,"semi")))+pad*2
    rr(im,(x,y,x+width,y+size+pad*1.35),12,fill)
    text(im,value,(x+pad,y+pad*.45),size,color,"semi")
    return width
def background(kind):
    yy,xx=np.mgrid[:H,:W]
    c=np.zeros((H,W,3),dtype=np.float32); c[:]=[13,17,30]
    for cx,cy,rx,ry,col,level in [
        (1420,470,720,720,(79,53,145),.55),
        (120,1000,900,400,(28,65,101),.35),
        (850,70,650,400,(56,31,85),.12)]:
        g=np.exp(-((xx-cx)**2/rx**2+(yy-cy)**2/ry**2)*2)*level
        c+=g[:,:,None]*np.array(col)[None,None,:]
    rng=np.random.default_rng(13+kind)
    c+=rng.normal(0,.65,(H,W,1))
    im=Image.fromarray(np.clip(c,0,255).astype(np.uint8)).convert("RGBA")
    draw=ImageDraw.Draw(im)
    for x in range(110,W,100):
        for y in range(100,H,100):
            draw.ellipse((x,y,x+2,y+2),fill=(45,46,68))
    if kind in (1,5):
        for r in (285,390,510,640):
            draw.ellipse((W/2-r,H/2-r,W/2+r,H/2+r),outline=(39,38,62),width=1)
    return im
BACKGROUNDS=[background(i) for i in range(6)]
SCREEN = Image.open(ROOT.parent/"artifacts/qa/dashboard-desktop.png").convert("RGB")
SCREEN=SCREEN.resize((1160,round(SCREEN.height*1160/SCREEN.width)),Image.Resampling.LANCZOS)

def header(im,scene):
    if scene not in (1,5):
        logo(im,110,60,46,True)
        label(im,"PROJECTS  /  ISSUES  /  TEAMS",1370,74,(113,121,148),20)
def scene0(t):
    im=BACKGROUNDS[0].copy()
    label(im,"WORK SHOULDN'T FEEL LIKE THIS.",110,246)
    headline(im,["Too many tasks.","Too little clarity."],110,300,95,t,colors=[WHITE,ACCENT])
    text(im,"There’s a better way to move work forward.",(115,570),31,MUTED)
    messages=[("Who's on this?","Ownership: unclear",1085,245,-7),
              ("What’s the priority?","Another urgent request",1180,460,5),
              ("Where do we stand?","Searching for an update",1055,675,-3)]
    for i,(a,b,x,y,angle) in enumerate(messages):
        p=ease((t-.35-i*.18)/.75)
        tile=Image.new("RGBA",(650,195))
        rr(tile,(12,10,630,175),23,(36,38,59), (67,65,95),2)
        rr(tile,(40,40,50,143),5,(158,129,236))
        text(tile,a,(75,38),36,WHITE,"semi")
        text(tile,b,(77,103),23,(135,143,169))
        tile=tile.rotate(angle,Image.Resampling.BICUBIC,expand=True)
        tile.putalpha(tile.getchannel("A").point(lambda v:int(v*p)))
        im.alpha_composite(tile,(int(x+(1-p)*130+math.sin(t*1.1+i)*9),int(y-60+math.cos(t+i)*8)))
    return im
def scene1(t):
    im=BACKGROUNDS[1].copy()
    p=ease(t/.7); s=round(lerp(90,130,p))
    logo(im,(W-s)//2,210+round((1-p)*35),s)
    headline(im,["Meet IssueTrack."],0,420,118,t,.18,center=True)
    text(im,"One workspace. Clear next steps.",(W/2,600),42,MUTED,anchor="mt")
    widths=[int(ImageDraw.Draw(im).textlength(s,font=font(23,"semi")))+36 for s in ["PROJECTS","ISSUES","TEAMS"]]
    x=(W-sum(widths)-46)//2
    for name in ["PROJECTS","ISSUES","TEAMS"]:
        width=pill(im,name,x,739,size=23)
        x+=width+23
    return im
def scene2(t):
    im=BACKGROUNDS[2].copy()
    label(im,"SEE THE BIG PICTURE.",110,231)
    headline(im,["Your work,","in focus."],110,300,91,t,colors=[WHITE,ACCENT])
    text(im,"Projects. Priorities. Progress.",(115,544),31,MUTED)
    text(im,"All in one clear view.",(115,589),31,MUTED)
    for i,s in enumerate(["Live project overview","Visible priorities","Progress at a glance"]):
        check(im,117,720+i*66,23, MINT,4)
        text(im,s,(160,710+i*66),28,(193,201,219))
    p=ease(t/.85); x=660+int((1-p)*110); y=200+int((1-p)*25)
    rr(im,(x-18,y-18,x+1178,y+726),27,(4,7,16))
    rr(im,(x-2,y-2,x+1162,y+710),23,(64,62,91))
    rr(im,(x,y,x+1160,y+54),19,(40,42,62))
    ImageDraw.Draw(im).rectangle((x,y+30,x+1160,y+54),fill=(40,42,62))
    for i,col in enumerate([(232,131,149),(232,190,123),(124,200,170)]):
        ImageDraw.Draw(im).ellipse((x+21+i*25,y+21,x+31+i*25,y+31),fill=col)
    text(im,"IssueTrack  /  Project overview",(x+400,y+15),21,(170,172,196))
    pan=round(smooth((t-1)/4.7)*min(330,SCREEN.height-650))
    surface=SCREEN.crop((0,pan,1160,pan+650)).convert("RGBA")
    im.alpha_composite(surface,(x,y+54))
    text(im,"Actual IssueTrack interface",(x+1160,y+747),22,(119,126,151),anchor="rt")
    return im

def boardcard(value,key,priority,who,highlight=False):
    card=Image.new("RGBA",(392,174))
    rr(card,(0,0,390,172),18,(42,44,69) if highlight else (31,36,54),(165,139,255) if highlight else (55,62,82),2)
    text(card,key,(24,20),20,(149,151,178))
    text(card,value,(24,57),27,WHITE,"semi")
    pill(card,priority,24,116,fill=(53,43,65) if priority=="High" else (35,55,60),color=(226,173,170) if priority=="High" else MINT,size=18,pad=10)
    ImageDraw.Draw(card).ellipse((332,119,366,153),fill=(101,83,153))
    text(card,who,(349,124),16,WHITE,"semi","mt")
    return card
CARDS=[
 boardcard("Shape the next release","WEB-12","Medium","AM"),
 boardcard("Polish project navigation","WEB-15","Medium","JS"),
 boardcard("Review team feedback","WEB-11","High","RM"),
 boardcard("Create the workspace","WEB-01","Medium","KL")]
MOVING=boardcard("Ship account onboarding","WEB-14","High","AM",True)
def scene3(t):
    im=BACKGROUNDS[3].copy()
    headline(im,["Turn next steps into done."],110,150,84,t)
    text(im,"A clear path from idea to delivery.",(115,266),34,MUTED)
    names=["Backlog","To do","In progress","Done"]
    colors=[(144,155,181),(128,168,232),ACCENT,MINT]
    for i,name in enumerate(names):
        x=110+i*430
        rr(im,(x,362,x+410,845),22,(21,27,43),(43,47,68),2)
        ImageDraw.Draw(im).ellipse((x+25,391,x+38,404),fill=colors[i])
        text(im,name,(x+54,379),28,colors[i],"semi")
        line(im,[(x+22,432),(x+388,432)],(45,49,70),1)
    for card,x,y in [(CARDS[0],120,458),(CARDS[1],550,652),(CARDS[2],980,652),(CARDS[3],1410,652)]:
        im.alpha_composite(card,(x,y))
    if t<3.45:
        p=smooth((t-.85)/1.5); x=lerp(550,980,p)
    else:
        p=smooth((t-4.1)/1.5); x=lerp(980,1410,p)
    y=458-25*math.sin(p*math.pi)
    glow=Image.new("RGBA",(440,220))
    rr(glow,(20,20,420,200),26,(133,101,240,85))
    glow=glow.filter(ImageFilter.GaussianBlur(15))
    im.alpha_composite(glow,(round(x)-23,round(y)-22))
    im.alpha_composite(MOVING,(round(x),round(y)))
    cx,cy=round(x)+310,round(y)+117
    ImageDraw.Draw(im).polygon([(cx,cy),(cx+8,cy+37),(cx+17,cy+25),(cx+31,cy+23)],fill=WHITE)
    if t>5.9:
        pill(im,"Progress, made visible.",720,905,fill=(28,56,54),color=MINT,size=27)
    else:
        text(im,"Priorities  •  Assignees  •  Comments",(W/2,932),28,MUTED,anchor="mt")
    return im
def scene4(t):
    im=BACKGROUNDS[4].copy()
    label(im,"BETTER, TOGETHER.",110,230)
    headline(im,["Good work.","Better together."],110,298,91,t,colors=[WHITE,ACCENT])
    for i,s in enumerate(["Shared comments","Clear ownership","Role-based access"]):
        p=ease((t-.35-i*.2)/.6)
        check(im,117,625+i*80,25,MINT,4)
        text(im,s,(165+int((1-p)*25),614+i*80),33,(191,201,220))
    cx,cy=1375,540
    nodes=[(1150,310,"AM","Owner"),(1635,350,"JS","Admin"),(1135,755,"RM","Member"),(1640,770,"KL","Viewer")]
    for i,(x,y,initials,role) in enumerate(nodes):
        line(im,[(cx,cy),(x,y)],(67,61,100),3)
        p=(t*.36+i*.25)%1
        qx=lerp(cx,x,p); qy=lerp(cy,y,p)
        ImageDraw.Draw(im).ellipse((qx-4,qy-4,qx+4,qy+4),fill=ACCENT)
        r=60+2*math.sin(t*1.8+i)
        ImageDraw.Draw(im).ellipse((x-r,y-r,x+r,y+r),fill=(47,42,73),outline=(103,88,145),width=2)
        text(im,initials,(x,y-28),39,WHITE,"semi","mt")
        text(im,role,(x,y+80),26,MUTED,"semi","mt")
    ImageDraw.Draw(im).ellipse((cx-103,cy-103,cx+103,cy+103),fill=(31,27,52),outline=(72,59,106),width=2)
    logo(im,cx-60,cy-60,120)
    return im
def scene5(t):
    im=BACKGROUNDS[5].copy()
    group_width=70+16+int(ImageDraw.Draw(im).textlength("IssueTrack",font=font(49,"bold")))
    logo(im,(W-group_width)//2,195,70,True)
    headline(im,["Make progress","visible."],0,348,123,t,.1,colors=[WHITE,ACCENT],center=True)
    text(im,"Your next chapter starts with clarity.",(W/2,700),37,MUTED,anchor="mt")
    p=ease((t-.7)/.65)
    layer=Image.new("RGBA",(W,H))
    rr(layer,(664,823,1256,902),16,(126,100,229))
    text(layer,"Plan. Track. Move forward.",(W/2,839),30,WHITE,"semi","mt")
    layer.putalpha(layer.getchannel("A").point(lambda v:int(v*p)))
    im.alpha_composite(layer)
    text(im,"PROJECTS  /  ISSUES  /  TEAMS",(W/2,971),21,(120,127,153),anchor="mt")
    return im
SCENES=[scene0,scene1,scene2,scene3,scene4,scene5]
def render_scene(i,t):
    im=SCENES[i](t); header(im,i)
    return im
def frame(t):
    idx=max(i for i,s in enumerate(STARTS) if s<=t)
    local=t-STARTS[idx]
    im=render_scene(idx,local)
    if idx>0 and local<.28:
        im=Image.blend(render_scene(idx-1,ENDS[idx-1]-STARTS[idx-1]-.02),im,smooth(local/.28))
    if t<.25: im=Image.blend(Image.new("RGBA",(W,H),(13,17,30,255)),im,ease(t/.25))
    return im.convert("RGB")

SAMPLE_RATE=48000
def make_audio():
    n=int(DURATION*SAMPLE_RATE)
    music=np.zeros(n,np.float32)
    rng=np.random.default_rng(91)
    def add(start,values,gain=1):
        i=int(start*SAMPLE_RATE)
        if i>=n:return
        length=min(len(values),n-i)
        music[i:i+length]+=values[:length]*gain
    def note(midi):return 440*2**((midi-69)/12)
    beat=60/108
    chords=[[48,55,60,63],[44,51,56,60],[51,58,63,67],[46,53,58,62]]
    for bar,start in enumerate(np.arange(0,DURATION,beat*4)):
        tt=np.arange(int(beat*4.3*SAMPLE_RATE))/SAMPLE_RATE
        env=np.minimum(tt/.2,1)*np.clip((beat*4.3-tt)/.45,0,1)
        for midi in chords[bar%4]:
            f=note(midi)
            pad=(np.sin(2*np.pi*f*tt)+.35*np.sin(2*np.pi*f*1.002*tt)+.18*np.sin(2*np.pi*f*2*tt))*env*.025
            add(start,pad)
    for j,start in enumerate(np.arange(0,DURATION,beat)):
        tt=np.arange(int(.32*SAMPLE_RATE))/SAMPLE_RATE
        kick=np.sin(2*np.pi*(44*tt+58*(1-np.exp(-tt*35))/35))*np.exp(-tt*17)
        add(start,kick,.19)
        if j%2==1:
            tt=np.arange(int(.2*SAMPLE_RATE))/SAMPLE_RATE
            noise=rng.standard_normal(len(tt)).astype(np.float32)
            clap=np.diff(noise,prepend=0)*np.exp(-tt*35)
            add(start,clap,.045)
        chord=chords[(j//4)%4]
        for k in range(2):
            tt=np.arange(int(.45*SAMPLE_RATE))/SAMPLE_RATE
            midi=chord[(j+k)%4]+24
            pluck=(np.sin(2*np.pi*note(midi)*tt)+.2*np.sin(2*np.pi*note(midi)*2*tt))*np.exp(-tt*12)*np.minimum(tt/.008,1)
            add(start+k*beat/2,pluck,.06)
    for start in np.arange(0,DURATION,beat/2):
        tt=np.arange(int(.055*SAMPLE_RATE))/SAMPLE_RATE
        noise=rng.standard_normal(len(tt))
        add(start,np.diff(noise,prepend=0)*np.exp(-tt*90),.012)
    voice=np.zeros(n,np.float32); duck=np.ones(n,np.float32)
    voice_starts=[.55,4.4,8.1,14.55,22,27.7]
    info=[]
    for i,start in enumerate(voice_starts):
        with wave.open(str(ROOT/f"narration/voice-{i}.wav"),"rb") as wf:
            rate=wf.getframerate(); channels=wf.getnchannels(); width=wf.getsampwidth()
            assert width==2
            samples=np.frombuffer(wf.readframes(wf.getnframes()),np.int16).astype(np.float32)/32768
            if channels>1:samples=samples.reshape(-1,channels).mean(axis=1)
            samples=np.interp(np.arange(int(len(samples)*SAMPLE_RATE/rate))*rate/SAMPLE_RATE,np.arange(len(samples)),samples).astype(np.float32)
        peak=np.max(np.abs(samples))
        if peak:samples=samples/peak*.68
        begin=int(start*SAMPLE_RATE); end=min(n,begin+len(samples))
        limit=(voice_starts[i+1]-.35) if i<5 else 31.4
        if start+len(samples)/SAMPLE_RATE>limit:
            raise ValueError(f"Narration {i} exceeds scene: {len(samples)/SAMPLE_RATE:.2f}s")
        voice[begin:end]+=samples[:end-begin]
        d0=max(0,begin-int(.2*SAMPLE_RATE)); d1=min(n,end+int(.2*SAMPLE_RATE))
        duck[d0:begin]=np.linspace(1,.3,begin-d0)
        duck[begin:end]=.3
        duck[end:d1]=np.linspace(.3,1,d1-end)
        info.append({"scene":i,"start":start,"duration":len(samples)/SAMPLE_RATE})
    mix=music*duck+voice
    fade=np.minimum(np.arange(n)/(SAMPLE_RATE*.5),1)*np.minimum((n-np.arange(n))/(SAMPLE_RATE*1.2),1)
    mix=np.clip(mix*fade,-.95,.95)
    # Slightly wider music, centered narration.
    right=music.copy()
    right=np.roll(right,round(.007*SAMPLE_RATE))
    right=right*duck+voice
    right=np.clip(right*fade,-.95,.95)
    stereo=np.stack([mix,right],axis=1)
    with wave.open(str(ROOT/"soundtrack.wav"),"wb") as wf:
        wf.setnchannels(2);wf.setsampwidth(2);wf.setframerate(SAMPLE_RATE)
        wf.writeframes((stereo*32767).astype(np.int16).tobytes())
    (ROOT/"audio-timing.json").write_text(json.dumps(info,indent=2))
    print("Narration durations:",[round(x["duration"],2) for x in info],flush=True)
def preview():
    moments=[2,5.8,10.7,18.7,24.4,29.7]
    sheet=Image.new("RGB",(1920,800),(13,17,30))
    for i,t in enumerate(moments):
        f=frame(t);f.save(ROOT/f"preview-{i+1}.jpg",quality=94)
        tile=f.resize((640,360),Image.Resampling.LANCZOS)
        x=(i%3)*640;y=(i//3)*400
        sheet.paste(tile,(x,y))
        text(sheet,f"{t:04.1f}s  |  "+["The friction","The reveal","The overview","The workflow","The team","The promise"][i],(x+20,y+369),19,MUTED)
    sheet.save(ROOT/"storyboard.jpg",quality=94)
    frame(29.7).save(ROOT/"IssueTrack-Commercial-Poster.jpg",quality=96)
def encode():
    output=ROOT/"IssueTrack-Commercial-1080p.mp4"
    temp=ROOT/"IssueTrack-Commercial-in-progress.mp4"
    ffmpeg=imageio_ffmpeg.get_ffmpeg_exe()
    args=[ffmpeg,"-y","-hide_banner","-loglevel","warning","-f","rawvideo","-vcodec","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","pipe:0","-i",str(ROOT/"soundtrack.wav"),"-map","0:v:0","-map","1:a:0","-c:v","libx264","-preset","fast","-crf","18","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-af","loudnorm=I=-16:TP=-2:LRA=11","-ar","48000","-shortest","-movflags","+faststart",str(temp)]
    with open(ROOT/"render.log","w") as log:
        p=subprocess.Popen(args,stdin=subprocess.PIPE,stderr=log)
        start=time.monotonic()
        try:
            for index in range(DURATION*FPS):
                p.stdin.write(frame(index/FPS).tobytes())
                if index%(FPS*4)==0:print(f"Rendered {index//FPS:02d}/{DURATION}s | elapsed {time.monotonic()-start:.1f}s",flush=True)
            p.stdin.close()
            rc=p.wait()
            if rc:raise RuntimeError(f"FFmpeg exited {rc}; see render.log")
        except BaseException:
            p.kill();p.wait();raise
    temp.replace(output)
    print(f"Finished {output.name}: {output.stat().st_size/1024/1024:.1f} MB",flush=True)
if __name__=="__main__":
    preview()
    make_audio()
    if "--preview-only" not in sys.argv:encode()
