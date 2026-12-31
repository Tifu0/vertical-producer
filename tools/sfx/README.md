# Sound effects

Our own sounds, generated with FFmpeg formulas and dedicated to the public domain (CC0-1.0). They are committed in `assets/sfx`, because another FFmpeg version could give other bytes and their hash is in `assets/licenses.json`.

```bash
# tap: a short click with a low hit
ffmpeg -f lavfi -i "aevalsrc='0.5*sin(2*PI*1900*t)*exp(-t*130)+0.7*sin(2*PI*(90+260*exp(-t*60))*t)*exp(-t*38)':s=48000:d=0.16" -c:a pcm_s16le tap.wav

# whoosh: noise that opens and closes, for a change of screen
ffmpeg -f lavfi -i "aevalsrc='st(1,ld(1)+(0.03+0.35*pow(sin(PI*t/0.34),2))*(2*random(0)-1-ld(1)));0.9*ld(1)*pow(sin(PI*t/0.34),2)':s=48000:d=0.34" -af highpass=f=250 -c:a pcm_s16le whoosh.wav

# pop: a bubble, for a figure or an emoji that appears
ffmpeg -f lavfi -i "aevalsrc='0.8*sin(2*PI*(420*t+2600*t*t))*exp(-t*28)*min(1,t*400)':s=48000:d=0.16" -c:a pcm_s16le -bitexact pop.wav

# hit: a low boom with a noisy attack, for a zoom with impact
ffmpeg -f lavfi -i "aevalsrc='0.85*sin(2*PI*(52*t+4*(1-exp(-t*30))))*exp(-t*7)+0.35*(2*random(0)-1)*exp(-t*45)':s=48000:d=0.6" -af "lowpass=f=3500,afade=t=out:st=0.5:d=0.1" -c:a pcm_s16le -bitexact hit.wav

# boom: deep sub drop for punchlines
ffmpeg -f lavfi -i "aevalsrc='0.9*sin(2*PI*(38*t+6*(1-exp(-t*18))))*exp(-t*4.5)+0.25*(2*random(0)-1)*exp(-t*35)':s=48000:d=0.72" -af "lowpass=f=1800,afade=t=out:st=0.58:d=0.14" -c:a pcm_s16le -bitexact boom.wav

# tick: accelerated clock ticks
ffmpeg -f lavfi -i "aevalsrc='0.75*sin(2*PI*2400*t)*exp(-mod(t,0.125)*110)*(1-0.25*t)':s=48000:d=0.8" -af "highpass=f=1200,afade=t=out:st=0.68:d=0.12" -c:a pcm_s16le -bitexact tick.wav

# ice: crystalline impact
ffmpeg -f lavfi -i "aevalsrc='0.36*sin(2*PI*2100*t)*exp(-t*18)+0.28*sin(2*PI*3650*t)*exp(-t*24)+0.32*(2*random(0)-1)*exp(-t*40)':s=48000:d=0.38" -af "highpass=f=900,afade=t=out:st=0.28:d=0.1" -c:a pcm_s16le -bitexact ice.wav

# shatter: metallic ring/crack
ffmpeg -f lavfi -i "aevalsrc='0.32*sin(2*PI*1320*t)*exp(-t*9)+0.28*sin(2*PI*2480*t)*exp(-t*12)+0.24*sin(2*PI*4120*t)*exp(-t*19)+0.24*(2*random(0)-1)*exp(-t*35)':s=48000:d=0.55" -af "highpass=f=500,afade=t=out:st=0.4:d=0.15" -c:a pcm_s16le -bitexact shatter.wav

# scratch: quick pitch-drop record scratch
ffmpeg -f lavfi -i "aevalsrc='0.7*sin(2*PI*(1200*t-1700*t*t))*exp(-t*7)*min(1,t*200)+0.4*(2*random(0)-1)*exp(-t*14)':s=48000:d=0.3" -af "lowpass=f=2400,highpass=f=300,volume=1.6,alimiter=limit=0.85,afade=t=out:st=0.22:d=0.08" -c:a pcm_s16le -bitexact scratch.wav

# roar: deep filtered growl
ffmpeg -f lavfi -i "aevalsrc='0.55*sin(2*PI*(58+12*sin(2*PI*9*t))*t)*pow(sin(PI*t/0.9),0.7)+0.45*(2*random(0)-1)*pow(sin(PI*t/0.9),1.2)':s=48000:d=0.9" -af "lowpass=f=420,afade=t=out:st=0.72:d=0.18" -c:a pcm_s16le -bitexact roar.wav

# snap: clean split-screen snap
ffmpeg -f lavfi -i "aevalsrc='0.65*(2*random(0)-1)*exp(-t*95)+0.5*sin(2*PI*1600*t)*exp(-t*120)':s=48000:d=0.14" -af "highpass=f=700,afade=t=out:st=0.09:d=0.05" -c:a pcm_s16le -bitexact snap.wav

# ping: bright notification chime
ffmpeg -f lavfi -i "aevalsrc='if(lt(t,0.09),0.55*sin(2*PI*880*t)*exp(-t*16),0.6*sin(2*PI*1320*(t-0.09))*exp(-(t-0.09)*11))':s=48000:d=0.38" -af "afade=t=out:st=0.3:d=0.08" -c:a pcm_s16le -bitexact ping.wav

# discord: detuned brassy sting
ffmpeg -f lavfi -i "aevalsrc='0.24*sin(2*PI*196*t)+0.24*sin(2*PI*233*t)+0.22*sin(2*PI*282*t)+0.17*sin(2*PI*392.8*t)':s=48000:d=0.65" -af "lowpass=f=1600,afade=t=in:d=0.04,afade=t=out:st=0.45:d=0.2" -c:a pcm_s16le -bitexact discord.wav
```
