@echo off
rem CMake lo llama en lugar de cargo: copia la biblioteca de tn.c a --target-dir.
setlocal
rem Se guarda antes del bucle porque shift tambien desplaza %0.
set "HERE=%~dp0"
set "OUT="
:next
if "%~1"=="" goto go
if "%~1"=="--target-dir" set "OUT=%~2"
shift
goto next
:go
set "OUT=%OUT:/=\%"
if not exist "%OUT%\release" mkdir "%OUT%\release"
copy /y "%HERE%zyphra_textnorm.lib" "%OUT%\release\zyphra_textnorm.lib" >nul
