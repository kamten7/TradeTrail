@echo off
rem One-click local start for TradeTrail: MySQL + Spring Boot API + three Vite frontends.
rem Re-runnable: anything already listening is detected and skipped.
rem Usage: double-click this file, or run "scripts\start-local.bat" from a terminal.
rem Port checks use PowerShell so the script works from cmd, PowerShell or Git Bash.

set "ROOT=%~dp0.."
set "MVN=D:\maven\apache-maven-3.9.16\bin\mvn.cmd"
set "NODEDIR=C:\nvm4w\nodejs"

cd /d "%ROOT%"

echo ============================================================
echo   TradeTrail - local start
echo ============================================================
echo.

rem ---------- 1. MySQL ----------
call :isListening 3311
if errorlevel 1 (
  echo [1/3] Starting MySQL on 3311 ...
  docker compose up -d --wait mysql
  if errorlevel 1 (
    echo [FAIL] MySQL did not start. Is Docker Desktop running?
    ping -n 6 127.0.0.1 >nul
    exit /b 1
  )
) else (
  echo [1/3] MySQL already running on 3311 - skipped.
)

rem ---------- 2. Backend API ----------
call :isListening 8080
if errorlevel 1 (
  echo [2/3] Starting Spring Boot API on 8080 ...
  start "TradeTrail API" /D "%ROOT%" cmd /k ""%MVN%" -q spring-boot:run"
  echo       New console opened. Wait for "Started TradeTrailApplication".
) else (
  echo [2/3] API already listening on 8080 - skipped.
)

rem ---------- 3. Frontends ----------
call :isListening 5173
if errorlevel 1 (
  echo [3/3] Starting frontends on 5173 / 5174 / 5175 ...
  start "TradeTrail Web" /D "%ROOT%" cmd /k "set PATH=%NODEDIR%;%%PATH%% && npm --prefix frontend run dev"
) else (
  echo [3/3] Frontends already listening - skipped.
)

rem ---------- 4. Wait for API ----------
echo.
echo Waiting for the API to answer on 8080 ...
set /a tries=0
:wait
set /a tries+=1
ping -n 2 127.0.0.1 >nul
curl -s -o nul http://127.0.0.1:8080/session
if errorlevel 1 (
  if %tries% lss 45 (
    goto wait
  )
  echo [WARN] API did not answer yet - check the "TradeTrail API" console.
)

echo.
echo ============================================================
echo   Customer   http://127.0.0.1:5173/    customer  / customer123
echo   Merchant   http://127.0.0.1:5174/    merchant  / merchant123
echo   Logistics  http://127.0.0.1:5175/    logistics / logistics123
echo ============================================================
echo   Open three DIFFERENT ports - cookies are shared per host,
echo   so one role per port, otherwise the sessions overwrite.
echo.
ping -n 3 127.0.0.1 >nul
start "" http://127.0.0.1:5173/
start "" http://127.0.0.1:5174/
start "" http://127.0.0.1:5175/
exit /b 0

rem ---------- helper: exit 0 when the given port has a listener ----------
:isListening
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %1 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >nul 2>nul
exit /b %errorlevel%
