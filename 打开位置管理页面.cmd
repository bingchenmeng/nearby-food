@echo off
chcp 65001 >nul
cd /d "%~dp0"
node tools\location-admin.js --open
if errorlevel 1 pause
