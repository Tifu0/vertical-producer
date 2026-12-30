# Installing ZONOS3-Mini on Windows

Local voice server, CPU only. Code [MIT](https://github.com/Zyphra/ZONOS3-Mini), weights [Apache-2.0](https://huggingface.co/Zyphra/ZONOS3-Mini). It takes 1.1 GB. It needs Visual Studio 2022 with C++, CMake and Ninja; it needs neither Rust nor CUDA.

`tn.c` takes the place of the original normalizer. The text must therefore arrive already as words, which is what `vs say` does.

From the root of the repository, in Git Bash:

```bash
mkdir -p workspace/build/zonos3 && cp tools/zonos3/* workspace/build/zonos3/ && cd workspace/build/zonos3
git init src && cd src && git config core.longpaths true
git remote add origin https://github.com/Zyphra/ZONOS3-Mini.git
git fetch --depth 1 origin 9d9dfaae33f8b8303f22966e7b047fb976f261b2 && git checkout FETCH_HEAD
git submodule update --init --depth 1 servers/ggml/ggml third_party/zyphra-textnorm
cd .. && MSYS_NO_PATHCONV=1 cmd.exe /c '.\build.cmd'

HOME_ZONOS=../../models/zonos3
mkdir -p $HOME_ZONOS/bin $HOME_ZONOS/voices
cp build/zonos3-server.exe build/bin/*.dll $HOME_ZONOS/bin/
cp -r src/assets/default_voices/* $HOME_ZONOS/voices/   # the contents: the id of each voice comes from its path
uvx --from huggingface_hub hf download Zyphra/ZONOS3-Mini gguf/backbone-ptq.gguf gguf/zac-keep2.gguf gguf/spk-encoder.gguf gguf/steer.gguf \
  --revision 8843977b1f3340c2bd8d7082692809ad5189e33c --local-dir $HOME_ZONOS
cd $HOME_ZONOS && sha256sum -c - <<'SUMS'
66fceb6d73a8c30bde80249e4112bb308380ab7f3384fa11c8e4048115e4ceec  gguf/backbone-ptq.gguf
834e5b70b88294afc3c702a478487e0664dcc6b574c16fc6167d72444aabeafd  gguf/zac-keep2.gguf
9539f340b70be246005403b9c254732e180e85e0b3c57fb1973f0d6bc6c59bdc  gguf/spk-encoder.gguf
6e8e3f86e89a09801ce083b9286f43263ec696acfaff72e25aca537aa9efa90c  gguf/steer.gguf
SUMS
```

Afterwards, `workspace/build/zonos3` can be deleted. `steer.gguf` is what lets the server accept the livelier delivery; without it every line fails with a 400. Check it with `pnpm vs say "Hola"`.

When changing version, also update `MODEL` in `packages/studio/src/audio/tts/zonos3.ts`: the cache depends on it.
