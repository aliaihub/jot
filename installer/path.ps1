# Adds or removes Jot's command folder (note, jot) on the current user's PATH. Called by the installer.
param([switch]$Add, [switch]$Remove)
$dir = $PSScriptRoot.TrimEnd('\')
$old = [Environment]::GetEnvironmentVariable('Path', 'User')
$parts = @(($old -split ';') | Where-Object { $_ -and ($_.TrimEnd('\') -ne $dir) })
if ($Add) { $parts += $dir }
$new = $parts -join ';'
if ($new -ne $old) { [Environment]::SetEnvironmentVariable('Path', $new, 'User') }
