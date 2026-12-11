@echo off
chcp 65001 >nul
title E-MAHATA — النسخة الاحتياطية
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   [X] Node.js غير مثبّت على هذا الجهاز.
  echo       حمّله من: https://nodejs.org  ثم أعد تشغيل هذا الملف.
  echo.
  pause
  exit /b 1
)

echo.
echo   [1/2] التأكد من تعديلات الواجهة ...
node "tools\apply-patches.mjs"
if errorlevel 1 (
  echo.
  echo   [X] فشل تطبيق تعديلات الواجهة. راجع الرسالة أعلاه.
  echo.
  pause
  exit /b 1
)

echo.
echo   [2/2] تشغيل الخادم ...
echo   لإيقافه: اضغط Ctrl+C في هذه النافذة
echo.
node server.js

echo.
echo   توقّف الخادم.
pause
