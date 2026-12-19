# Turns the addresses of crash_log.txt into functions and source lines.
#
#   tools\decode_crash.ps1 crash_log.txt build_t_embed\furi_esp32.elf
#
# The ELF file has to come from the same build as the firmware on the device.
param([Parameter(Mandatory)][string]$Log, [Parameter(Mandatory)][string]$Elf)
$tool = Get-ChildItem "$env:USERPROFILE\.espressif\tools\xtensa-esp-elf\*\xtensa-esp-elf\bin\xtensa-esp32s3-elf-addr2line.exe" | Select-Object -Last 1
foreach ($line in Get-Content $Log) {
    $line
    $chain = [regex]::Matches($line, '0x4[0-9a-f]{7}') | ForEach-Object { $_.Value }
    if ($chain -and $line -match '^\s') { & $tool.FullName -pfiaC -e $Elf $chain }
}
