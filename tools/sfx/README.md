# Sound effects

Our own sounds, generated with FFmpeg formulas and dedicated to the public domain (CC0-1.0). They are committed in `assets/sfx`, because another FFmpeg version could give other bytes and their hash is in `assets/licenses.json`.

```bash
# tap: a short click with a low hit
ffmpeg -f lavfi -i "aevalsrc='0.5*sin(2*PI*1900*t)*exp(-t*130)+0.7*sin(2*PI*(90+260*exp(-t*60))*t)*exp(-t*38)':s=48000:d=0.16" -c:a pcm_s16le tap.wav

# whoosh: noise that opens and closes, for a change of screen
ffmpeg -f lavfi -i "aevalsrc='st(1,ld(1)+(0.03+0.35*pow(sin(PI*t/0.34),2))*(2*random(0)-1-ld(1)));0.9*ld(1)*pow(sin(PI*t/0.34),2)':s=48000:d=0.34" -af highpass=f=250 -c:a pcm_s16le whoosh.wav
```
