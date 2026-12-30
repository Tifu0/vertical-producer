# Generar música con ACE-Step en Windows

Solo hace falta para ampliar el banco: `vs` usa las pistas ya guardadas en `workspace/music`. Usa la gráfica con Vulkan, sin CUDA. Necesita Visual Studio 2022 con C++, CMake, Ninja, Python 3 y Git Bash. Ocupa unos 6 GB.

| Pieza                                                                 | Licencia         |
| --------------------------------------------------------------------- | ---------------- |
| [acestep.cpp](https://github.com/ServeurpersoCom/acestep.cpp) y ggml  | MIT              |
| [Modelos GGUF](https://huggingface.co/Serveurperso/ACE-Step-1.5-GGUF) | MIT              |
| shaderc y spirv-tools (solo al compilar)                              | Apache-2.0       |
| glslang (solo al compilar)                                            | BSD-3-Clause     |
| Cabeceras de Vulkan y SPIR-V (solo al compilar)                       | Apache-2.0 y MIT |

`sin-minimp3.patch` quita la lectura y escritura de MP3, porque ese código es CC0 y la política no lo admite.

## Instalar

En Git Bash, desde la raíz del repositorio:

```bash
mkdir -p workspace/build/acestep && cp tools/acestep/* workspace/build/acestep/ && cd workspace/build/acestep
bash preparar.sh
MSYS_NO_PATHCONV=1 cmd.exe /c '.\build.cmd'
uvx --from huggingface_hub hf download Serveurperso/ACE-Step-1.5-GGUF \
  acestep-v15-turbo-Q8_0.gguf Qwen3-Embedding-0.6B-Q8_0.gguf acestep-5Hz-lm-1.7B-Q8_0.gguf vae-BF16.gguf \
  --revision 666ac70204440867d8c01ba4b119cc79c95b370a --local-dir models
cd models && sha256sum -c - <<'SUMS'
972f23255e46adfe744a0eb9a0039f3c63988f65753b0968d776e8b27168c321  Qwen3-Embedding-0.6B-Q8_0.gguf
726f99a82f050b32ebc5c5e36acaa9d7acd06bfe5e579a62b00e0d0d6d0b7ec6  acestep-5Hz-lm-1.7B-Q8_0.gguf
288f708a61cfc241013a98a62f98ba331f83fe34d0d3559acdd9b0f6a2f7cd6b  acestep-v15-turbo-Q8_0.gguf
0599862ac5d15cd308e1d2e368373aea6c02e25ebd1737ad4a4562a0901b0ef8  vae-BF16.gguf
SUMS
```

## Generar una pista

`pista.json`:

```json
{
  "caption": "Upbeat pop instrumental, bright synth plucks, handclaps, punchy drums, bouncy bass, steady rhythm, purely instrumental, no vocals, no choir, no humming, no spoken voice",
  "lyrics": "[Instrumental]",
  "bpm": 115,
  "duration": 60,
  "keyscale": "C major",
  "timesignature": "4",
  "vocal_language": "unknown",
  "seed": 5000,
  "lm_seed": 5000,
  "lm_model": "acestep-5Hz-lm-1.7B-Q8_0.gguf",
  "synth_model": "acestep-v15-turbo-Q8_0.gguf",
  "output_format": "wav16"
}
```

```bash
export GGML_VK_VISIBLE_DEVICES=1   # qué gráfica usar; en el portátil de Germán, 1 es la NVIDIA
build/ace-lm.exe    --models models --request pista.json  --device Vulkan0 --max-seq 2048    # crea pista0.json
build/ace-synth.exe --models models --request pista0.json --device Vulkan0 --vae-chunk 256   # crea pista00.wav
```

- No nombres artistas ni canciones en `caption`.
- Una pista de 60 s tarda de 21 a 30 s y usa hasta 2,5 GB de memoria gráfica.
- Dos de cada tres acaban en silencio y muchas pasan de 0 dBFS. `vs vault add` recorta el final e iguala el volumen.
- Escúchala antes de guardarla: la detección de voz no es fiable con coros ni tarareos.

```bash
pnpm vs vault add workspace/build/acestep/pista00.wav --mood upbeat --bpm 115
```

Al cambiar de generador, actualiza `GENERATOR` en `packages/studio/src/commands/vault.ts`.
