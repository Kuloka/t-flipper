# A firmware for QEMU, in build_playground or build_playground_<board>. Never flash it.
param([ValidateSet("lilygo_t_display_s3", "m5stick_s3")][string]$Board = "lilygo_t_display_s3")
$root = Resolve-Path "$PSScriptRoot\..\.."
if (-not $env:IDF_PATH) { $env:IDF_PATH = "$HOME\esp\esp-idf-5.4.1" }
. "$env:IDF_PATH\export.ps1" *> $null
Set-Location $root
$build = if ($Board -eq "lilygo_t_display_s3") { "build_playground" } else { "build_playground_$Board" }
New-Item -ItemType Directory -Force $build | Out-Null
idf.py -B $build "-DFLIPPER_BOARD=$Board" -DFLIPPER_PLAYGROUND=1 "-DSDKCONFIG=$build/sdkconfig" "-DSDKCONFIG_DEFAULTS=sdkconfig;sdkconfig.defaults.$Board;tools/playground/sdkconfig.playground" build *> "$build\_log.txt"
$code = $LASTEXITCODE
"exit $code"
Select-String -Path "$build\_log.txt" -Pattern 'error:|undefined reference|bytes\. 0x|CMake Error' | Select-Object -First 25 | ForEach-Object Line
exit $code
