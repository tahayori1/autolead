@echo off
chcp 65001 >nul
setlocal

if not defined NODE_ENV set NODE_ENV=production
if not defined HOST set HOST=0.0.0.0
if not defined PORT set PORT=3000
if not defined INTRANET_MODE set INTRANET_MODE=true
if not defined DATA_DIR set DATA_DIR=.\data

if not exist "dist\server.cjs" (
  echo Building AutoLead standalone bundle...
  call npm run build
  if errorlevel 1 exit /b 1
)

if not exist "dist\index.html" (
  echo Building AutoLead standalone bundle...
  call npm run build
  if errorlevel 1 exit /b 1
)

echo Starting AutoLead in standalone intranet mode on http://%HOST%:%PORT% ...
node dist\server.cjs --production
