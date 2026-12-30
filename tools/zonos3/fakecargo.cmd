@echo off
rem CMake calls it instead of cargo: it copies the tn.c library to --target-dir.
setlocal
rem Saved before the loop because shift also moves %0.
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
