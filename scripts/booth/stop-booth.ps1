<#
.SYNOPSIS
  Stops the booth backend (port 8000) and frontend (port 3000).

.DESCRIPTION
  Stops only processes that listen on ports 8000 and 3000.
  It does NOT remove or stop any Docker container, so the booth database and its
  volume stay as they are. After stopping, it only LISTS leftover code-runner
  containers (names starting with hirdup-runner) and prints a hint.
#>
$ErrorActionPreference = 'Continue'

foreach ($port in 8000, 3000) {
    $pids = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    if (-not $pids) { Write-Host "Port ${port}: nothing listening"; continue }
    foreach ($p in $pids) {
        # /T also ends child processes started by the server.
        taskkill /PID $p /T /F *> $null
        Write-Host "Port ${port}: stopped process $p"
    }
}

Start-Sleep -Seconds 2
foreach ($port in 8000, 3000) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        Write-Host "WARNING: port $port is still in use." -ForegroundColor Yellow
    } else {
        Write-Host "Port $port is free."
    }
}

# Hint only. Nothing is removed here.
docker info *> $null
if ($LASTEXITCODE -eq 0) {
    $left = docker ps -a --filter "name=hirdup-runner" --format '{{.Names}} ({{.Status}})'
    if ($left) {
        Write-Host "Code-runner containers still present (not removed):"
        $left | ForEach-Object { Write-Host "  $_" }
        Write-Host "They are safe to leave. Remove them yourself only if you want to."
    }
}
Write-Host "The database container hirdup-booth-postgres and its volume were left alone."
