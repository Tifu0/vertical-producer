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
```
