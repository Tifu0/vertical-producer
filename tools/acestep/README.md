# Generating music with ACE-Step on Windows

Only needed to extend the bank: `vs` uses the tracks already stored in `workspace/music`. It uses the GPU through Vulkan, without CUDA. It needs Visual Studio 2022 with C++, CMake, Ninja, Python 3 and Git Bash. It takes about 6 GB.

| Piece                                                                  | License            |
| ---------------------------------------------------------------------- | ------------------ |
| [acestep.cpp](https://github.com/ServeurpersoCom/acestep.cpp) and ggml | MIT                |
| [GGUF models](https://huggingface.co/Serveurperso/ACE-Step-1.5-GGUF)   | MIT                |
| shaderc and spirv-tools (build only)                                   | Apache-2.0         |
| glslang (build only)                                                   | BSD-3-Clause       |
| Vulkan and SPIR-V headers (build only)                                 | Apache-2.0 and MIT |

`no-minimp3.patch` removes MP3 reading and writing, because that code is CC0 and the policy does not allow it.

## Install

In Git Bash, from the root of the repository:

```bash
mkdir -p workspace/build/acestep && cp tools/acestep/* workspace/build/acestep/ && cd workspace/build/acestep
bash prepare.sh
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

## Generate a track

`track.json`:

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
export GGML_VK_VISIBLE_DEVICES=1   # which GPU to use; on Germán's laptop, 1 is the NVIDIA
build/ace-lm.exe    --models models --request track.json  --device Vulkan0 --max-seq 2048    # creates track0.json
build/ace-synth.exe --models models --request track0.json --device Vulkan0 --vae-chunk 256   # creates track00.wav
```

- Do not name artists or songs in `caption`.
- A 60 s track takes 21 to 30 s and uses up to 2.5 GB of GPU memory.
- Two out of three end in silence and many exceed 0 dBFS. `vs vault add` trims the end and evens out the volume.
- Listen to it before storing it: voice detection is not reliable with choirs or humming.

```bash
pnpm vs vault add workspace/build/acestep/track00.wav --mood upbeat --bpm 115
```

When changing the generator, update `GENERATOR` in `packages/studio/src/commands/vault.ts`.
