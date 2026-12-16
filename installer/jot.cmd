@echo off
rem `jot` command for installed Jot: quick-note popup, or pass --open / --clipboard.
if "%~1"=="" (start "" "%~dp0..\..\..\Jot.exe" --capture) else (start "" "%~dp0..\..\..\Jot.exe" %*)
