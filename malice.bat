@echo off
rem Malice: build and run.
rem   malice.bat        release build (fast, low memory, no console window), then launch
rem   malice.bat dev    live-reload dev build with logs in this window
setlocal EnableDelayedExpansion
cd /d "%~dp0"

where npm >nul 2>nul || (echo Node.js/npm not found. Install Node.js first. & goto :fail)
where cargo >nul 2>nul || (echo Rust/cargo not found. Install Rust from rustup.rs first. & goto :fail)

rem Rust needs the Windows SDK resource compiler (rc.exe) to embed the app icon.
where rc >nul 2>nul || call :find_rc
where rc >nul 2>nul || (
  echo Could not find rc.exe ^(Windows SDK^).
  echo Open "Visual Studio Installer", Modify your Build Tools, and tick
  echo "Windows 11 SDK" ^(or "Windows 10 SDK"^) under Desktop development with C++.
  goto :fail
)

if not exist node_modules (
  echo Installing packages...
  call npm install || goto :fail
)

if /i "%~1"=="dev" (
  call npm run tauri dev
  exit /b !errorlevel!
)

echo Building Malice (release)...
call npm run tauri build -- --no-bundle || goto :fail

echo Launching...
start "" "%~dp0src-tauri\target\release\malice.exe"
exit /b 0

:find_rc
rem 1) Newest Windows SDK that has an x64 rc.exe.
set "KITS=%ProgramFiles(x86)%\Windows Kits\10\bin"
if exist "!KITS!" (
  for /f "delims=" %%D in ('dir /b /ad /o-n "!KITS!\10.*" 2^>nul') do (
    if exist "!KITS!\%%D\x64\rc.exe" (
      set "PATH=!KITS!\%%D\x64;!PATH!"
      echo Using rc.exe from Windows SDK %%D
      exit /b 0
    )
  )
)
rem 2) Otherwise load the Visual Studio C++ build environment.
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if exist "!VSWHERE!" (
  for /f "usebackq delims=" %%I in (`"!VSWHERE!" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do (
    if exist "%%I\VC\Auxiliary\Build\vcvars64.bat" (
      echo Loading Visual Studio build tools...
      call "%%I\VC\Auxiliary\Build\vcvars64.bat" >nul
    )
  )
)
exit /b 0

:fail
echo.
echo Build failed. Scroll up for the error.
pause
exit /b 1
