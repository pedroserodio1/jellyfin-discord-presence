# Runs the app in the background (no window), logging to logs\presence.log.
#   presence.ps1 start | stop | status | install | uninstall
# "install" creates a scheduled task that starts the app when you sign in to Windows.
param(
  [ValidateSet('start', 'stop', 'status', 'install', 'uninstall')]
  [string]$Action = 'status'
)
$ErrorActionPreference = 'Stop'

$Root = Split-Path $PSScriptRoot -Parent
$Entry = Join-Path $Root 'src\index.ts'
$LogDir = Join-Path $Root 'logs'
$Log = Join-Path $LogDir 'presence.log'
$TaskName = 'Jellyfin Discord Presence'

function Get-ConhostArgs {
  # Node 24+ runs the TypeScript directly; anything older cannot even parse src/index.ts.
  $node = Get-Command node -ErrorAction SilentlyContinue
  $version = if ($node) { & $node.Source --version } else { '' }
  if (-not ($version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 24)) {
    $found = if ($version) { " (found $version)" } else { '' }
    Write-Host "Node.js 24 or newer is required$found. Install it with:" -ForegroundColor Yellow
    Write-Host '  winget install OpenJS.NodeJS.LTS'
    Write-Host 'Then open a new terminal (so PATH is updated) and try again.'
    exit 1
  }
  # conhost --headless runs the console with no window; cmd does the redirection to the log.
  # ponytail: the log only grows when the presence changes (a few lines per episode); no rotation.
  "--headless cmd.exe /c `"`"$($node.Source)`" `"$Entry`" >> `"$Log`" 2>&1`""
}

function Get-App {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Entry) }
}

function Show-Status {
  $app = Get-App
  if ($app) {
    $p = Get-Process -Id $app[0].ProcessId
    'Running (PID {0}) | RAM {1:N0} MB | CPU used since start: {2:N1}s' -f $p.Id, ($p.WorkingSet64 / 1MB), $p.TotalProcessorTime.TotalSeconds
  } else {
    'Stopped.'
  }
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  'Starts with Windows: ' + $(if ($task) { 'yes' } else { 'no' })
  if (Test-Path $Log) {
    "`nLast lines of $Log`:"
    Get-Content $Log -Tail 8 -Encoding UTF8
  }
}

switch ($Action) {
  'start' {
    if (Get-App) { 'Already running.' }
    else {
      New-Item -ItemType Directory -Force $LogDir | Out-Null
      Start-Process conhost.exe -ArgumentList (Get-ConhostArgs) -WorkingDirectory $Root -WindowStyle Hidden
      Start-Sleep -Seconds 3
      if (-not (Get-App)) { throw "Did not start. See $Log" }
      'Started in the background.'
    }
    Show-Status
  }
  'stop' {
    $app = Get-App
    if ($app) { $app | ForEach-Object { Stop-Process -Id $_.ProcessId }; 'Stopped. Discord clears the presence by itself.' }
    else { 'Was not running.' }
  }
  'status' { Show-Status }
  'install' {
    New-Item -ItemType Directory -Force $LogDir | Out-Null
    $user = "$env:USERDOMAIN\$env:USERNAME"
    $taskAction = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument (Get-ConhostArgs) -WorkingDirectory $Root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    # No time limit (Windows kills tasks after 72h by default) and keep running on battery.
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
      -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $trigger -Settings $settings `
      -Principal $principal -Description 'Shows what is playing on Jellyfin as Discord Rich Presence.' -Force | Out-Null
    "Task '$TaskName' created: the app starts by itself when you sign in to Windows."
  }
  'uninstall' {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    "Task '$TaskName' removed. The app no longer starts with Windows."
  }
}
