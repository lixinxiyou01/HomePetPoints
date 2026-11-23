@echo off
chcp 65001 >nul
title HomePetPoints Server
color 0A

rem ============================================================
rem  HomePetPoints one-click launcher
rem  NOTE: the project folder name contains a zero-width char
rem        (U+200C). We never type it here; instead we locate the
rem        folder via for /d wildcard at runtime. This avoids the
rem        cmd GBK/UTF-8 encoding trap.
rem  IMPORTANT: keep this file ASCII-only. Non-ASCII comments break
rem        cmd line parsing after chcp 65001.
rem ============================================================

set "ROOT=D:\workspace\mine"
if not exist "%ROOT%" goto :err_root

rem ---- locate outer folder ----
set "OUTER="
for /d %%A in ("%ROOT%\HomePetPoints*") do set "OUTER=%%~fA"
if not defined OUTER goto :err_dir

rem ---- locate inner folder (real project root, has server\app.js) ----
set "APP_DIR="
if exist "%OUTER%\server\app.js" set "APP_DIR=%OUTER%"
if not defined APP_DIR (
  for /d %%B in ("%OUTER%\HomePetPoints*") do set "APP_DIR=%%~fB"
)
if not defined APP_DIR goto :err_dir
if not exist "%APP_DIR%\server\app.js" goto :err_dir

cd /d "%APP_DIR%"

rem ---- runtime env ----
set "NODE_BIN=C:\Users\LiXin\.workbuddy\binaries\node\versions\22.22.2-6\node.exe"
set "NODE_PATH=C:\Users\LiXin\.workbuddy\binaries\node\workspace\node_modules"
if not defined PORT set "PORT=3000"

if not exist "%NODE_BIN%" (
  echo [ERROR] node.exe not found: %NODE_BIN%
  pause
  exit /b 1
)

echo [boot] HomePetPoints  http://localhost:%PORT%
echo [info] close this window to stop the server
echo ------------------------------------------------------------
"%NODE_BIN%" "server\app.js"

echo.
echo [exit] server stopped, code=%ERRORLEVEL%
pause
exit /b 0

:err_root
echo [ERROR] project root not found: %ROOT%
pause
exit /b 1

:err_dir
echo [ERROR] cannot locate server\app.js under %ROOT%
pause
exit /b 1
