@echo off
cd /d "%~dp0"
title Build CBT-SPENSA-EXAM.exe (SMP Negeri 1 Singaraja)
echo ============================================================
echo   Merakit CBT-SPENSA-EXAM.exe (Standalone Fullscreen Lock)
echo ============================================================

where py >nul 2>nul
if %errorlevel%==0 (
    set PYCMD=py
) else (
    set PYCMD=python
)

echo Menggunakan perintah Python: %PYCMD%
%PYCMD% -m pip install --upgrade pip
%PYCMD% -m pip install --upgrade pywebview pyinstaller pillow

echo Mengemas seluruh aset ujian dan runtime WebView2 ke dalam satu file .exe...
%PYCMD% -m PyInstaller --noconsole --onefile --clean ^
  --name "CBT-SPENSA-EXAM" ^
  --icon "logo-smpn1.ico" ^
  --collect-all webview ^
  --hidden-import clr ^
  --hidden-import pythonnet ^
  --hidden-import clr_loader ^
  --hidden-import webview.platforms.winforms ^
  --hidden-import webview.platforms.edgechromium ^
  --add-data "ujian.html;." ^
  --add-data "logo-smpn1.png;." ^
  --add-data "css\spensa-theme.css;css" ^
  --add-data "js\ujian.js;js" ^
  --add-data "js\firebase-config.js;js" ^
  cbt_spensa_pc.py

echo.
if exist "dist\CBT-SPENSA-EXAM.exe" (
    echo ============================================================
    echo   BERHASIL! File .exe siap dipakai di:
    echo   %cd%\dist\CBT-SPENSA-EXAM.exe
    echo ============================================================
) else (
    echo ============================================================
    echo   GAGAL! Periksa pesan error di atas.
    echo ============================================================
)
pause
