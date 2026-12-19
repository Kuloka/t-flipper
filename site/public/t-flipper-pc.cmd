@echo off
rem T-FLIPPER: sends the track that plays and the load of this computer to the
rem PC Deck app of the device, over the USB cable. Nothing goes to the network and
rem nothing is installed. Close this window to stop. GPL-3.0.
rem The part below the colon line is PowerShell. "t-flipper-pc test" prints instead of sending.
title T-FLIPPER PC
set "TF_ARG=%~1"
set "TF_SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:TF_SELF); & ([ScriptBlock]::Create($t.Substring($t.LastIndexOf('#:::')))) "
if errorlevel 1 pause
exit /b
#:::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::::
$test = $env:TF_ARG -eq 'test'
Add-Type -AssemblyName System.Drawing, System.Runtime.WindowsRuntime

# ---- What plays: the same source as the media panel of Windows
$media = $null
try {
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $asTask = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    function Wait-Result($operation, $type) {
        $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
        if ($task.Wait(2000)) { $task.Result }
    }
    $media = Wait-Result ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch { Write-Host 'This Windows does not tell what is playing. The load still works.' }

function Get-Track {
    $none = @{ Title = ''; Artist = ''; Playing = 0 }
    if (-not $media) { return $none }
    try {
        $session = $media.GetCurrentSession()
        if (-not $session) { return $none }
        $info = Wait-Result ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        if (-not $info) { return $none }
        @{ Title = "$($info.Title)"; Artist = "$($info.Artist)"; Playing = [int]("$($session.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing') }
    } catch { $none }
}

# ---- Load
$nvidia = Get-Command nvidia-smi -ErrorAction SilentlyContinue
$memory = [double](Get-CimInstance Win32_OperatingSystem).TotalVisibleMemorySize

function Get-Load {
    $load = @(-1, -1, -1, -1, -1)
    try { $load[0] = [int](Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'" -ErrorAction Stop).PercentProcessorTime } catch {}
    try { $load[2] = [int](100 - 100 * (Get-CimInstance Win32_OperatingSystem -Property FreePhysicalMemory -ErrorAction Stop).FreePhysicalMemory / $memory) } catch {}
    # Only some boards report a temperature of the processor without administrator rights.
    try {
        $kelvin = (Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop | Measure-Object Temperature -Maximum).Maximum
        if ($kelvin -gt 283 -and $kelvin -lt 393) { $load[3] = [int]($kelvin - 273) }
    } catch {}
    if ($nvidia) {
        $line = "$(& $nvidia --query-gpu=utilization.gpu,temperature.gpu --format=csv,noheader,nounits 2>$null | Select-Object -First 1)"
        if ($line -match '(\d+)\D+(\d+)') { $load[1] = [int]$Matches[1]; $load[4] = [int]$Matches[2] }
    } else {
        try {
            $engines = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name LIKE '%engtype_3D'" -ErrorAction Stop
            $load[1] = [Math]::Min(100, [int]($engines | Measure-Object UtilizationPercentage -Sum).Sum)
        } catch {}
    }
    $load
}

# ---- Text becomes a picture here, so the device needs no fonts for it
$font = New-Object Drawing.Font('Segoe UI', 11, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
$format = New-Object Drawing.StringFormat([Drawing.StringFormat]::GenericTypographic)
$format.FormatFlags = $format.FormatFlags -bor [Drawing.StringFormatFlags]::NoWrap
$scratch = [Drawing.Graphics]::FromImage((New-Object Drawing.Bitmap(1, 1)))
$scratch.TextRenderingHint = 'SingleBitPerPixelGridFit'
$rows = 12

function ConvertTo-Line([string]$kind, [string]$text) {
    if (-not $text) { return "$kind 0 " }
    $width = [int][Math]::Min(512, [Math]::Ceiling($scratch.MeasureString($text, $font, 9999, $format).Width) + 1)
    $image = New-Object Drawing.Bitmap($width, $rows)
    $canvas = [Drawing.Graphics]::FromImage($image)
    $canvas.Clear([Drawing.Color]::White)
    $canvas.TextRenderingHint = 'SingleBitPerPixelGridFit'
    $canvas.DrawString($text, $font, [Drawing.Brushes]::Black, 0, -2, $format)
    $canvas.Dispose()
    $hex = New-Object Text.StringBuilder
    for ($y = 0; $y -lt $rows; $y++) {
        for ($x = 0; $x -lt $width; $x += 8) {
            $byte = 0
            for ($b = 0; $b -lt 8 -and $x + $b -lt $width; $b++) {
                if ($image.GetPixel($x + $b, $y).R -lt 128) { $byte = $byte -bor (1 -shl $b) }
            }
            $null = $hex.Append($byte.ToString('x2'))
        }
    }
    $image.Dispose()
    "$kind $width $hex"
}

# ---- The port
function Find-Port {
    foreach ($device in Get-CimInstance Win32_PnPEntity -Filter "PNPClass='Ports' AND DeviceID LIKE '%VID_0483&PID_5740%'") {
        if ($device.Name -match '\((COM\d+)\)') { return $Matches[1] }
    }
}

function Open-Deck([string]$name) {
    $port = New-Object IO.Ports.SerialPort($name, 115200)
    $port.DtrEnable = $true
    $port.WriteTimeout = 2000
    try {
        $port.Open()
        $port.Write("`rpc`r")
        $answer = ''
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 100
            $answer += $port.ReadExisting()
            if ($answer.Contains('T-FLIPPER PC 1')) { return $port }
        }
    } catch {
        $script:why = 'the port is taken. Close qFlipper and the T-FLIPPER page'
        $port.Dispose()
        return
    }
    $script:why = 'open PC Deck in the menu of the device'
    $port.Dispose()
}

$port = $null
$said = ''
function Say([string]$text) {
    if ($text -ne $script:said) { Write-Host "$(Get-Date -Format HH:mm:ss)  $text"; $script:said = $text }
}

while ($true) {
    if (-not $port -and -not $test) {
        $why = ''
        $name = Find-Port
        if ($name) { $port = Open-Deck $name } else { $why = 'plug in the device and wait until it is found' }
        if (-not $port) {
            Say "Waiting: $why."
            Start-Sleep 4
            continue
        }
        Say "Connected to $name."
        $sent = $null
    }
    $track = Get-Track
    $lines = @()
    $now = "$($track.Title)`n$($track.Artist)"
    if ($now -ne $sent) {
        $lines += ConvertTo-Line 'A' $track.Artist
        $lines += ConvertTo-Line 'T' $track.Title
        $sent = $now
    }
    $lines += "S $((Get-Load) -join ' ') $($track.Playing)"
    if ($test) { $lines; break }
    try {
        foreach ($line in $lines) { $port.Write("$line`n") }
        # The app was closed when the command line is back.
        if ($port.ReadExisting().Contains('>:')) { throw 'closed' }
    } catch {
        try { $port.Dispose() } catch {}
        $port = $null
        continue
    }
    Start-Sleep -Milliseconds 700
}
