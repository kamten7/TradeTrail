@echo off
rem Stop the local TradeTrail stack started by scripts\start-local.bat.
rem Closes only the processes this project owns; leaves Docker Desktop alone.

echo ============================================================
echo   TradeTrail - local stop
echo ============================================================
echo.

for %%P in (5173 5174 5175 8080) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| find "LISTENING" ^| find ":%%P "') do (
    echo Stopping process %%I on port %%P ...
    taskkill /PID %%I /F >nul 2>nul
  )
)

echo.
echo Frontends and API stopped. MySQL left running (stop it with: docker compose stop mysql).
timeout /t 3 >nul
exit /b 0
