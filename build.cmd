@echo off
setlocal
cd /d "%~dp0"
if not defined VCToolsInstallDir (
    for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSROOT=%%i"
)
if not defined VCToolsInstallDir call "%VSROOT%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64 -no_logo
if not defined VCToolsInstallDir exit /b 1
if not exist build mkdir build
set "CXX=/nologo /std:c++20 /EHsc /O2 /MT /W4 /permissive- /utf-8 /DUNICODE /D_UNICODE /DNOMINMAX /DWIN32_LEAN_AND_MEAN /Isrc /Ibuild /Fobuild\\"
if /i "%1"=="test" goto tests
for %%s in (fieldVS dustVS screenVS) do (
    fxc /nologo /O3 /T vs_5_0 /E %%s /Vn %%s /Fh build\%%s.h src\light.hlsl || exit /b 1
)
for %%s in (fieldPS dustPS artPS downPS upPS finalPS) do (
    fxc /nologo /O3 /T ps_5_0 /E %%s /Vn %%s /Fh build\%%s.h src\light.hlsl || exit /b 1
)
if /i "%1"=="shaders" exit /b 0
if /i "%1"=="render" goto render
if /i "%1"=="preview" goto preview
rc /nologo /fo build\luma.res src\luma.rc || exit /b 1
cl %CXX% src\*.cpp build\luma.res /FeLuma.exe /link /subsystem:windows user32.lib ole32.lib d3d11.lib dxgi.lib d2d1.lib dwrite.lib dwmapi.lib windowscodecs.lib shell32.lib uuid.lib advapi32.lib || exit /b 1
exit /b 0
:tests
cl %CXX% tests\audio_tests.cpp src\audio.cpp src\analysis.cpp /Febuild\audio_tests.exe /link ole32.lib uuid.lib || exit /b 1
build\audio_tests.exe %2
exit /b %errorlevel%
:render
cl %CXX% tests\render_tests.cpp src\graphics.cpp src\controls.cpp /Febuild\render_tests.exe /link ole32.lib d3d11.lib dxgi.lib d2d1.lib dwrite.lib windowscodecs.lib || exit /b 1
build\render_tests.exe
exit /b %errorlevel%
:preview
cl %CXX% tests\preview.cpp src\analysis.cpp src\graphics.cpp /Febuild\preview.exe /link ole32.lib d3d11.lib dxgi.lib d2d1.lib windowscodecs.lib || exit /b 1
build\preview.exe
exit /b %errorlevel%
