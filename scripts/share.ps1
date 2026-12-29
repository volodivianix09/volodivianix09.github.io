# Публичная ссылка на Lexi с этого компьютера (без аккаунтов и настроек).
# Запуск из папки проекта:  powershell -ExecutionPolicy Bypass -File scripts\share.ps1
# Пока окно открыто — ссылка работает; Ctrl+C останавливает и туннель, и локальный сервер.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not (Test-Path (Join-Path (Get-Location) 'dist\index.html'))) {
    Write-Host 'Сборка не найдена — собираю...' -ForegroundColor Yellow
    npm run build
}

$port = 4180
$server = $null
$alreadyRunning = $false
try {
    $r = Invoke-WebRequest "http://127.0.0.1:$port/healthz" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) { $alreadyRunning = $true }
} catch { }

if (-not $alreadyRunning) {
    $env:PORT = "$port"
    $server = Start-Process -FilePath node -ArgumentList 'server.mjs' -PassThru -WindowStyle Hidden
    Remove-Item Env:PORT -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
    Write-Host "Локальный сервер запущен: http://127.0.0.1:$port (PID $($server.Id))" -ForegroundColor DarkGray
}

try {
    Write-Host 'Открываю публичную ссылку через serveo.net...' -ForegroundColor Cyan
    Write-Host 'Первый раз браузер покажет предупреждение Serveo — нажми «Continue to Site».' -ForegroundColor DarkGray
    ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o ServerAliveInterval=30 -R "80:127.0.0.1:$port" serveo.net
} finally {
    if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
}
