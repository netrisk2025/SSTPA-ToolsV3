$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
docker compose --env-file deploy/.env -f deploy/docker-compose.yml down
if ($LASTEXITCODE) { throw "Could not stop SSTPA" }
Write-Output "Stopped SSTPA. Named volumes and deploy/.env were preserved."
