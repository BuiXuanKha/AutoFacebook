@echo off
setlocal EnableExtensions
chcp 65001 >nul
title ScanPostFB — Khởi động BE + FE + PostgreSQL

set "ROOT=%~dp0"
cd /d "%ROOT%"

if not exist "%ROOT%backend\package.json" (
  echo Khong tim thay thu muc backend. Dat file .bat tai thu muc goc AuToFacebook.
  pause
  exit /b 1
)

echo.
echo ============================================
echo   ScanPostFB — Dung cu cu ^& khoi dong lai
echo ============================================
echo.

call :KillListenPort 3847
call :KillListenPort 5174

where docker >nul 2>&1
if errorlevel 1 (
  echo [PostgreSQL] Khong co Docker trong PATH.
  echo              Bat Docker Desktop HOAC cai Postgres local port 5433 ^(xem .env^).
) else (
  echo [PostgreSQL] Docker compose up ^(port 5433^)...
  docker compose up -d
  if errorlevel 1 (
    echo [LOI] docker compose — kiem tra Docker Desktop da mo chua.
  ) else (
    docker compose restart db >nul 2>&1
    echo [PostgreSQL] Cho DB san sang...
    timeout /t 4 /nobreak >nul
  )
)

echo.
if not exist "%ROOT%backend\node_modules" (
  echo [API] Cai dependency lan dau...
  pushd "%ROOT%backend"
  call npm install
  if errorlevel 1 (
    echo [LOI] npm install backend that bai.
    popd
    pause
    exit /b 1
  )
  popd
)

if not exist "%ROOT%frontend\node_modules" (
  echo [Web] Cai dependency lan dau...
  pushd "%ROOT%frontend"
  call npm install
  if errorlevel 1 (
    echo [LOI] npm install frontend that bai.
    popd
    pause
    exit /b 1
  )
  popd
)

echo [API] Mo cua so moi — http://localhost:3847
start "ScanPostFB API :3847" /D "%ROOT%backend" cmd /k npm run dev

echo [Web] Mo cua so moi — http://localhost:5174
start "ScanPostFB Web :5174" /D "%ROOT%frontend" cmd /k npm run dev

timeout /t 5 /nobreak >nul

where curl >nul 2>&1
if not errorlevel 1 (
  curl -sf http://localhost:3847/health >nul 2>&1
  if errorlevel 1 (
    echo [API] Dang khoi dong — doi vai giay roi mo /health
  ) else (
    echo [API] Health OK
  )
)

echo.
echo --------------------------------------------
echo   Web:  http://localhost:5174
echo   API:  http://localhost:3847/health
echo   DB:   localhost:5433 ^(Docker^)
echo   Nho reload extension ScanPostFB trong Chrome
echo --------------------------------------------
echo.

start "" "http://localhost:5174"

pause
exit /b 0

:KillListenPort
set "_PORT=%~1"
echo [Port %_PORT%] Tat tien trinh dang LISTEN ^(neu co^)...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$port = %_PORT%;" ^
  "Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue ^|" ^
  "ForEach-Object { $_.OwningProcess } ^| Select-Object -Unique ^|" ^
  "ForEach-Object { Write-Host ('  - PID ' + $_);" ^
  "  Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }" 2>nul
if errorlevel 1 (
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%_PORT%" ^| findstr LISTENING') do (
    echo   - fallback taskkill PID %%a
    taskkill /PID %%a /F >nul 2>&1
  )
)
exit /b 0