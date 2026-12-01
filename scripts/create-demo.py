"""Generate an original ambient piece, artwork and demo lyric file; no external audio."""
import math,wave,struct,random
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'public'
(root/'audio').mkdir(parents=True,exist_ok=True)
sr=22050; duration=80; rng=random.Random(21)
chords=[(130.8128,164.8138,195.9977,246.9417),(110,130.8128,164.8138,195.9977),(87.3071,130.8128,174.6141,220),(97.9989,146.8324,195.9977,246.9417)]
notes=[523.25,659.25,783.99,659.25,587.33,523.25,440,392,523.25,659.25,880,783.99,659.25,587.33,523.25,392]
frames=bytearray()
for i in range(sr*duration):
 t=i/sr; chord=chords[int(t/8)%4]; phase=t%8
 pad=sum(math.sin(math.tau*f*t+0.18*math.sin(t*.4+j))*.055+math.sin(math.tau*f*1.002*t)*.024 for j,f in enumerate(chord))
 pad*=min(1,phase/1.2)*min(1,(8-phase)/1.2)
 n=int(t/1.5); nt=t%1.5; freq=notes[n%len(notes)]
 melody=(math.sin(math.tau*freq*nt)*.11+math.sin(math.tau*freq*2*nt)*.025)*math.exp(-nt*3.3)*min(1,nt/.015)
 echo=math.sin(math.tau*notes[max(0,n-1)%len(notes)]*nt)*.026*math.exp(-nt*2)
 env=min(1,t/3,(duration-t)/4)
 value=max(-1,min(1,(pad+melody+echo)*env*.8))
 frames.extend(struct.pack('<h',int(value*32767)))
with wave.open(str(root/'audio/afterglow.wav'),'wb') as out:
 out.setnchannels(1); out.setsampwidth(2); out.setframerate(sr); out.writeframes(frames)
print('Created original 80-second ambient demo')
