# ScanPostFB — chạy PostgreSQL (Docker nếu có) + API
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($docker) {
    Write-Host "Khoi dong PostgreSQL (docker compose)..."
    docker compose up -d
    Start-Sleep -Seconds 3
} else {
    Write-Host "Khong tim thay Docker. Dam bao PostgreSQL dang chay va DATABASE_URL trong .env dung."
}

Write-Host "Khoi dong API port 3847..."
Set-Location (Join-Path $root "backend")
if (-not (Test-Path "node_modules")) { npm install }
npm run dev