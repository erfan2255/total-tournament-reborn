@echo off
title TOTAL TOURNAMENT REBORN - Server & Launcher
echo =================================================
echo   TOTAL TOURNAMENT REBORN v1.0.0
echo   Revived by erfan2255 (github.com/erfan2255)
echo =================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed!
  echo Please install Node.js 18+ from https://nodejs.org/ and run this again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] Installing dependencies ^(first time only^)...
  call npm install
  if %errorlevel% neq 0 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [2/3] Building HD web client...
  call npm run build
  if %errorlevel% neq 0 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

echo [3/3] Starting Total Tournament Reborn server...
echo Opening http://localhost:3000 in your browser...
start "" "http://localhost:3000"
call npm start
pause
