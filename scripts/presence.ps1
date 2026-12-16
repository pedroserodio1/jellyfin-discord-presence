# Controla o app em segundo plano (sem janela), com log em logs\presence.log.
#   presence.ps1 iniciar | parar | status | instalar | remover
# "instalar" cria uma tarefa agendada que inicia o app quando você entra no Windows.
param(
  [ValidateSet('iniciar', 'parar', 'status', 'instalar', 'remover')]
  [string]$Acao = 'status'
)
$ErrorActionPreference = 'Stop'

$Root = Split-Path $PSScriptRoot -Parent
$Entry = Join-Path $Root 'src\index.ts'
$LogDir = Join-Path $Root 'logs'
$Log = Join-Path $LogDir 'presence.log'
$TaskName = 'Jellyfin Discord Presence'

# conhost --headless roda o console sem abrir janela; o cmd faz o redirecionamento para o log.
# ponytail: o log só cresce quando a presença muda (algumas linhas por episódio); sem rotação.
$Node = (Get-Command node).Source
$ConhostArgs = "--headless cmd.exe /c `"`"$Node`" `"$Entry`" >> `"$Log`" 2>&1`""

function Get-App {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Entry) }
}

function Show-Status {
  $app = Get-App
  if ($app) {
    $p = Get-Process -Id $app[0].ProcessId
    'Rodando (PID {0}) | RAM {1:N0} MB | CPU usada desde o início: {2:N1}s' -f $p.Id, ($p.WorkingSet64 / 1MB), $p.TotalProcessorTime.TotalSeconds
  } else {
    'Parado.'
  }
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  'Inicia com o Windows: ' + $(if ($task) { 'sim' } else { 'não' })
  if (Test-Path $Log) {
    "`nÚltimas linhas de $Log`:"
    Get-Content $Log -Tail 8 -Encoding UTF8
  }
}

switch ($Acao) {
  'iniciar' {
    if (Get-App) { 'Já está rodando.' }
    else {
      New-Item -ItemType Directory -Force $LogDir | Out-Null
      Start-Process conhost.exe -ArgumentList $ConhostArgs -WorkingDirectory $Root -WindowStyle Hidden
      Start-Sleep -Seconds 3
      if (-not (Get-App)) { throw "Não iniciou. Veja $Log" }
      'Iniciado em segundo plano.'
    }
    Show-Status
  }
  'parar' {
    $app = Get-App
    if ($app) { $app | ForEach-Object { Stop-Process -Id $_.ProcessId }; 'Parado. O Discord limpa a presença sozinho.' }
    else { 'Não estava rodando.' }
  }
  'status' { Show-Status }
  'instalar' {
    New-Item -ItemType Directory -Force $LogDir | Out-Null
    $user = "$env:USERDOMAIN\$env:USERNAME"
    $action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument $ConhostArgs -WorkingDirectory $Root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    # Sem limite de tempo (o padrão do Windows mata a tarefa depois de 72h) e sem parar na bateria.
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
      -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
      -Principal $principal -Description 'Mostra no Discord o que está tocando no Jellyfin.' -Force | Out-Null
    "Tarefa '$TaskName' criada: o app inicia sozinho quando você entrar no Windows."
  }
  'remover' {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    "Tarefa '$TaskName' removida. O app não inicia mais com o Windows."
  }
}
