@echo off
rem Malice: build and run.
rem   malice.bat        release build (fast, low memory, no console window), then launch
rem   malice.bat dev    live-reload dev build with logs in this window
rem   malice.bat web    web version: build the browser app, run malice-server on http://127.0.0.1:8787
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

if /i "%~1"=="web" goto :web

if /i "%~1"=="dev" (
  call npm run tauri dev
  exit /b !errorlevel!
)

echo Building Malice (release)...
call npm run tauri build -- --no-bundle || goto :fail

echo Launching...
start "" "%~dp0src-tauri\target\release\malice.exe"
exit /b 0

:web
rem Google sign-in settings from .env, if there is one (KEY=value lines, # for comments).
if exist .env (
  for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do set "%%A=%%B"
)
if not defined MALICE_GOOGLE_CLIENT_ID if defined GOOGLE_CLIENT_ID set "MALICE_GOOGLE_CLIENT_ID=!GOOGLE_CLIENT_ID!"
if not defined MALICE_GOOGLE_CLIENT_SECRET if defined GOOGLE_CLIENT_SECRET set "MALICE_GOOGLE_CLIENT_SECRET=!GOOGLE_CLIENT_SECRET!"
if not defined MALICE_GOOGLE_CLIENT_ID echo No Google client set: the web app runs signed out ^(see docs\web.md^).

echo Building the web app...
call npm run build:web || goto :fail
echo.
echo Starting malice-server. The first run compiles it ^(a few minutes^).
echo When it says it is listening, open http://127.0.0.1:8787
echo Press Ctrl+C here to stop it.
echo.
call npm run server
exit /b !errorlevel!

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
