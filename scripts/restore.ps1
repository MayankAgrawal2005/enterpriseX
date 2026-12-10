# PowerShell PostgreSQL Restore Script (Isolated Test DB Only)
param(
  [Parameter(Mandatory=$true)][string]$TestDatabaseUrl,
  [Parameter(Mandatory=$true)][string]$DumpFile
)

if ($TestDatabaseUrl -match "supabase\.co" -or $TestDatabaseUrl -match "pooler\.supabase") {
  throw "Safety guard: Refusing to run destructive restore against a cloud Supabase URL."
}

Write-Host "Restoring $DumpFile into isolated test database..."
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$TestDatabaseUrl" "$DumpFile"
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed" }
Write-Host "Restore verification completed."
