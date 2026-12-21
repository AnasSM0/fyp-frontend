<#
.SYNOPSIS
  Stops the booth backend (port 8000) and frontend (port 3000).

.DESCRIPTION
  Stops only python, uvicorn or node processes that listen on ports 8000 and 3000.
  Any other owner of those ports (for example Docker's port proxy) is skipped with
  a warning. It does NOT remove or stop any Docker container, so the booth database
  and its volume stay as they are. After stopping, it only LISTS leftover code-runner
  containers (label hirdup-runner; their names are random) and prints a hint.
#>
$ErrorActionPreference = 'Continue'

foreach ($port in 8000, 3000) {
    $pids = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    if (-not $pids) { Write-Host "Port ${port}: nothing listening"; continue }
    foreach ($p in $pids) {
        $proc = Get-Process -Id $p -ErrorAction SilentlyContinue
        if (-not $proc) { Write-Host "Port ${port}: process $p already gone"; continue }
        if ($proc.Name -notmatch '^(python|uvicorn|node)') {
            Write-Host "WARNING: port $port is held by '$($proc.Name)' (pid $p). Not stopping it." -ForegroundColor Yellow
            continue
        }
        # /T also ends child processes started by the server.
        taskkill /PID $p /T /F *> $null
        if ($LASTEXITCODE -eq 0) { Write-Host "Port ${port}: stopped $($proc.Name) (pid $p)" }
        else { Write-Host "WARNING: could not stop $($proc.Name) (pid $p)." -ForegroundColor Yellow }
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
    # Runner containers get random names; the runner labels every one with hirdup-runner.
    $left = @(docker ps -a --filter "label=hirdup-runner" --format '{{.Names}} {{.Image}} ({{.Status}})')
    if ($left.Count -gt 0) {
        Write-Host "Code-runner containers still present (not removed): $($left.Count)"
        $left | Select-Object -First 10 | ForEach-Object { Write-Host "  $_" }
        if ($left.Count -gt 10) { Write-Host "  ... and $($left.Count - 10) more" }
        Write-Host "The warm-pool ones exit by themselves within 30 minutes; hirdup-sql-sandbox stays until stopped."
        Write-Host "To stop them all now (they delete themselves when stopped):"
        Write-Host "  docker ps -q --filter label=hirdup-runner | ForEach-Object { docker stop `$_ }"
    }
}
Write-Host "The database container hirdup-booth-postgres and its volume were left alone."
