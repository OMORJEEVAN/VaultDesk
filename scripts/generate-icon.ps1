$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$srcPng = Join-Path $projectRoot "resources\icon.png"
if (-not (Test-Path $srcPng)) {
    $srcPng = Join-Path $projectRoot "src\renderer\assets\logo.png"
}
if (-not (Test-Path $srcPng)) {
    Write-Host "No source icon PNG found; skipping icon.ico generation."
    exit 0
}

$destIco = Join-Path $projectRoot "resources\icon.ico"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destIco) | Out-Null

Add-Type -AssemblyName System.Drawing

function New-ResizedBitmap {
    param([System.Drawing.Image]$Source, [int]$Size)
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.DrawImage($Source, 0, 0, $Size, $Size)
    $g.Dispose()
    return $bmp
}

function Convert-BitmapToDibBytes {
    param([System.Drawing.Bitmap]$Bmp)
    $w = $Bmp.Width
    $h = $Bmp.Height
    $rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
    $bmpData = $Bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $stride = [Math]::Abs($bmpData.Stride)
    $rawBytes = New-Object byte[] ($stride * $h)
    [System.Runtime.InteropServices.Marshal]::Copy($bmpData.Scan0, $rawBytes, 0, $rawBytes.Length)
    $Bmp.UnlockBits($bmpData)

    $andRowStride = ([int][Math]::Floor(($w + 31) / 32)) * 4
    $xorSize = $w * $h * 4
    $andSize = $andRowStride * $h

    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)

    # BITMAPINFOHEADER (40 bytes)
    $bw.Write([uint32]40)
    $bw.Write([int32]$w)
    $bw.Write([int32]($h * 2))  # Combined XOR + AND height
    $bw.Write([uint16]1)        # biPlanes
    $bw.Write([uint16]32)       # biBitCount
    $bw.Write([uint32]0)        # BI_RGB
    $bw.Write([uint32]($xorSize + $andSize))
    $bw.Write([int32]0)
    $bw.Write([int32]0)
    $bw.Write([uint32]0)
    $bw.Write([uint32]0)

    # XOR pixels (bottom-up 32-bpp BGRA)
    for ($y = $h - 1; $y -ge 0; $y--) {
        $rowStart = $y * $stride
        $bw.Write($rawBytes, $rowStart, $w * 4)
    }

    # AND mask (bottom-up 1-bpp)
    $andRow = New-Object byte[] $andRowStride
    for ($y = $h - 1; $y -ge 0; $y--) {
        [Array]::Clear($andRow, 0, $andRow.Length)
        $rowStart = $y * $stride
        for ($x = 0; $x -lt $w; $x++) {
            $alpha = $rawBytes[$rowStart + ($x * 4) + 3]
            if ($alpha -lt 128) {
                $byteIdx = [int][Math]::Floor($x / 8)
                $bitIdx = 7 - ($x % 8)
                $andRow[$byteIdx] = [byte]($andRow[$byteIdx] -bor (1 -shl $bitIdx))
            }
        }
        $bw.Write($andRow)
    }

    $bw.Flush()
    $bytes = $ms.ToArray()
    $bw.Dispose()
    $ms.Dispose()
    return ,$bytes
}

function Convert-BitmapToPngBytes {
    param([System.Drawing.Bitmap]$Bmp)
    $ms = New-Object System.IO.MemoryStream
    $Bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()
    $ms.Dispose()
    return ,$bytes
}

$sizes = @(16, 24, 32, 48, 64, 256)
$entries = @()
$srcImg = [System.Drawing.Image]::FromFile($srcPng)

try {
    foreach ($sz in $sizes) {
        $bmp = New-ResizedBitmap -Source $srcImg -Size $sz
        try {
            if ($sz -eq 256) {
                $frameData = Convert-BitmapToPngBytes -Bmp $bmp
            } else {
                $frameData = Convert-BitmapToDibBytes -Bmp $bmp
            }
            $entries += [PSCustomObject]@{
                Size = $sz
                Data = $frameData
            }
        } finally {
            $bmp.Dispose()
        }
    }
} finally {
    $srcImg.Dispose()
}

$outMs = New-Object System.IO.MemoryStream
$outBw = New-Object System.IO.BinaryWriter($outMs)

# ICONDIR header (6 bytes)
$outBw.Write([uint16]0)
$outBw.Write([uint16]1)
$outBw.Write([uint16]$entries.Count)

$offset = 6 + (16 * $entries.Count)
foreach ($entry in $entries) {
    $wByte = if ($entry.Size -ge 256) { [byte]0 } else { [byte]$entry.Size }
    $hByte = if ($entry.Size -ge 256) { [byte]0 } else { [byte]$entry.Size }
    $outBw.Write($wByte)
    $outBw.Write($hByte)
    $outBw.Write([byte]0)
    $outBw.Write([byte]0)
    $outBw.Write([uint16]1)
    $outBw.Write([uint16]32)
    $outBw.Write([uint32]$entry.Data.Length)
    $outBw.Write([uint32]$offset)
    $offset += $entry.Data.Length
}

foreach ($entry in $entries) {
    $outBw.Write([byte[]]$entry.Data, 0, $entry.Data.Length)
}

$outBw.Flush()
$tmpIco = "$destIco.tmp"
[System.IO.File]::WriteAllBytes($tmpIco, $outMs.ToArray())
Move-Item -Path $tmpIco -Destination $destIco -Force
$outBw.Dispose()
$outMs.Dispose()
Write-Host "Generated multi-resolution icon at $destIco"
