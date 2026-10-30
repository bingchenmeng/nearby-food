@echo off
chcp 65001 >nul
cd /d "%~dp0"
node tools\set-food-location.js --list
echo.
node tools\set-food-location.js
echo.
pause
