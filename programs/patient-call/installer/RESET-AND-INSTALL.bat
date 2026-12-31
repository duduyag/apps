@echo off
title PatientCall installer
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0files\install.ps1" -Reset
echo.
pause
