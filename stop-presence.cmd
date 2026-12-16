@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\presence.ps1" stop
timeout /t 5
