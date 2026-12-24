@echo off
title Trash2Cash Launcher
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required to run Trash2Cash.
  goto failed
)
if not exist "backend\.env" (
  echo Copy backend\.env.example to backend\.env and configure SQL Server. See README.md.
  goto failed
)
if not exist "backend\node_modules\express\package.json" (
  call npm.cmd ci --prefix backend
  if errorlevel 1 goto failed
)

node scripts\run-local.mjs %*
if errorlevel 1 goto failed
exit /b 0

:failed
if /i not "%~1"=="--check" pause
exit /b 1
