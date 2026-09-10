@echo off
rem ===========================================================================
rem PaperLab workbench launcher for Windows.
rem
rem start.sh boots everything -- dependencies, plugin install, dsh, workbench --
rem but needs bash. When DeepSeek Harness is already running, for example inside
rem DSH Desktop where the profile has dsh-paperlab loaded, this script starts only
rem the FastAPI half and reuses the plugin's already-listening HTTP trigger
rem endpoint, by default http://127.0.0.1:3923.
rem
rem Prerequisites:
rem     python -m venv .venv
rem     .venv\Scripts\python -m pip install -r server\requirements.txt
rem     cd web && pnpm install && pnpm run build
rem
rem Usage: double-click this file, or run it from a terminal.
rem     Browser: http://127.0.0.1:8210    Ctrl-C stops the workbench.
rem
rem Two deliberate choices in this file:
rem   * every message is ASCII -- cmd.exe reads a .cmd file with the active code
rem     page, and a UTF-8 batch file with non-ASCII text is mis-parsed;
rem   * no parentheses inside an if-block -- cmd closes the block at the first
rem     ")" even when it sits inside an echo message.
rem ===========================================================================
setlocal

cd /d "%~dp0"

rem Same .env convention as start.sh: KEY=VALUE lines, # starts a comment.
if exist ".env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%a in (".env") do set "%%a=%%b"
)

if "%SERVER_PORT%"=="" set "SERVER_PORT=8210"
if "%PLUGIN_PORT%"=="" set "PLUGIN_PORT=3923"
if "%PAPERLAB_HOME%"=="" set "PAPERLAB_HOME=%~dp0.paperlab-data"
if "%PAPERLAB_DSH_URL%"=="" set "PAPERLAB_DSH_URL=http://127.0.0.1:%PLUGIN_PORT%"
rem A Chinese Windows console defaults to cp936 and Python text I/O follows it,
rem so any library decoding tool output with the locale codec would break.
if "%PYTHONUTF8%"=="" set "PYTHONUTF8=1"

if not exist ".venv\Scripts\python.exe" (
  echo [paperlab] .venv not found. Initialise the backend first:
  echo [paperlab]     python -m venv .venv
  echo [paperlab]     .venv\Scripts\python -m pip install -r server\requirements.txt
  exit /b 1
)

if not exist "web\dist\index.html" (
  echo [paperlab] note: web\dist is missing, so http://127.0.0.1:%SERVER_PORT% would 404.
  echo [paperlab]       build it with: cd web ^&^& pnpm install ^&^& pnpm run build
)

rem The plugin only powers AI revisions; compile, annotations and history work
rem without it, so this is a warning rather than a failure.
powershell -NoProfile -Command "try { $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%PAPERLAB_DSH_URL%/api/health'; exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
  echo [paperlab] note: no answer from %PAPERLAB_DSH_URL%/api/health.
  echo [paperlab]       Start DeepSeek Harness with dsh-paperlab loaded, otherwise
  echo [paperlab]       revise-from-annotations answers 503; compile, annotations
  echo [paperlab]       and history keep working without the plugin.
)

echo [paperlab] workbench: http://127.0.0.1:%SERVER_PORT%   -   Ctrl-C to stop
".venv\Scripts\python.exe" -m uvicorn app.main:app --app-dir server --host 127.0.0.1 --port %SERVER_PORT%

endlocal
