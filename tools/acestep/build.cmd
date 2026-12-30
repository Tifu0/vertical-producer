@echo off
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cd /d "%~dp0"
set "R=%~dp0"
set "R=%R:\=/%"
python mkdef.py C:\Windows\System32\vulkan-1.dll vk\vulkan-1.def || exit /b 1
lib /nologo /machine:x64 /def:vk\vulkan-1.def /out:vk\sdk\Lib\vulkan-1.lib || exit /b 1
cmake -G Ninja -S vk\spirv -B vk\spirv-build "-DCMAKE_INSTALL_PREFIX=%R%vk/spirv-inst" -DSPIRV_HEADERS_ENABLE_TESTS=OFF || exit /b 1
cmake --install vk\spirv-build >nul || exit /b 1
set "INCLUDE=%~dp0vk\spirv-inst\include;%INCLUDE%"
set "PATH=%~dp0vk\tools\Library\bin;%PATH%"
cmake -G Ninja -S src\ace -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=cl -DCMAKE_CXX_COMPILER=cl -DGGML_VULKAN=ON "-DVulkan_INCLUDE_DIR=%R%vk/headers/include" "-DVulkan_LIBRARY=%R%vk/sdk/Lib/vulkan-1.lib" "-DVulkan_GLSLC_EXECUTABLE=%R%vk/tools/Library/bin/glslc.exe" "-DCMAKE_PREFIX_PATH=%R%vk/spirv-inst" || exit /b 1
cmake --build build -j 8 --target ace-lm ace-synth
