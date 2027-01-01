<#
.SYNOPSIS
  Registers a daily Windows Task Scheduler job for GateWay incremental sync.
#>
param(
  [string]$RepoRoot = (Resolve-Path "$PSScriptRoot\..").Path,
  [string]$StartTime = '07:30'
)

$ErrorActionPreference = 'Stop'
$TaskName = 'GateWay-Garmin-DailySync'

$Action = New-ScheduledTaskAction `
  -Execute 'pwsh.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -Command `"Set-Location '$RepoRoot'; curl.exe -sf -X POST http://127.0.0.1:3000/api/sync/run -H 'Content-Type: application/json' -d '{""mode"":""incremental""}'`""

$Trigger = New-ScheduledTaskTrigger -Daily -At $StartTime
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null
Write-Host "Registered scheduled task '$TaskName' running daily at $StartTime."
