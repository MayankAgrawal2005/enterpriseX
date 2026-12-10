# PowerShell PostgreSQL Backup Script (Non-destructive)
param(
  [Parameter(Mandatory=$true)][string]$DatabaseUrl,
  [string]$OutputDir = ".\backups"
)

if (!(Test-Path $OutputDir)) { New-Item -ItemType Directory -Path $OutputDir | Out-Null }
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$outFile = Join-Path $OutputDir "enterprisex_$timestamp.dump"

Write-Host "Creating PostgreSQL custom-format backup at $outFile..."
pg_dump "$DatabaseUrl" --format=custom --no-owner --no-privileges --file="$outFile"
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
Write-Host "Backup completed: $outFile"
