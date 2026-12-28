@echo off
chcp 65001 >nul
setlocal

if not defined NODE_ENV set NODE_ENV=production
if not defined HOST set HOST=0.0.0.0
if not defined PORT set PORT=3000
if not defined INTRANET_MODE set INTRANET_MODE=true
if not defined DATA_DIR set DATA_DIR=.\data

set NEED_BUILD=0
if not exist "dist\server.cjs" set NEED_BUILD=1
if not exist "dist\index.html" set NEED_BUILD=1
if "%NEED_BUILD%"=="0" (
  node -e "const fs=require('fs');const d=fs.statSync('dist/server.cjs').mtimeMs;const srcs=['server.ts','server/divarService.ts','server/mysqlApi.ts','server/mysqlAppStore.ts'].filter(f=>fs.existsSync(f));process.exit(srcs.some(f=>fs.statSync(f).mtimeMs>d)?1:0);"
  if errorlevel 1 set NEED_BUILD=1
)

if "%NEED_BUILD%"=="1" (
  echo Building AutoLead standalone bundle...
  call npm run build
  if errorlevel 1 exit /b 1
)

echo Starting AutoLead in standalone intranet mode on http://%HOST%:%PORT% ...
node dist\server.cjs --production
