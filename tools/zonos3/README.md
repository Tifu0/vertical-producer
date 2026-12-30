# Instalar ZONOS3-Mini en Windows

Servidor de voz local, solo con procesador. Código [MIT](https://github.com/Zyphra/ZONOS3-Mini), pesos [Apache-2.0](https://huggingface.co/Zyphra/ZONOS3-Mini). Ocupa 1,1 GB. Necesita Visual Studio 2022 con C++, CMake y Ninja; no necesita Rust ni CUDA.

`tn.c` ocupa el lugar del normalizador original. Por eso el texto debe llegar ya en palabras, que es lo que hace `vs say`.

Desde la raíz del repositorio, en Git Bash:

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
cp -r src/assets/default_voices/* $HOME_ZONOS/voices/   # el contenido: el id de cada voz sale de su ruta
uvx --from huggingface_hub hf download Zyphra/ZONOS3-Mini gguf/backbone-ptq.gguf gguf/zac-keep2.gguf gguf/spk-encoder.gguf \
  --revision 8843977b1f3340c2bd8d7082692809ad5189e33c --local-dir $HOME_ZONOS
cd $HOME_ZONOS && sha256sum -c - <<'SUMS'
66fceb6d73a8c30bde80249e4112bb308380ab7f3384fa11c8e4048115e4ceec  gguf/backbone-ptq.gguf
834e5b70b88294afc3c702a478487e0664dcc6b574c16fc6167d72444aabeafd  gguf/zac-keep2.gguf
9539f340b70be246005403b9c254732e180e85e0b3c57fb1973f0d6bc6c59bdc  gguf/spk-encoder.gguf
SUMS
```

Después, `workspace/build/zonos3` se puede borrar. Compruébalo con `pnpm vs say "Hola"`.

Al cambiar de versión, actualiza también `ID` en `packages/studio/src/audio/tts/zonos3.ts`: de él depende la caché.
