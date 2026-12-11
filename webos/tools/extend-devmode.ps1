# Extends the LG Developer Mode session (1000 hour timer) so sideloaded apps are not removed.
# Template: holds no token or IP. The token is read from the TV through the webOS CLI and
# cached outside the repo in %LOCALAPPDATA%\MyStremio, so the task also works while the TV is off.
#
#   .\extend-devmode.ps1             extend once (device name "tv" from ares-setup-device)
#   .\extend-devmode.ps1 -Install    copy this script to %LOCALAPPDATA%\MyStremio and run it daily
param([string]$Device = 'tv', [switch]$Install)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'MyStremio'
$tokenFile = Join-Path $dir 'devmode-token.txt'
New-Item -ItemType Directory -Force $dir | Out-Null

if ($Install) {
  $target = Join-Path $dir 'extend-devmode.ps1'
  Copy-Item $PSCommandPath $target -Force
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$target`" -Device $Device"
  $trigger = New-ScheduledTaskTrigger -Daily -At 12:00
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable
  Register-ScheduledTask -TaskName 'MyStremio Extend webOS Dev Mode' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Output "Installed daily task; script at $target"
}

try {
  $token = (ares-novacom --device $Device --run 'cat /var/luna/preferences/devmode_enabled' | Where-Object { $_.Trim() } | Select-Object -Last 1).Trim()
  if ($token -notmatch '^\S+$') { throw "Unexpected token output: $token" }
  Set-Content $tokenFile $token -NoNewline
} catch {
  if (-not (Test-Path $tokenFile)) { throw "TV not reachable and no cached token yet: $_" }
  $token = (Get-Content $tokenFile -Raw).Trim()
}

$result = Invoke-RestMethod "https://developer.lge.com/secure/ResetDevModeSession.dev?sessionToken=$token"
$line = "$(Get-Date -Format s) $($result | ConvertTo-Json -Compress)"
Add-Content (Join-Path $dir 'extend-devmode.log') $line
Write-Output $line
