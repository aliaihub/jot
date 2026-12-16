@echo off
rem `note` command for installed Jot: runs the CLI on Jot's built-in Node runtime (no Node.js install needed).
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\..\Jot.exe" "%~dp0note.js" %*
