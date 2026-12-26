$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
foreach ($entry in Get-Content -LiteralPath SHA256SUMS) {
    if ($entry -notmatch '^([0-9a-f]{64})  (.+)$') { throw "Invalid manifest line" }
    $digest = $Matches[1]
    $file = $Matches[2]
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $digest) { throw "Invalid digest for $file" }
}
if (Test-Path images.tar) {
    docker image load -i images.tar
    if ($LASTEXITCODE) { throw "Docker image import failed" }
}
if (!(Test-Path deploy/.env)) {
    function New-SstpaPassword {
        $bytes = New-Object byte[] 24
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        return [BitConverter]::ToString($bytes).Replace('-', '')
    }
    @("NEO4J_PASSWORD=$(New-SstpaPassword)", "GRAFANA_PASSWORD=$(New-SstpaPassword)", "SSTPA_HOST=localhost") |
        Set-Content -Encoding ASCII -LiteralPath deploy/.env
}
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --no-build --pull never --wait
if ($LASTEXITCODE) { throw "SSTPA startup failed" }
Write-Output "SSTPA started at https://localhost. See README.md for the local certificate."
