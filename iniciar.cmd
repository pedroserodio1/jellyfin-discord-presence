@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\presence.ps1" iniciar
timeout /t 8
