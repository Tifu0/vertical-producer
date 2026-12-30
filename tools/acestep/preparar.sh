#!/usr/bin/env bash
# Descarga el código y las piezas de Vulkan en versiones fijas. Se ejecuta en Git Bash, en la carpeta de compilación.
set -euo pipefail
mkdir -p vk/dl vk/tools vk/sdk/Lib
cat > vk/SHA256SUMS <<'SUMS'
c85e13f2cfc6c0bc6672d7a43b7baaf175a3fe295e4d45ef2aaadf2876b04849  shaderc-2026.5-hbf7fae3_0.conda
22e86a37a762fb875c8d75cd8279612bc8925044e9ad003203f98aafd8370366  glslang-16.7.0-h5b93b02_1.conda
720b222d90cb8948ad4a3820b31245995881b50e3949ae38c05e47486b32f14a  spirv-tools-2026.5-ha52be66_0.conda
SUMS
cd vk/dl
for f in shaderc-2026.5-hbf7fae3_0 glslang-16.7.0-h5b93b02_1 spirv-tools-2026.5-ha52be66_0; do
  curl -fsSLO "https://conda.anaconda.org/conda-forge/win-64/$f.conda"
done
sha256sum -c ../SHA256SUMS
for f in *.conda; do unzip -qo "$f" 'pkg-*'; done
# El tar de Git Bash no abre .zst; el de Windows sí.
for f in pkg-*.tar.zst; do /c/Windows/System32/tar.exe -xf "$f" -C ../tools; done
cd ../..
pin() {
  git init -q "$3"
  git -C "$3" -c core.longpaths=true fetch -q --depth 1 "https://github.com/$1" "$2"
  git -C "$3" -c core.longpaths=true checkout -q FETCH_HEAD
}
pin KhronosGroup/Vulkan-Headers b32b336a4e540ca06c830c48deee337b6f5bca20 vk/headers
pin KhronosGroup/SPIRV-Headers ce4f29cd5a7b810166292fcf2bb0f7fb9918c60e vk/spirv
pin ServeurpersoCom/acestep.cpp dea01b490beb0a58dfd6d4b8d37bfb8392236176 src/ace
git -C src/ace submodule update --init --depth 1
git -C src/ace apply --ignore-whitespace "$PWD/sin-minimp3.patch"
