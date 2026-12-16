# Makes Jot reachable from everywhere on this PC (current user only, no admin needed):
#   - adds jot\bin to your user PATH, so `note` and `jot` work in any terminal and in Win+R
#   - adds a "Jot" Start Menu shortcut, so Windows Search finds it
# Undo: run .\install.ps1 -Uninstall
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$bin = Join-Path $root 'bin'
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Jot.lnk'

$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$parts = @($userPath -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ne $bin.TrimEnd('\')) })

if ($Uninstall) {
  [Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'User')
  if (Test-Path $lnk) { Remove-Item $lnk }
  Write-Host 'Removed Jot from PATH and the Start Menu. Your notes are untouched.'
  return
}

if (-not (Test-Path $electron)) { throw "Run 'npm install' in $root first." }

[Environment]::SetEnvironmentVariable('Path', (($parts + $bin) -join ';'), 'User')

$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $electron
$s.Arguments = "`"$root`" --open"
$s.WorkingDirectory = $root
$s.Description = 'Jot: notes one keystroke away'
$s.Save()

Write-Host "Jot installed:"
Write-Host "  - 'note' and 'jot' now work in new terminals and in Win+R"
Write-Host "  - Start Menu shortcut: $lnk"
Write-Host "  - Turn on 'Start with Windows' from the tray icon so the hotkeys are always live"
