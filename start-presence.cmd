@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\presence.ps1" start
timeout /t 8
