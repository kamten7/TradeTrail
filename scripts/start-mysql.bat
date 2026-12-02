@echo off
rem Start the project's MySQL container and wait until it reports healthy.
rem Safe to run repeatedly: an already-running container is left as is.

cd /d "%~dp0.."

echo Checking Docker ...
docker info >nul 2>nul
if errorlevel 1 (
  echo [FAIL] Docker is not running. Start Docker Desktop first.
  exit /b 1
)

docker compose up -d --wait mysql
if errorlevel 1 (
  echo [FAIL] MySQL did not start.
  exit /b 1
)

echo.
echo MySQL is healthy on 127.0.0.1:3311, database tradetrail_course.
exit /b 0
