@echo off
rem Se ejecuta desde la carpeta de compilacion, que contiene src\ y una copia de tools\zonos3.
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cd /d "%~dp0"
cl /nologo /O2 /MD /c /Isrc\third_party\zyphra-textnorm\include tn.c /Fotn.obj || exit /b 1
lib /nologo /out:zyphra_textnorm.lib tn.obj || exit /b 1
cmake -G Ninja -S src\servers\ggml -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=cl -DCMAKE_CXX_COMPILER=cl "-DCARGO=%~dp0fakecargo.cmd" || exit /b 1
cmake --build build -j 6 --target zonos3-server
