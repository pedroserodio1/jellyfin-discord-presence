@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\presence.ps1" parar
timeout /t 5
