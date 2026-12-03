Add-Type -AssemblyName System.Drawing

function Save-Icon {
    param([int]$Size, [string]$Path)
    $bmp = New-Object System.Drawing.Bitmap $Size, $Size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::FromArgb(255, 234, 88, 12))
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
    $margin = [int]($Size * 0.22)
    $g.FillRectangle($brush, $margin, $margin, $Size - 2 * $margin, $Size - 2 * $margin)
    $g.Dispose()
    $dir = Split-Path $Path -Parent
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$iconDir = Join-Path $root "extension\icons"
foreach ($size in @(16, 32, 48, 128)) {
    Save-Icon -Size $size -Path (Join-Path $iconDir "icon$size.png")
}
Write-Host "Icons saved to $iconDir"