#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Starts the home server with Windows: a scheduled task, run at startup with the current account.

.DESCRIPTION
  Run once, in PowerShell opened as administrator (only registering the task needs it; the task
  itself runs with the user's account, without elevation). Run it again to change the task: it is
  replaced. The task:
  - starts at boot, even before anyone signs in, and is restarted every minute if it stops;
  - runs `node server/supervisor.ts` from this clone: the server, restarted if it falls, and the
    updates started from the app (git and npm must be on the account's PATH); its output is
    appended to logs\server.log;
  - has no time limit (the Task Scheduler stops a task after 72 h by default).
  The firewall gets a rule for the port on private networks only: a task has no window, so Windows
  cannot ask for it.

.EXAMPLE
  .\scripts\install-task.ps1
  .\scripts\install-task.ps1 -Port 8790
#>
param(
  [string]$TaskName = 'Genealogie',
  [int]$Port = 8789
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
if (-not (Test-Path (Join-Path $root 'dist\index.html'))) { throw 'dist\ is missing: run npm run build first' }
if (-not (Test-Path (Join-Path $root 'data\users.json'))) { Write-Warning 'No account yet: create one with npm run user -- add <name>' }
New-Item -ItemType Directory -Force (Join-Path $root 'logs') | Out-Null

# A task that runs while nobody is signed in needs the account's password (a Microsoft account's
# password, not the PIN). Windows keeps it; this script does not.
$cred = Get-Credential "$env:USERDOMAIN\$env:USERNAME" -Message 'Windows password of this account (not the PIN)'

# cmd.exe sets the port and appends the output to the log, which a task cannot do by itself.
$command = "set PORT=$Port&& `"$node`" server\supervisor.ts >> logs\server.log 2>&1"
$action = New-ScheduledTaskAction -Execute $env:ComSpec -Argument "/d /c `"$command`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Force | Out-Null

$rule = "$TaskName ($Port)"
if (-not (Get-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort $Port -Profile Private -Action Allow | Out-Null
}

Start-ScheduledTask -TaskName $TaskName
Write-Host "Task '$TaskName' started: http://${env:COMPUTERNAME}:$Port (log: logs\server.log)"
