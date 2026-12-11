@echo off
rem Double-click to open the dashboard. Keep this window open while you use it.
title Channel dashboard
"%~dp0..\tools\venv\Scripts\python.exe" "%~dp0server.py" --open
