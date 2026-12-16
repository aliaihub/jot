@echo off
rem Opens the Jot quick-note popup (starts Jot first if it isn't running).
rem   jot            quick note popup
rem   jot --open     full notes window
rem   jot --clipboard  save clipboard as a note
set "ELECTRON=%~dp0..\node_modules\electron\dist\electron.exe"
if "%~1"=="" (start "" "%ELECTRON%" "%~dp0.." --capture) else (start "" "%ELECTRON%" "%~dp0.." %*)
