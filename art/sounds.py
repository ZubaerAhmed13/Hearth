# Cuts the recordings for the games into one small file, and writes down where each piece begins. All recordings are public domain (CC0).
import subprocess, json, os, sys, tempfile, numpy as np
R=44100; S="/tmp/snd/"; P=S+"Pool/src/sounds/"; E=S+"blackshard-engram/world/assets/sfx/"; K=S+"brag/skills/brag/assets/sfx/"; G=S+"x_game-sound-effects-0.2.6/package/public/sounds/"
def load(f): r=subprocess.run(["ffmpeg","-v","error","-i",f,"-ac","1","-ar",str(R),"-f","f32le","-"],capture_output=True,check=True); return np.frombuffer(r.stdout,np.float32).copy()
c=lambda n: K+f"casino/{n}.ogg"; i=lambda n: K+f"impact/{n}.ogg"; e=lambda n: E+n+".opus"; p=lambda n: P+n+".wav"; o=lambda n: G+f"opengameart/{n}.mp3"
# name: (file, longest part in seconds, where the sound begins or None to find it, how soft)
C={"cue1":(p("cue1"),.15),"cue2":(p("cue2"),.15),"cue3":(p("cue3"),.15),"click1":(p("click1"),.12),"click2":(p("click2"),.12),"click3":(p("click3"),.12),"click4":(p("click4"),.12),"click5":(e("pool-clack"),.14),
"cush1":(p("cushion1"),.2),"cush2":(p("cushion2"),.2),"cush3":(p("cushion3"),.2),"pot1":(p("pocket1"),.6),"pot2":(p("pocket2"),.6),"pot3":(p("pocket3"),.72),
"disc1":(e("checker-place"),.15),"disc2":(c("chip-lay-3"),.16),"disc3":(e("checker-off"),.2),"disc4":(e("piece-capture"),.1),"plank1":(i("impactPlank_medium_001"),.22),"plank2":(i("impactPlank_medium_002"),.22),"plank3":(i("impactPlank_medium_000"),.22),"soft1":(i("impactSoft_medium_000"),.12),"soft2":(i("impactSoft_heavy_000"),.3),
"roll":(e("bowling-roll"),2.8,0),"strike":(e("bowling-strike"),1.8),"pins":(e("bowling-pins"),1.2),"sweep":(e("bowling-sweep"),1.4,0),"claps":(e("applause-small"),2.3),
"chess":(e("chess-piece"),.2),"chess2":(e("stone"),.08),"take":(e("piece-capture"),.29),"hit":(e("checker-hit"),.15),"go":(e("go-stone"),.26),"check":(e("piece-check"),.6),
"chip1":(c("chips-collide-1"),.12),"chip2":(c("chips-collide-2"),.12),"chip3":(c("chips-collide-4"),.12),"lay1":(c("chip-lay-1"),.12),
"shake":(c("dice-shake-2"),.75),"shake2":(c("dice-shake-3"),.75),"throw1":(c("dice-throw-1"),.5),"throw2":(c("dice-throw-3"),.5),"throw3":(e("dice-roll"),.75),"die1":(c("die-throw-2"),.5),"die2":(c("die-throw-3"),.6),
"card1":(c("card-slide-1"),.2),"card2":(c("card-slide-2"),.2),"card3":(c("card-slide-3"),.3),"card4":(c("card-slide-5"),.2),"place1":(c("card-place-1"),.15),"place2":(c("card-place-2"),.15),"place3":(c("card-place-4"),.25),"shuffle":(c("card-shuffle"),1.5,.2),"fan":(c("card-fan-1"),.5,.15),
"stack1":(c("chips-stack-1"),.15),"stack2":(c("chips-stack-3"),.34),"stack3":(c("chips-stack-6"),.15),"rake":(c("chips-handle-4"),.34),"coins":(G+"rpg-audio/handleCoins.mp3",.6),"coin":(G+"rpg-audio/handleCoins2.mp3",.28),"cash":(o("cash-1"),1.1),
"ham1":(o("hammer-1"),.22),"ham2":(o("hammer-2"),.18),"splash1":(o("splash-3"),1.7),"splash2":(o("splash-5"),.55),"splash3":(o("splash-2"),.52),"gun":(G+"sci-fi-sounds/lowFrequency_explosion_000.mp3",.9),"boom":(G+"sci-fi-sounds/explosionCrunch_002.mp3",1.1),"boom2":(G+"sci-fi-sounds/explosionCrunch_003.mp3",1.5),"metal":(i("impactPlate_heavy_001"),.3),"bubbles":(o("bubbles-1"),1.8),
"fire":(G+"freesound/matchstick-4.mp3",.7),"leaf":(o("leaves-1"),.7),"drop":(o("bubbles-2"),.5),"rock":(i("impactGeneric_light_000"),.15),"whoosh":(o("whoosh-4"),.85),"roar":(o("roar-2"),2.3),"growl":(o("roar-5"),.66),"chime":(o("chime-1"),1.2),"home":(o("chime-3"),1.0),
"win":(e("game-win"),1.2),"lose":(e("game-loss"),1.2),"draw":(e("game-draw"),1.0)}
out=[np.zeros(int(.05*R),np.float32)]; mark=np.zeros(int(.01*R),np.float32); mark[:30]=.9*np.sign(np.sin(np.arange(30))); out.append(mark); out.append(np.zeros(int(.3*R),np.float32)); at=sum(map(len,out)); M={}
for n,v in C.items():
    a=load(v[0]); pk=np.abs(a).max(); st=int(v[2]*R) if len(v)>2 and v[2] is not None else max(0,int(np.argmax(np.abs(a)>pk*.06))-int(.002*R)); a=a[st:st+int(v[1]*R)]; f=min(int(.06*R),len(a)//4)
    if n!="roll": a[-f:]*=np.cos(np.linspace(0,np.pi/2,f))**1.5; u=min(40,len(a)); a[:u]*=np.linspace(0,1,u)
    # equal loudness of the loudest 60 ms, but never clipped
    w=min(len(a),int(.06*R)); e2=np.sqrt(np.convolve(a*a,np.ones(w)/w,"valid").max()); g=min(.22/max(e2,1e-5), .92/np.abs(a).max()*1.6); a=np.tanh(a*g*1.0)*.94 if np.abs(a*g).max()>.92 else a*g
    M[n]=[round(at/R,4),round(len(a)/R,4)]; gap=np.zeros(int(.09*R),np.float32); out+= [a.astype(np.float32),gap]; at+=len(a)+len(gap)
x=np.concatenate(out); d="/home/claude/hearth/src/games/art"; subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ar",str(R),"-ac","1","-i","-","-c:a","libmp3lame","-b:a","88k",d+"/sounds.mp3"],input=x.tobytes(),check=True)
open("/home/claude/hearth/src/games/clips.ts","w").write("// Where each recording begins in art/sounds.mp3, and how long it is. Written by art/sounds.py.\nexport const MARK = 0.05;\nexport const CLIPS = "+json.dumps(M).replace('"','').replace(" ","")+" as const satisfies Record<string, readonly [number, number]>;\n")
print(len(M),"clips",round(len(x)/R,1),"s",os.path.getsize(d+"/sounds.mp3")//1000,"KB")
