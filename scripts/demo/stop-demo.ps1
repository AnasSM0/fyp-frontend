<#
.SYNOPSIS
  Stops the demo backend (port 8000) and frontend (port 3100).

.DESCRIPTION
  Stops only python, uvicorn or node processes listening on those ports. Leaves the
  Postgres container and the hirdup_demo database as they are (rehearsal data is kept).
#>
$ErrorActionPreference = 'Continue'

foreach ($port in 8000, 3100) {
    $pids = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    if (-not $pids) { Write-Host "Port ${port}: nothing listening"; continue }
    foreach ($p in $pids) {
        $proc = Get-Process -Id $p -ErrorAction SilentlyContinue
        if (-not $proc) { continue }
        if ($proc.Name -notmatch '^(python|uvicorn|node)') {
            Write-Host "WARNING: port $port is held by '$($proc.Name)' (pid $p). Not stopping it." -ForegroundColor Yellow
            continue
        }
        taskkill /PID $p /T /F *> $null
        if ($LASTEXITCODE -eq 0) { Write-Host "Port ${port}: stopped $($proc.Name) (pid $p)" }
    }
}
