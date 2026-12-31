param([switch]$Reset)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
$esptool = Join-Path $here 'esptool.exe'
$log = Join-Path $root 'install-log.txt'
function Say($t, $c = 'White') { Write-Host $t -ForegroundColor $c; Add-Content -Path $log -Value $t }
function Tool([string[]]$a) {
  # esptool writes warnings to stderr; judge by exit code only
  $ErrorActionPreference = 'Continue'
  & $esptool @a 2>&1 | ForEach-Object { "$_" } | Tee-Object -Variable out | Out-Host
  $code = $LASTEXITCODE
  Add-Content -Path $log -Value ($out | Where-Object { $_ -notmatch '%\)' })
  if ($code -ne 0) { throw "esptool failed (code $code)" }
  $script:last = $out -join "`n"
}
function Retry([string[]]$a, [int]$tries) {
  for ($n = 1; ; $n++) {
    try { Tool $a; return }
    catch {
      if ($n -ge $tries) { throw }
      Say "USB hiccup, trying again ($n of $($tries - 1))..." Yellow
      Start-Sleep -Seconds 2
    }
  }
}
try {
  Set-Content -Path $log -Value ("PatientCall installer 1.3.0  " + (Get-Date))
  Say ('PatientCall installer 1.3.0' + $(if ($Reset) { '  (with settings reset)' })) Cyan
  # Only the ESP32's own USB port (Espressif) or a CH340/CH343 bridge. Never touch other serial devices.
  $all = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match '\((COM\d+)\)' })
  $ports = @($all | Where-Object { $_.DeviceID -match 'VID_303A' })
  if ($ports.Count -eq 0) { $ports = @($all | Where-Object { $_.DeviceID -match 'VID_1A86' }) }
  if ($ports.Count -eq 0) {
    Say 'No unit found on USB.' Yellow
    Say 'Try another USB-C cable (some only charge) or another USB port, then run this again.' Yellow
    Say 'Serial devices Windows sees:'; $all | ForEach-Object { Say ("  " + $_.Name + "  " + $_.DeviceID) }
    exit 1
  }
  if ($ports.Count -gt 1) {
    Say 'More than one matching device. Leave only one unit connected and run this again.' Yellow
    $ports | ForEach-Object { Say ("  " + $_.Name) }; exit 1
  }
  $null = $ports[0].Name -match '\((COM\d+)\)'; $port = $Matches[1]
  Say ("Found: " + $ports[0].Name + "  " + $ports[0].DeviceID) Green

  # An updated unit already runs PatientCall: it says so over USB every 5 s. Then there is no factory software to save.
  Say 'Looking at what is on the unit now (up to 12 seconds)...'
  $ours = $false; $seen = ''; $s = $null
  try {
    $s = New-Object System.IO.Ports.SerialPort $port, 115200
    $s.DtrEnable = $true; $s.Open(); $t = (Get-Date).AddSeconds(12)
    while ((Get-Date) -lt $t) {
      $seen += $s.ReadExisting()
      if ($seen -match 'OK 1\.\d+\.\d+ role=|PatientCall 1\.|BOARD unknown') { $ours = $true; break }
      Start-Sleep -Milliseconds 200
    }
  } catch { } finally { if ($s) { $s.Dispose() } }
  if ($ours) { Say 'PatientCall is already on this unit: updating it.' Green }

  Retry @('--port', $port, '--after', 'no_reset', 'flash_id') 3
  if ($last -notmatch 'ESP32-S3') { throw 'This is not an ESP32-S3 board. Nothing was changed.' }
  if ($last -notmatch 'flash size: 16MB') { throw 'Flash is not 16MB. Nothing was changed.' }
  $null = $last -match 'MAC: ([0-9a-f:]+)'; $mac = $Matches[1] -replace ':', ''
  if (-not $mac) { throw 'Could not read the unit ID. Nothing was changed.' }

  $dir = Join-Path $root 'factory-backup'
  $bak = Join-Path $dir "factory-$mac.bin"
  $first = (-not $ours) -and (-not (Test-Path $bak))
  if ($first) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Say 'Step 1 of 2: saving the original factory software. This can take several minutes...' Cyan
    # 16 pieces of 1 MB: a USB error repeats one piece only, and finished pieces survive a re-run.
    $parts = @()
    for ($i = 0; $i -lt 16; $i++) {
      $part = Join-Path $dir ("factory-$mac.part{0:d2}" -f $i); $parts += $part
      if ((Test-Path $part) -and (Get-Item $part).Length -eq 1048576) { continue }
      Say ("Saving piece {0} of 16" -f ($i + 1))
      Retry @('--port', $port, '--baud', '921600', '--after', 'no_reset', 'read_flash', ('0x{0:x}' -f ($i * 1048576)), '0x100000', "$part.tmp") 6
      if ((Get-Item "$part.tmp").Length -ne 1048576) { throw 'Backup is incomplete. Nothing was changed.' }
      Move-Item -Force "$part.tmp" $part
    }
    $out = [System.IO.File]::Create("$bak.tmp")
    try { foreach ($x in $parts) { $b = [System.IO.File]::ReadAllBytes($x); $out.Write($b, 0, $b.Length) } } finally { $out.Dispose() }
    if ((Get-Item "$bak.tmp").Length -ne 16777216) { throw 'Backup is incomplete. Nothing was changed.' }
    Retry @('--port', $port, '--after', 'no_reset', 'erase_region', '0x9000', '0x5000') 4
    Move-Item -Force "$bak.tmp" $bak
    foreach ($x in $parts) { Remove-Item -LiteralPath $x }
  }
  if ($Reset) {
    Say 'Clearing the saved screen setting, role and language...' Cyan
    Retry @('--port', $port, '--after', 'no_reset', 'erase_region', '0x9000', '0x5000') 4
  }
  Say 'Step 2 of 2: installing PatientCall...' Cyan
  Retry @('--port', $port, '--baud', '921600', '--after', 'hard_reset', 'write_flash', '--flash_mode', 'keep', '--flash_freq', 'keep', '--flash_size', 'keep',
    '0x0', (Join-Path $here 'bootloader.bin'), '0x8000', (Join-Path $here 'partitions.bin'),
    '0xe000', (Join-Path $here 'boot_app0.bin'), '0x10000', (Join-Path $here 'app.bin')) 4

  Say 'Checking that the unit started...' Cyan
  $ok = $false; $text = ''
  $end = (Get-Date).AddSeconds(25)
  while (-not $ok -and (Get-Date) -lt $end) {
    Start-Sleep -Seconds 1
    try {
      $s = New-Object System.IO.Ports.SerialPort $port, 115200
      $s.ReadTimeout = 500; $s.DtrEnable = $true; $s.Open()
      $t = (Get-Date).AddSeconds(8)
      while ((Get-Date) -lt $t) {
        $text += $s.ReadExisting()
        if ($text -match 'OK 1\.|BOARD unknown') { $ok = $true; break }
        Start-Sleep -Milliseconds 200
      }
    } catch { } finally { if ($s) { $s.Dispose() } }
  }
  Add-Content -Path $log -Value $text
  if ($text -match 'BOARD unknown') {
    Say 'Installed, but this board uses different pins, so the screen was left off.' Yellow
    Say 'Send install-log.txt to Claude.' Yellow; exit 1
  } elseif ($text -match 'OK 1\.') { Say 'DONE. The unit is running. Follow the screen.' Green
    if ($text -match 'OK 1\.[^\r\n]*') { Say ("Unit $mac says: " + $Matches[0]) } }
  else { Say 'Installed, but no reply over USB. Unplug the unit and plug it back in; the role screen should appear.' Yellow }
} catch {
  Say ("ERROR: " + $_.Exception.Message) Red
  Say 'If it could not connect: hold BOOT while plugging the unit in, then run this again.' Yellow
  exit 1
}
