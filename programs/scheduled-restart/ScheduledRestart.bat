@echo off
rem ===========================================================================
rem  ScheduledRestart.bat  -  Scheduled automatic restart or shutdown, Windows 10/11
rem ---------------------------------------------------------------------------
rem  Double-click it: a window opens where you choose Restart or Shut down, the
rem  time and days, and save, test, cancel or remove the schedule.
rem  (It asks for administrator rights itself.)
rem
rem  Command line, for setting up many PCs without the window:
rem     ScheduledRestart.bat install                    uses the defaults below
rem     ScheduledRestart.bat install 04:30 SUN-THU      time and days override
rem     ScheduledRestart.bat install 22:00 SUN-THU SHUTDOWN   shut down instead
rem     ScheduledRestart.bat install 22:00 2026-12-31 SHUTDOWN   one time only
rem     ScheduledRestart.bat status
rem     ScheduledRestart.bat selftest                   checks it all, does nothing
rem     ScheduledRestart.bat abort                      cancels a pending restart/shutdown
rem     ScheduledRestart.bat remove
rem  Exit code: 0 = success, 1 = something failed (details are printed).
rem ===========================================================================
setlocal EnableExtensions DisableDelayedExpansion
title Scheduled Restart / Shutdown

rem ======================= DEFAULT SETTINGS ==================================
rem  Used by the command line, and as the starting values in the window
rem  the first time. After that the window remembers what you saved.
rem  RESTART or SHUTDOWN
set "SR_ACTION=RESTART"
set "SR_TIME=04:00"
rem  DAILY  or e.g.  SUN-THU   MON,WED,FRI   SAT   or a date (YYYY-MM-DD) = once
set "SR_DAYS=DAILY"
set "SR_WARNING_SECONDS=120"
set "SR_MESSAGE=This computer will restart in 2 minutes for scheduled maintenance. Please save your work now."
set "SR_SHUTDOWN_MESSAGE=This computer will shut down in 2 minutes. Please save your work now."
set "SR_MIN_UPTIME_MINUTES=30"
set "SR_WAKE_TO_RUN=YES"
rem ===========================================================================

set "SR_SELF=%~f0"
set "SR_ARGS=%*"
set "SR_PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"

if not exist "%SR_PS%" (
    echo ERROR: Windows PowerShell was not found at "%SR_PS%".
    pause
    exit /b 1
)

rem --- Administrator check (fltmc only works with admin rights) -------------
fltmc >nul 2>&1
if not errorlevel 1 goto :run

echo Requesting administrator rights...
"%SR_PS%" -NoProfile -ExecutionPolicy Bypass -Command "$a = @('elevated') + @($env:SR_ARGS -split '\s+' | Where-Object { $_ }); try { Start-Process -FilePath $env:SR_SELF -ArgumentList $a -Verb RunAs -ErrorAction Stop; exit 0 } catch { Write-Host 'Administrator rights were not granted. Nothing was changed.' -ForegroundColor Red; exit 1 }"
if errorlevel 1 (
    pause
    exit /b 1
)
exit /b 0

:run
rem The window mode hides this black console; command-line mode keeps it.
set "SR_HIDE="
if "%~1"=="" set "SR_HIDE=-WindowStyle Hidden"
if /i "%~1"=="elevated" if "%~2"=="" set "SR_HIDE=-WindowStyle Hidden"
"%SR_PS%" -NoProfile -STA -ExecutionPolicy Bypass %SR_HIDE% -Command "$s = [IO.File]::ReadAllText($env:SR_SELF); $i = $s.IndexOf('#' + '#PS-BEGIN##'); if ($i -lt 0) { Write-Host 'Embedded script not found.'; exit 99 }; Invoke-Expression $s.Substring($i)"
set "SR_RC=%errorlevel%"
endlocal & exit /b %SR_RC%

rem ===== Everything below is PowerShell, run by the line above. ==============

##PS-BEGIN##
$ErrorActionPreference = 'Stop'

$TaskPath     = '\ScheduledRestart\'
$TaskName     = 'Scheduled Restart'
$SelfTestName = 'Scheduled Restart - self test'
$InstallDir   = Join-Path $env:ProgramData 'ScheduledRestart'
$HelperPath   = Join-Path $InstallDir 'DoRestart.ps1'
$LogPath      = Join-Path $InstallDir 'restart-log.txt'
$ConfigPath   = Join-Path $InstallDir 'config.json'
$AppCopyPath  = Join-Path $InstallDir 'ScheduledRestart.bat'
$ShortcutPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Scheduled Restart.lnk'
$PsExe        = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$ShutdownExe  = Join-Path $env:SystemRoot 'System32\shutdown.exe'
$Inv          = [Globalization.CultureInfo]::InvariantCulture
$DayAbbr      = @('SUN','MON','TUE','WED','THU','FRI','SAT')
$DayFull      = @('Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday')
$UI           = @{ Box = $null; Busy = $false; Sync = $false; Buttons = @(); Scale = 1.0 }

# ---------------------------------------------------------------- output ---
# Writes to the window when it is open, otherwise to the console.
function Out-Line([string]$Text, [string]$Color = 'Black') {
    if ($UI.Box) {
        $b = $UI.Box
        $b.SelectionStart = $b.TextLength
        $b.SelectionLength = 0
        $b.SelectionColor = [System.Drawing.Color]::FromName($Color)
        $b.AppendText($Text + "`r`n")
        $b.ScrollToCaret()
        [System.Windows.Forms.Application]::DoEvents()
    } else {
        $map = @{ ForestGreen = 'Green'; Firebrick = 'Red'; DarkOrange = 'Yellow'; Navy = 'Cyan' }
        $fc = if ($map.ContainsKey($Color)) { $map[$Color] } else { 'Gray' }
        Write-Host $Text -ForegroundColor $fc
    }
}
function Write-Ok($m)    { Out-Line "  [ OK ]  $m" 'ForestGreen' }
function Write-Bad($m)   { Out-Line "  [FAIL]  $m" 'Firebrick' }
function Write-Warn($m)  { Out-Line "  [WARN]  $m" 'DarkOrange' }
function Write-Info($m)  { Out-Line "          $m" 'Black' }
function Write-Title($m) { Out-Line $m 'Navy' }

function Wait-Short([int]$Ms) {
    if ($UI.Box) {
        $end = (Get-Date).AddMilliseconds($Ms)
        while ((Get-Date) -lt $end) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 50 }
    } else { Start-Sleep -Milliseconds $Ms }
}

# ---------------------------------------------------------------- parsing ---
function Resolve-Action([string]$Text) {
    $a = "$Text".Trim().ToUpperInvariant() -replace '[\s_-]', ''
    if ($a -in @('', 'RESTART', 'REBOOT')) { return 'RESTART' }
    if ($a -in @('SHUTDOWN', 'POWEROFF', 'OFF')) { return 'SHUTDOWN' }
    throw "Action must be RESTART or SHUTDOWN (got '$Text')."
}

function Get-ActionWord([string]$Action) {
    if ($Action -eq 'SHUTDOWN') { return @{ Verb = 'shut down'; Title = 'Shut down'; Noun = 'shutdown' } }
    return @{ Verb = 'restart'; Title = 'Restart'; Noun = 'restart' }
}

function Get-ConfigAction($Cfg) {
    if ($Cfg -and $Cfg.PSObject.Properties['Action']) { try { return Resolve-Action $Cfg.Action } catch { } }
    return 'RESTART'
}

function Resolve-Time([string]$Text) {
    $t = "$Text".Trim()
    if ($t -notmatch '^([01]?\d|2[0-3]):([0-5]\d)$') {
        throw "Invalid time '$Text'. Use 24-hour HH:MM, for example 04:00 or 23:30."
    }
    return @{ Hour = [int]$Matches[1]; Minute = [int]$Matches[2]; Text = ('{0:00}:{1:00}' -f [int]$Matches[1], [int]$Matches[2]) }
}

function Get-DayIndex([string]$Token) {
    for ($i = 0; $i -lt 7; $i++) {
        if ($Token -eq $DayAbbr[$i] -or $Token -eq $DayFull[$i].ToUpperInvariant()) { return $i }
    }
    throw "Unknown day '$Token'. Use SUN MON TUE WED THU FRI SAT (or full names)."
}

function Resolve-Days([string]$Text) {
    $t = ("$Text" -replace '\s', '').ToUpperInvariant()
    if ($t -match '^\d{4}-\d{1,2}-\d{1,2}$') {
        $dt = [datetime]::MinValue
        if (-not [datetime]::TryParseExact($t, [string[]]@('yyyy-MM-dd', 'yyyy-M-d'), $Inv, [Globalization.DateTimeStyles]::None, [ref]$dt)) {
            throw "Invalid date '$Text'. Use YYYY-MM-DD, for example 2026-12-31."
        }
        return @{ Daily = $false; Once = $true; Date = $dt.Date; Days = @(); Text = $dt.ToString('yyyy-MM-dd', $Inv); Label = ('Once on ' + $dt.ToString('ddd dd/MM/yyyy', $Inv)) }
    }
    if ($t -in @('', 'DAILY', 'EVERYDAY', 'ALL')) { return @{ Daily = $true; Once = $false; Days = @(); Text = 'DAILY'; Label = 'Every day' } }
    $picked = New-Object System.Collections.Generic.List[int]
    foreach ($tok in $t.Split(',')) {
        if ($tok -eq '') { continue }
        $parts = $tok.Split('-')
        if ($parts.Count -gt 2) { throw "Invalid day range '$tok'." }
        $a = Get-DayIndex $parts[0]
        $b = if ($parts.Count -eq 2) { Get-DayIndex $parts[1] } else { $a }
        $k = $a
        while ($true) {
            if (-not $picked.Contains($k)) { $picked.Add($k) }
            if ($k -eq $b) { break }
            $k = ($k + 1) % 7
        }
    }
    if ($picked.Count -eq 0 -or $picked.Count -eq 7) { return @{ Daily = $true; Once = $false; Days = @(); Text = 'DAILY'; Label = 'Every day' } }
    $sorted = @($picked | Sort-Object)
    return @{
        Daily = $false
        Once  = $false
        Days  = [string[]]@($sorted | ForEach-Object { $DayFull[$_] })
        Text  = (@($sorted | ForEach-Object { $DayAbbr[$_] }) -join ',')
        Label = (@($sorted | ForEach-Object { $DayFull[$_].Substring(0, 3) }) -join ', ')
    }
}

function Resolve-Int([string]$Text, [int]$Min, [int]$Max, [string]$Name) {
    $n = 0
    if (-not [int]::TryParse("$Text".Trim(), [ref]$n) -or $n -lt $Min -or $n -gt $Max) {
        throw "$Name must be a whole number from $Min to $Max (got '$Text')."
    }
    return $n
}

function Get-ExpectedNextRun($TimeInfo, $DayInfo) {
    $now = Get-Date
    if ($DayInfo.Once) {
        $c = $DayInfo.Date.AddHours($TimeInfo.Hour).AddMinutes($TimeInfo.Minute)
        if ($c -gt $now) { return $c } else { return $null }
    }
    for ($i = 0; $i -le 8; $i++) {
        $c = $now.Date.AddDays($i).AddHours($TimeInfo.Hour).AddMinutes($TimeInfo.Minute)
        if ($c -gt $now -and ($DayInfo.Daily -or $DayInfo.Days -contains $c.DayOfWeek.ToString())) { return $c }
    }
    return $null
}

# ------------------------------------------------------- helper (the job) ---
function Get-HelperScript([string]$Action, [int]$WarningSeconds, [int]$MinUptime, [string]$Message) {
    $q = { param($s) "'" + ($s -replace "'", "''") + "'" }
    $body = @'
# Generated by ScheduledRestart.bat - runs as SYSTEM from Task Scheduler.
param([switch]$DryRun, [string]$Token = '')
$ErrorActionPreference = 'Continue'
$LogPath          = __LOG__
$ShutdownExe      = __SHUTDOWN__
$WarningSeconds   = __WARN__
$MinUptimeMinutes = __MINUP__
$Message          = __MSG__
$Action           = __ACTION__
$Switch           = if ($Action -eq 'SHUTDOWN') { '/s' } else { '/r' }

function Write-Log([string]$Text) {
    try {
        if ((Test-Path -LiteralPath $LogPath) -and ((Get-Item -LiteralPath $LogPath).Length -gt 512KB)) {
            Move-Item -LiteralPath $LogPath -Destination ($LogPath + '.old') -Force
        }
        $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $Text
        Add-Content -LiteralPath $LogPath -Value $line -Encoding UTF8
    } catch { }
}

$id       = [Security.Principal.WindowsIdentity]::GetCurrent()
$isSystem = ($id.User.Value -eq 'S-1-5-18')
$uptime   = $null
try { $uptime = (Get-Date) - (Get-CimInstance -ClassName Win32_OperatingSystem).LastBootUpTime } catch { }
$upText   = if ($uptime) { '{0:N0} min' -f $uptime.TotalMinutes } else { 'unknown' }
$guardHit = ($uptime -and $MinUptimeMinutes -gt 0 -and $uptime.TotalMinutes -lt $MinUptimeMinutes)

if ($DryRun) {
    $guardText = if ($guardHit) { 'WOULD SKIP (uptime below guard)' } else { "would run $Action" }
    Write-Log ("SELFTEST token=$Token action=$Action account=" + $id.Name + " isSystem=$isSystem shutdownExe=" + (Test-Path -LiteralPath $ShutdownExe) + " uptime=$upText result=$guardText")
    exit 0
}

if ($guardHit) {
    Write-Log "SKIPPED: Windows has only been up $upText (guard is $MinUptimeMinutes min). This prevents restart loops."
    exit 0
}

Write-Log ("${Action}: starting, warning $WarningSeconds s, uptime $upText, account " + $id.Name)
& $ShutdownExe $Switch /f /t $WarningSeconds /d p:4:1 /c $Message
$rc = $LASTEXITCODE
if ($rc -eq 0)    { Write-Log "${Action}: accepted by Windows."; exit 0 }
if ($rc -eq 1190) { Write-Log "${Action}: a shutdown/restart was already scheduled - left as is."; exit 0 }

Write-Log "${Action}: shutdown.exe failed with code $rc - retrying in 20 s."
Start-Sleep -Seconds 20
& $ShutdownExe $Switch /f /t 0 /d p:4:1
$rc = $LASTEXITCODE
if ($rc -eq 0 -or $rc -eq 1190) { Write-Log "${Action}: retry accepted (code $rc)."; exit 0 }

Write-Log "${Action}: retry failed with code $rc - forcing it with PowerShell."
try {
    if ($Action -eq 'SHUTDOWN') { Stop-Computer -Force -ErrorAction Stop } else { Restart-Computer -Force -ErrorAction Stop }
    Write-Log "${Action}: PowerShell fallback accepted."; exit 0
} catch { Write-Log ("ERROR: all $Action methods failed: " + $_.Exception.Message); exit 1 }
'@
    $body = $body.Replace('__LOG__', (& $q $LogPath)).Replace('__SHUTDOWN__', (& $q $ShutdownExe))
    $body = $body.Replace('__WARN__', "$WarningSeconds").Replace('__MINUP__', "$MinUptime").Replace('__MSG__', (& $q $Message)).Replace('__ACTION__', (& $q $Action))
    return $body
}

function New-SystemPrincipal {
    New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
}

function Get-InstalledConfig {
    if (Test-Path -LiteralPath $ConfigPath) {
        try { return Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch { }
    }
    return $null
}

function Test-SchedulerService {
    $svc = Get-Service -Name Schedule -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -eq 'Running') { Write-Ok 'Task Scheduler service is running.'; return $true }
    Write-Bad 'Task Scheduler service (Schedule) is not running - scheduled tasks cannot work.'
    return $false
}

# Program folder. Files are written first with normal permissions, then the
# folder is locked so only SYSTEM / Administrators can change it (the task runs
# as SYSTEM, so ordinary users must not be able to edit what it runs).
function Invoke-Native([string]$Exe, [string[]]$Arguments) {
    $ErrorActionPreference = 'Continue'
    $out = & $Exe @Arguments 2>&1 | Out-String
    return @{ Code = $LASTEXITCODE; Text = $out.Trim() }
}

function Open-InstallDir {
    if (-not (Test-Path -LiteralPath $InstallDir)) {
        New-Item -ItemType Directory -Path $InstallDir | Out-Null
        return
    }
    # Folder already exists (maybe from an earlier attempt): make Administrators the
    # owner and return it to normal inherited permissions so it can be written again.
    $r = Invoke-Native 'icacls.exe' @($InstallDir, '/setowner', '*S-1-5-32-544', '/T', '/C', '/Q')
    if ($r.Code -ne 0) { Write-Warn "Could not reset the folder owner (icacls code $($r.Code)): $($r.Text)" }
    $r = Invoke-Native 'icacls.exe' @($InstallDir, '/reset', '/T', '/C', '/Q')
    if ($r.Code -ne 0) { Write-Warn "Could not reset folder permissions (icacls code $($r.Code)): $($r.Text)" }
    Get-ChildItem -LiteralPath $InstallDir -Force -Recurse -File | ForEach-Object {
        $f = $_
        if ($f.Attributes -band [IO.FileAttributes]::ReadOnly) { $f.Attributes = $f.Attributes -bxor [IO.FileAttributes]::ReadOnly }
        # Leftovers from an earlier attempt that cannot be read are deleted and
        # recreated (they are only this program's own files: helper, config, log).
        try { [void][IO.File]::ReadAllBytes($f.FullName) }
        catch {
            try { Remove-Item -LiteralPath $f.FullName -Force; Write-Info "Removed unreadable leftover file: $($f.Name)" }
            catch { Write-Warn "Cannot read or remove $($f.FullName): $($_.Exception.Message)" }
        }
    }
}

function New-AccessRule([string]$Sid, [string]$Rights) {
    $id = New-Object System.Security.Principal.SecurityIdentifier -ArgumentList $Sid
    New-Object System.Security.AccessControl.FileSystemAccessRule -ArgumentList $id, $Rights, 'ContainerInherit, ObjectInherit', 'None', 'Allow'
}

# Lock: the folder gets its own permissions (SYSTEM, Administrators and the account
# running this program: full control; Users: read only), and every file inside is
# set to take its permissions from the folder. Then it proves it can still read and
# write; if not, it unlocks again and keeps the standard ProgramData permissions.
function Lock-InstallDir {
    $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $acl = New-Object System.Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($r in @((New-AccessRule 'S-1-5-18' 'FullControl'), (New-AccessRule 'S-1-5-32-544' 'FullControl'),
                     (New-AccessRule $me 'FullControl'), (New-AccessRule 'S-1-5-32-545' 'ReadAndExecute'))) {
        $acl.AddAccessRule($r)
    }
    try {
        (Get-Item -LiteralPath $InstallDir -Force).SetAccessControl($acl)
        Get-ChildItem -LiteralPath $InstallDir -Force -Recurse | ForEach-Object {
            $child = if ($_.PSIsContainer) { New-Object System.Security.AccessControl.DirectorySecurity } else { New-Object System.Security.AccessControl.FileSecurity }
            $child.SetAccessRuleProtection($false, $false)
            $_.SetAccessControl($child)
        }
        $probe = Join-Path $InstallDir 'access-check.tmp'
        [IO.File]::WriteAllText($probe, 'ok')
        [void][IO.File]::ReadAllText($probe)
        Remove-Item -LiteralPath $probe -Force
        Get-ChildItem -LiteralPath $InstallDir -Force -File | ForEach-Object { [void][IO.File]::ReadAllBytes($_.FullName) }
    } catch {
        $m = $_.Exception.Message
        [void](Invoke-Native 'icacls.exe' @($InstallDir, '/reset', '/T', '/C', '/Q'))
        Write-Warn "Windows did not allow the extra folder lock ($m)."
        Write-Info 'Kept the standard ProgramData permissions instead: ordinary users can read these files but cannot change them.'
        return $false
    }
    return $true
}

function Write-TextFile([string]$Path, [string]$Content) {
    try {
        if (Test-Path -LiteralPath $Path) { Remove-Item -LiteralPath $Path -Force }
        [IO.File]::WriteAllText($Path, $Content, (New-Object System.Text.UTF8Encoding -ArgumentList $true))
    } catch {
        $m = $_.Exception.Message
        throw ("Cannot write $Path : $m  -  If this repeats, an antivirus program is probably blocking it: allow this program or add C:\ProgramData\ScheduledRestart as an exclusion.")
    }
}

# --------------------------------------------------------------- install ---
function Install-Schedule([string]$ActionText, [string]$TimeText, [string]$DaysText, [string]$WarnText, [string]$MinUpText, [string]$WakeText, [string]$MsgText) {
    $act   = Resolve-Action $ActionText
    $word  = Get-ActionWord $act
    $time  = Resolve-Time $TimeText
    $days  = Resolve-Days $DaysText
    if ($days.Once -and -not (Get-ExpectedNextRun $time $days)) {
        throw ("The one-time date and time (" + $days.Date.ToString('dd/MM/yyyy', $Inv) + " $($time.Text)) has already passed. Choose a later date or time.")
    }
    $warn  = Resolve-Int $WarnText 0 600 'Warning seconds'
    $minUp = Resolve-Int $MinUpText 0 1440 'Uptime guard minutes'
    $w = "$WakeText".Trim().ToUpperInvariant()
    if ($w -notin @('YES', 'NO')) { throw "Wake-to-run must be YES or NO (got '$WakeText')." }
    $wake = ($w -eq 'YES')
    $msg = ("$MsgText" -replace '["\r\n]', ' ').Trim()
    if ($msg -eq '') { $msg = "This computer will $($word.Verb) shortly. Please save your work." }
    if ($msg.Length -gt 500) { $msg = $msg.Substring(0, 500) }

    Write-Title "Installing: $($word.Verb) at $($time.Text), $($days.Label)"
    $who = [Security.Principal.WindowsIdentity]::GetCurrent()
    $isAdmin = (New-Object Security.Principal.WindowsPrincipal -ArgumentList $who).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($isAdmin) { Write-Ok "Running as administrator ($($who.Name))." }
    else { Write-Bad "Not running as administrator ($($who.Name)). Close this window and open the program again, approving the Windows prompt."; return $false }
    if (-not (Test-SchedulerService)) { return $false }

    Open-InstallDir
    Write-Ok "Program folder ready: $InstallDir"

    Write-TextFile $HelperPath (Get-HelperScript $act $warn $minUp $msg)
    $tokens = $null; $errs = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($HelperPath, [ref]$tokens, [ref]$errs)
    if ($errs -and $errs.Count -gt 0) { Write-Bad ('Helper script has a syntax error: ' + $errs[0].Message); return $false }
    Write-Ok "$($word.Title) helper written and syntax-checked."

    $cfgJson = [ordered]@{
        Action = $act; Time = $time.Text; Days = $days.Text; WarningSeconds = $warn; MinUptimeMinutes = $minUp
        WakeToRun = $wake; Message = $msg; Installed = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss', $Inv)
    } | ConvertTo-Json
    Write-TextFile $ConfigPath $cfgJson
    if ($env:SR_SELF -ne $AppCopyPath -and (Test-Path -LiteralPath $AppCopyPath)) { Copy-Item -LiteralPath $env:SR_SELF -Destination $AppCopyPath -Force }

    if (Lock-InstallDir) { Write-Ok 'Program folder locked (only SYSTEM and administrators can change it) and access re-checked.' }

    $at = (Get-Date).Date.AddHours($time.Hour).AddMinutes($time.Minute)
    if ($days.Once) {
        $at = $days.Date.AddHours($time.Hour).AddMinutes($time.Minute)
        $trigger = New-ScheduledTaskTrigger -Once -At $at
    }
    elseif ($days.Daily) { $trigger = New-ScheduledTaskTrigger -Daily -At $at }
    else { $trigger = New-ScheduledTaskTrigger -Weekly -WeeksInterval 1 -DaysOfWeek $days.Days -At $at }
    # Local wall-clock time with no UTC offset, so the task follows daylight-saving
    # changes (PowerShell adds an offset by default, which shifts the time by an hour).
    $trigger.StartBoundary = $at.ToString("yyyy-MM-dd'T'HH:mm:ss", $Inv)

    $action = New-ScheduledTaskAction -Execute $PsExe -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $HelperPath + '"')
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew -Compatibility Win8 -WakeToRun:$wake
    # Never run a "missed" restart/shutdown later (e.g. right after the PC is turned on).
    $settings.StartWhenAvailable = $false
    $settings.RunOnlyIfIdle = $false
    $settings.RunOnlyIfNetworkAvailable = $false

    $desc = "$($word.Title) Windows at $($time.Text) ($($days.Label)). Created by ScheduledRestart.bat. Log: $LogPath"
    Register-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -Action $action -Trigger $trigger `
        -Settings $settings -Principal (New-SystemPrincipal) -Description $desc -Force | Out-Null
    Write-Ok "Scheduled task saved: Task Scheduler Library > ScheduledRestart > $TaskName"

    Write-Title 'Verifying...'
    $ok = Test-Installation $time $days $wake
    $ok = (Invoke-SelfTest) -and $ok
    if ($ok) {
        Out-Line "ALL CHECKS PASSED. Windows will $($word.Verb) at $($time.Text), $($days.Label)." 'ForestGreen'
        if ($warn -gt 0) { Write-Info "Users get a $warn-second warning; it can be stopped with 'Cancel pending restart/shutdown'." }
    } else {
        Out-Line 'SOME CHECKS FAILED - see the lines marked [FAIL] above.' 'Firebrick'
    }
    return $ok
}

# ---------------------------------------------------------------- checks ---
function Test-Installation($TimeInfo, $DayInfo, $Wake) {
    $ok = $true
    $task = Get-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -ErrorAction SilentlyContinue
    if (-not $task) { Write-Bad 'Scheduled task not found.'; return $false }

    $disabled = ("$($task.State)" -eq 'Disabled')
    if ($disabled) { Write-Warn 'Task is DISABLED - nothing will happen until you enable it.' }
    else { Write-Ok "Task is enabled (state: $($task.State))." }

    $p = $task.Principal
    if ($p.UserId -match 'SYSTEM$|S-1-5-18' -and "$($p.RunLevel)" -eq 'Highest') { Write-Ok 'Runs as SYSTEM with highest privileges (works with nobody logged in).' }
    else { Write-Bad "Unexpected account: $($p.UserId) / $($p.RunLevel)."; $ok = $false }

    $s = $task.Settings
    if (-not $s.DisallowStartIfOnBatteries -and -not $s.StopIfGoingOnBatteries) { Write-Ok 'Runs on battery power too.' }
    else { Write-Bad 'Battery restrictions are still on.'; $ok = $false }
    if (-not $s.StartWhenAvailable) { Write-Ok 'Missed runs are not done late (nothing happens right after power-on).' }
    else { Write-Bad 'StartWhenAvailable is on.'; $ok = $false }
    if ($s.RunOnlyIfIdle) { Write-Bad 'Task only runs when idle.'; $ok = $false }
    if ($null -ne $Wake) {
        if ([bool]$s.WakeToRun -eq [bool]$Wake) { Write-Ok ('Wake from sleep: ' + $(if ($Wake) { 'on' } else { 'off' }) + '.') }
        else { Write-Bad 'Wake-to-run setting does not match.'; $ok = $false }
    }

    $trig = @($task.Triggers)
    if ($trig.Count -eq 1 -and $trig[0].Enabled -and $trig[0].StartBoundary -notmatch '(Z|[+-]\d\d:\d\d)$') {
        Write-Ok 'Trigger uses local time (follows daylight-saving changes).'
    } else { Write-Bad 'Trigger problem (missing, disabled or fixed to a time zone).'; $ok = $false }

    $a = @($task.Actions)[0]
    if ($a.Execute -eq $PsExe -and (Test-Path -LiteralPath $PsExe) -and (Test-Path -LiteralPath $HelperPath) -and $a.Arguments -like "*$HelperPath*") {
        Write-Ok 'Task action points to the helper, and both files exist.'
    } else { Write-Bad 'Task action or helper file is missing.'; $ok = $false }

    if (Test-Path -LiteralPath $HelperPath) {
        $tok = $null; $errs = $null
        [void][System.Management.Automation.Language.Parser]::ParseFile($HelperPath, [ref]$tok, [ref]$errs)
        if ($errs -and $errs.Count -gt 0) { Write-Bad 'Helper script has a syntax error.'; $ok = $false }
    }

    if (-not $disabled) {
        $next = (Get-ScheduledTaskInfo -TaskName $TaskName -TaskPath $TaskPath).NextRunTime
        if ($TimeInfo -and $DayInfo) {
            $exp = Get-ExpectedNextRun $TimeInfo $DayInfo
            if ($DayInfo.Once -and -not $exp) {
                Write-Info 'This was a one-time schedule and its time has passed; nothing more is scheduled.'
            } elseif ($next -and $exp -and [math]::Abs(($next - $exp).TotalMinutes) -lt 1) {
                Write-Ok ('Next run: ' + $next.ToString('dddd dd/MM/yyyy HH:mm', $Inv) + ' (matches the schedule).')
            } else { Write-Bad "Next run is '$next' but expected '$exp'."; $ok = $false }
        } elseif ($next) { Write-Ok ('Next run: ' + $next.ToString('dddd dd/MM/yyyy HH:mm', $Inv)) }
        else { Write-Bad 'Task has no next run time.'; $ok = $false }
    }
    return $ok
}

# Runs the helper through Task Scheduler as SYSTEM in DRY-RUN mode: same account,
# same program, same path as the real job, but it only writes to the log.
function Invoke-SelfTest {
    if (-not (Test-Path -LiteralPath $HelperPath)) { Write-Bad 'Not installed - nothing to test.'; return $false }
    $token = [guid]::NewGuid().ToString('N')
    $action = New-ScheduledTaskAction -Execute $PsExe -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $HelperPath + '" -DryRun -Token ' + $token)
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
    Register-ScheduledTask -TaskName $SelfTestName -TaskPath $TaskPath -Action $action -Settings $settings -Principal (New-SystemPrincipal) -Force | Out-Null
    $line = $null; $readErr = $null
    try {
        Start-ScheduledTask -TaskName $SelfTestName -TaskPath $TaskPath
        $deadline = (Get-Date).AddSeconds(60)
        while ((Get-Date) -lt $deadline -and -not $line) {
            Wait-Short 1000
            if (Test-Path -LiteralPath $LogPath) {
                try { $line = Select-String -LiteralPath $LogPath -SimpleMatch $token -ErrorAction Stop | Select-Object -Last 1 }
                catch { $readErr = $_.Exception.Message }
            }
        }
    } finally {
        Unregister-ScheduledTask -TaskName $SelfTestName -TaskPath $TaskPath -Confirm:$false -ErrorAction SilentlyContinue
    }
    if (-not $line) {
        if ($readErr) { Write-Bad "Self-test: the log file could not be read: $readErr  (click Save and activate again to repair it)." }
        else { Write-Bad 'Self-test: the task did not run the helper within 60 seconds.' }
        return $false
    }
    $t = $line.Line
    $ok = $true
    if ($t -match 'isSystem=True') { Write-Ok 'Self-test: Task Scheduler ran the helper as SYSTEM (nothing was restarted or shut down).' }
    else { Write-Bad "Self-test: helper did not run as SYSTEM: $t"; $ok = $false }
    if ($t -match 'action=(\w+)') { Write-Ok ("Self-test: helper is set to " + (Get-ActionWord $Matches[1]).Verb + '.') }
    if ($t -match 'shutdownExe=True') { Write-Ok 'Self-test: shutdown.exe is available to the task.' }
    else { Write-Bad 'Self-test: shutdown.exe not found.'; $ok = $false }
    if ($t -match 'WOULD SKIP') { Write-Warn 'Self-test: right now the uptime guard would skip the run (PC started recently). That is expected.' }
    return $ok
}

function Show-Status {
    Write-Title 'Status'
    $cfg = Get-InstalledConfig
    $task = Get-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -ErrorAction SilentlyContinue
    if (-not $task) { Write-Warn 'Not installed.'; return $false }
    if ($cfg) {
        $d = Resolve-Days $cfg.Days
        Write-Info "Schedule: $((Get-ActionWord (Get-ConfigAction $cfg)).Title) at $($cfg.Time), $($d.Label)   Warning: $($cfg.WarningSeconds) s   Guard: $($cfg.MinUptimeMinutes) min   Wake: $($cfg.WakeToRun)"
        $ok = Test-Installation (Resolve-Time $cfg.Time) $d $cfg.WakeToRun
    } else { $ok = Test-Installation $null $null $null }
    $info = Get-ScheduledTaskInfo -TaskName $TaskName -TaskPath $TaskPath
    Write-Info ('Last run: ' + (Format-LastRun $info))
    try { Write-Info ('Windows started: ' + (Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToString('dd/MM/yyyy HH:mm', $Inv)) } catch { }
    if (Test-Path -LiteralPath $LogPath) {
        Write-Title "Last log lines ($LogPath):"
        try { Get-Content -LiteralPath $LogPath -Tail 10 -Encoding UTF8 -ErrorAction Stop | ForEach-Object { Write-Info $_ } }
        catch { Write-Warn "The log cannot be read ($($_.Exception.Message)). Click Save and activate to repair it." }
    }
    return $ok
}

function Format-LastRun($Info) {
    if ($Info.LastTaskResult -eq 267011 -or -not $Info.LastRunTime -or $Info.LastRunTime.Year -lt 2000) { return 'never ran yet' }
    $res = if ($Info.LastTaskResult -eq 0) { 'success' } else { 'code 0x{0:X}' -f $Info.LastTaskResult }
    return $Info.LastRunTime.ToString('ddd dd/MM/yyyy HH:mm', $Inv) + " ($res)"
}

function Remove-Schedule {
    foreach ($n in @($TaskName, $SelfTestName)) {
        if (Get-ScheduledTask -TaskName $n -TaskPath $TaskPath -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskName $n -TaskPath $TaskPath -Confirm:$false
            Write-Ok "Removed task: $n"
        }
    }
    try { $svc = New-Object -ComObject 'Schedule.Service'; $svc.Connect(); $svc.GetFolder('\').DeleteFolder('ScheduledRestart', 0) } catch { }
    if (Test-Path -LiteralPath $ShortcutPath) { Remove-Item -LiteralPath $ShortcutPath -Force; Write-Ok 'Removed desktop shortcut.' }
    $running = ($env:SR_SELF -eq $AppCopyPath)
    if (Test-Path -LiteralPath $InstallDir) {
        Open-InstallDir
        Get-ChildItem -LiteralPath $InstallDir -Force | Where-Object { -not ($running -and $_.FullName -eq $AppCopyPath) } | Remove-Item -Recurse -Force
        if (-not $running) { Remove-Item -LiteralPath $InstallDir -Recurse -Force }
        Write-Ok "Removed files in $InstallDir"
        if ($running) { Write-Info 'This program file itself is still there because it is running; delete the folder later if you wish.' }
    }
    if (Get-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -ErrorAction SilentlyContinue) { Write-Bad 'Task still exists.'; return $false }
    Write-Ok 'Schedule fully removed.'
    return $true
}

function Invoke-Abort {
    & $ShutdownExe /a | Out-Null
    $rc = $LASTEXITCODE
    if ($rc -eq 0) { Write-Ok 'Pending restart/shutdown cancelled.'; return $true }
    if ($rc -eq 1116) { Write-Info 'There was no pending restart or shutdown to cancel.'; return $true }
    Write-Bad "shutdown /a returned code $rc."; return $false
}

function New-DesktopShortcut {
    Open-InstallDir
    try {
        if ($env:SR_SELF -ne $AppCopyPath) { Copy-Item -LiteralPath $env:SR_SELF -Destination $AppCopyPath -Force }
    } finally { [void](Lock-InstallDir) }
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut($ShortcutPath)
    $sc.TargetPath = $AppCopyPath
    $sc.WorkingDirectory = $InstallDir
    $sc.IconLocation = "$ShutdownExe,0"
    $sc.WindowStyle = 7
    $sc.Description = 'Set up the scheduled Windows restart or shutdown'
    $sc.Save()
    Write-Ok "Desktop shortcut created: $ShortcutPath"
    Write-Info "It opens a protected copy of this program in $InstallDir, so you can move or delete the original file."
}

# ================================================================== GUI ===
function S([double]$n) { [int][math]::Round($n * $UI.Scale) }

function New-Ctl([string]$Type, $X, $Y, $W, $H, $Text) {
    $c = New-Object "System.Windows.Forms.$Type"
    $c.Location = New-Object System.Drawing.Point -ArgumentList (S $X), (S $Y)
    $c.Size = New-Object System.Drawing.Size -ArgumentList (S $W), (S $H)
    if ($null -ne $Text) { $c.Text = $Text }
    return $c
}

function Set-DayBoxes([int[]]$Indexes) {
    $prev = $UI.Sync
    $UI.Sync = $true
    for ($i = 0; $i -lt 7; $i++) { $UI.Days[$i].Checked = ($Indexes -contains $i) }
    $UI.All.Checked = ($Indexes.Count -eq 7)
    $UI.Sync = $prev
}

# "Once" uses the date box; "On chosen days" uses the day boxes.
function Update-UiWhen {
    $once = $UI.RbOnce.Checked
    $UI.Date.Enabled = $once
    foreach ($c in @($UI.All) + $UI.Days + $UI.DayButtons) { $c.Enabled = -not $once }
}

function Get-UiScheduleText {
    if ($UI.RbOnce.Checked) { return $UI.Date.Value.ToString('yyyy-MM-dd', $Inv) }
    return (Get-UiDaysText)
}

function Get-UiDaysText {
    $sel = @(0..6 | Where-Object { $UI.Days[$_].Checked })
    if ($sel.Count -eq 0) { throw 'Choose at least one day.' }
    if ($sel.Count -eq 7) { return 'DAILY' }
    return (@($sel | ForEach-Object { $DayAbbr[$_] }) -join ',')
}

function Set-UiFromConfig {
    $cfg = Get-InstalledConfig
    $act = if ($cfg) { Get-ConfigAction $cfg } else { try { Resolve-Action $env:SR_ACTION } catch { 'RESTART' } }
    $UI.Sync = $true
    $UI.RbRestart.Checked = ($act -eq 'RESTART'); $UI.RbShutdown.Checked = ($act -eq 'SHUTDOWN')
    $UI.Sync = $false
    Update-UiActionText
    $tTxt = if ($cfg) { $cfg.Time } else { $env:SR_TIME }
    try { $t = Resolve-Time $tTxt } catch { $t = Resolve-Time '04:00' }
    $UI.Time.Value = (Get-Date).Date.AddHours($t.Hour).AddMinutes($t.Minute)

    $dTxt = if ($cfg) { $cfg.Days } else { $env:SR_DAYS }
    try { $d = Resolve-Days $dTxt } catch { $d = Resolve-Days 'DAILY' }
    $UI.Sync = $true
    if ($d.Once) {
        $UI.RbOnce.Checked = $true
        Set-DayBoxes @(0..6)
        $UI.Date.Value = $d.Date
    } else {
        $UI.RbDays.Checked = $true
        if ($d.Daily) { Set-DayBoxes @(0..6) } else { Set-DayBoxes @(0..6 | Where-Object { $d.Days -contains $DayFull[$_] }) }
        $UI.Date.Value = (Get-Date).Date
    }
    $UI.Sync = $false
    Update-UiWhen

    $w = 120; [void][int]::TryParse("$(if ($cfg) { $cfg.WarningSeconds } else { $env:SR_WARNING_SECONDS })", [ref]$w)
    $UI.Warn.Value = [decimal][math]::Min(600, [math]::Max(0, $w))
    $g = 30; [void][int]::TryParse("$(if ($cfg) { $cfg.MinUptimeMinutes } else { $env:SR_MIN_UPTIME_MINUTES })", [ref]$g)
    $UI.Guard.Value = [decimal][math]::Min(1440, [math]::Max(0, $g))
    $UI.Msg.Text = if ($cfg) { $cfg.Message } elseif ($act -eq 'SHUTDOWN') { $env:SR_SHUTDOWN_MESSAGE } else { $env:SR_MESSAGE }
    $UI.Wake.Checked = if ($cfg) { [bool]$cfg.WakeToRun } else { "$env:SR_WAKE_TO_RUN".Trim() -ieq 'YES' }
}

function Get-UiAction { if ($UI.RbShutdown.Checked) { 'SHUTDOWN' } else { 'RESTART' } }

# Labels follow the chosen action; a default message is swapped for the other default.
function Update-UiActionText {
    $w = Get-ActionWord (Get-UiAction)
    $UI.WarnLabel.Text = "Warning before $($w.Noun) (seconds):"
    $UI.Wake.Text = "Wake the computer from sleep to $($w.Verb) it"
    $UI.BtnNow.Text = "$($w.Title) now (real test)"
    $other = if ((Get-UiAction) -eq 'SHUTDOWN') { $env:SR_MESSAGE } else { $env:SR_SHUTDOWN_MESSAGE }
    $mine  = if ((Get-UiAction) -eq 'SHUTDOWN') { $env:SR_SHUTDOWN_MESSAGE } else { $env:SR_MESSAGE }
    if ($UI.Msg -and ($UI.Msg.Text.Trim() -eq "$other".Trim() -or $UI.Msg.Text.Trim() -eq '')) { $UI.Msg.Text = $mine }
}

function Set-StatusValue($Label, [string]$Text, [string]$Color = 'Black') {
    $Label.Text = $Text
    $Label.ForeColor = [System.Drawing.Color]::FromName($Color)
}

function Update-UiStatus {
    $task = Get-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -ErrorAction SilentlyContinue
    try { Set-StatusValue $UI.StBoot ((Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToString('ddd dd/MM/yyyy HH:mm', $Inv)) } catch { }
    if (-not $task) {
        Set-StatusValue $UI.StState 'Not installed' 'DarkOrange'
        foreach ($l in @($UI.StSched, $UI.StNext, $UI.StLast)) { Set-StatusValue $l '-' }
        $UI.BtnToggle.Text = 'Disable'; $UI.BtnToggle.Enabled = $false
        return
    }
    $info = Get-ScheduledTaskInfo -TaskName $TaskName -TaskPath $TaskPath
    $disabled = ("$($task.State)" -eq 'Disabled')
    if ($disabled) { Set-StatusValue $UI.StState 'DISABLED - nothing will happen' 'Firebrick' }
    else { Set-StatusValue $UI.StState 'Active' 'ForestGreen' }
    $cfg = Get-InstalledConfig
    if ($cfg) { Set-StatusValue $UI.StSched ((Get-ActionWord (Get-ConfigAction $cfg)).Title + " at $($cfg.Time), " + (Resolve-Days $cfg.Days).Label) } else { Set-StatusValue $UI.StSched '(unknown)' }
    if (-not $disabled -and $info.NextRunTime) { Set-StatusValue $UI.StNext $info.NextRunTime.ToString('ddd dd/MM/yyyy HH:mm', $Inv) }
    else { Set-StatusValue $UI.StNext '-' }
    Set-StatusValue $UI.StLast (Format-LastRun $info)
    $UI.BtnToggle.Text = if ($disabled) { 'Enable' } else { 'Disable' }
}

function Invoke-UiAction([string]$Title, [scriptblock]$Action) {
    if ($UI.Busy) { return }
    $UI.Busy = $true
    foreach ($b in $UI.Buttons) { $b.Enabled = $false }
    $UI.Form.Cursor = [System.Windows.Forms.Cursors]::WaitCursor
    Out-Line ''
    Write-Title ("=== $Title  (" + (Get-Date).ToString('HH:mm:ss') + ')')
    try { [void](& $Action) }
    catch { Write-Bad $_.Exception.Message }
    finally {
        $UI.Form.Cursor = [System.Windows.Forms.Cursors]::Default
        foreach ($b in $UI.Buttons) { $b.Enabled = $true }
        try { Update-UiStatus } catch { Write-Bad $_.Exception.Message }
        $UI.Busy = $false
    }
}

function Confirm-Ui([string]$Text) {
    $r = [System.Windows.Forms.MessageBox]::Show($UI.Form, $Text, 'Scheduled Restart / Shutdown',
        [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Warning,
        [System.Windows.Forms.MessageBoxDefaultButton]::Button2)
    return ($r -eq [System.Windows.Forms.DialogResult]::Yes)
}

function Show-Gui {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    try {
        Add-Type -Namespace SRNative -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
        [void][SRNative.Dpi]::SetProcessDPIAware()
    } catch { }
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $gr = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
    $UI.Scale = $gr.DpiX / 96.0
    $gr.Dispose()

    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'Scheduled Restart / Shutdown - Windows'
    $form.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::None
    $form.Font = New-Object System.Drawing.Font -ArgumentList 'Segoe UI', 9
    $form.ClientSize = New-Object System.Drawing.Size -ArgumentList (S 760), (S 670)
    $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedSingle
    $form.MaximizeBox = $false
    $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
    try { $form.Icon = [System.Drawing.Icon]::ExtractAssociatedIcon($ShutdownExe) } catch { }
    $UI.Form = $form

    # ---- Schedule settings ----
    $gS = New-Ctl GroupBox 10 8 360 420 'Schedule'
    $form.Controls.Add($gS)
    $gS.Controls.Add((New-Ctl Label 15 30 120 20 'Action:'))
    $rbR = New-Ctl RadioButton 140 27 95 24 'Restart'
    $rbS = New-Ctl RadioButton 240 27 110 24 'Shut down'
    $rbR.Checked = $true
    foreach ($rb in @($rbR, $rbS)) { $rb.Add_CheckedChanged({ if (-not $UI.Sync -and $this.Checked) { Update-UiActionText } }) }
    $gS.Controls.AddRange(@($rbR, $rbS)); $UI.RbRestart = $rbR; $UI.RbShutdown = $rbS
    $gS.Controls.Add((New-Ctl Label 15 60 120 20 'Time:'))
    $dtp = New-Ctl DateTimePicker 140 56 90 26 $null
    $dtp.Format = [System.Windows.Forms.DateTimePickerFormat]::Custom
    $dtp.CustomFormat = 'HH:mm'
    $dtp.ShowUpDown = $true
    $gS.Controls.Add($dtp); $UI.Time = $dtp
    $gS.Controls.Add((New-Ctl Label 236 60 110 20 '(24-hour clock)'))

    $gS.Controls.Add((New-Ctl Label 15 90 55 20 'When:'))
    $pWhen = New-Ctl Panel 70 84 285 32 $null
    $rbDays = New-Ctl RadioButton 5 3 85 24 'On days'
    $rbOnce = New-Ctl RadioButton 95 3 62 24 'Once:'
    $dDate = New-Ctl DateTimePicker 160 2 120 26 $null
    $dDate.Format = [System.Windows.Forms.DateTimePickerFormat]::Custom
    $dDate.CustomFormat = 'dd/MM/yyyy'
    $rbDays.Checked = $true
    foreach ($rb in @($rbDays, $rbOnce)) { $rb.Add_CheckedChanged({ if ($this.Checked) { Update-UiWhen } }) }
    $pWhen.Controls.AddRange(@($rbDays, $rbOnce, $dDate))
    $gS.Controls.Add($pWhen); $UI.RbDays = $rbDays; $UI.RbOnce = $rbOnce; $UI.Date = $dDate

    $cbAll = New-Ctl CheckBox 15 124 200 22 'Every day'
    $gS.Controls.Add($cbAll); $UI.All = $cbAll
    $UI.Days = @()
    for ($i = 0; $i -lt 7; $i++) {
        $cb = New-Ctl CheckBox (25 + ($i % 4) * 80) (150 + [math]::Floor($i / 4) * 26) 78 22 ($DayFull[$i].Substring(0, 3))
        $cb.Add_CheckedChanged({
            if ($UI.Sync) { return }
            $UI.Sync = $true
            $UI.All.Checked = (@($UI.Days | Where-Object { $_.Checked }).Count -eq 7)
            $UI.Sync = $false
        })
        $gS.Controls.Add($cb); $UI.Days += $cb
    }
    $cbAll.Add_CheckedChanged({
        if ($UI.Sync) { return }
        if ($UI.All.Checked) { Set-DayBoxes @(0..6) } else { Set-DayBoxes @() }
    })
    $bSunThu = New-Ctl Button 25 206 80 26 'Sun - Thu'
    $bSunThu.Add_Click({ Set-DayBoxes @(0, 1, 2, 3, 4) })
    $bMonFri = New-Ctl Button 110 206 80 26 'Mon - Fri'
    $bMonFri.Add_Click({ Set-DayBoxes @(1, 2, 3, 4, 5) })
    $bClear = New-Ctl Button 195 206 80 26 'Clear'
    $bClear.Add_Click({ Set-DayBoxes @() })
    $gS.Controls.AddRange(@($bSunThu, $bMonFri, $bClear)); $UI.DayButtons = @($bSunThu, $bMonFri, $bClear)

    $lWarn = New-Ctl Label 15 252 235 20 'Warning before restart (seconds):'
    $gS.Controls.Add($lWarn); $UI.WarnLabel = $lWarn
    $nWarn = New-Ctl NumericUpDown 255 249 85 24 $null
    $nWarn.Minimum = 0; $nWarn.Maximum = 600; $nWarn.Increment = 30
    $gS.Controls.Add($nWarn); $UI.Warn = $nWarn

    $gS.Controls.Add((New-Ctl Label 15 282 330 20 'Warning message shown on screen:'))
    $tMsg = New-Ctl TextBox 15 303 330 48 $null
    $tMsg.Multiline = $true; $tMsg.MaxLength = 500
    $tMsg.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
    $gS.Controls.Add($tMsg); $UI.Msg = $tMsg

    $gS.Controls.Add((New-Ctl Label 15 364 235 20 'Skip if Windows started less than (min):'))
    $nGuard = New-Ctl NumericUpDown 255 361 85 24 $null
    $nGuard.Minimum = 0; $nGuard.Maximum = 1440; $nGuard.Increment = 5
    $gS.Controls.Add($nGuard); $UI.Guard = $nGuard

    $cbWake = New-Ctl CheckBox 15 390 330 22 'Wake the computer from sleep to restart it'
    $gS.Controls.Add($cbWake); $UI.Wake = $cbWake

    $tip = New-Object System.Windows.Forms.ToolTip
    $tip.SetToolTip($nGuard, 'Safety guard (prevents restart loops). 0 = no guard.')
    $tip.SetToolTip($dDate, 'Date for a one-time run. Nothing runs later if the PC is off at that time.')
    $tip.SetToolTip($dtp, 'In Israel avoid 01:00-03:00: the clock changes there on daylight-saving days.')

    # ---- Status ----
    $gT = New-Ctl GroupBox 380 8 370 160 'Current status'
    $form.Controls.Add($gT)
    $rows = @(@('State:', 'StState'), @('Schedule:', 'StSched'), @('Next run:', 'StNext'), @('Last run:', 'StLast'), @('Windows started:', 'StBoot'))
    for ($i = 0; $i -lt $rows.Count; $i++) {
        $gT.Controls.Add((New-Ctl Label 12 (26 + $i * 25) 110 20 $rows[$i][0]))
        $v = New-Ctl Label 122 (26 + $i * 25) 240 20 '-'
        $v.Font = New-Object System.Drawing.Font -ArgumentList 'Segoe UI', 9, ([System.Drawing.FontStyle]::Bold)
        $gT.Controls.Add($v); $UI[$rows[$i][1]] = $v
    }

    # ---- Buttons ----
    $bSave = New-Ctl Button 380 176 370 40 'Save and activate'
    $bSave.Font = New-Object System.Drawing.Font -ArgumentList 'Segoe UI', 10, ([System.Drawing.FontStyle]::Bold)
    $bSave.Add_Click({
        Invoke-UiAction 'Save and activate' {
            $wake = if ($UI.Wake.Checked) { 'YES' } else { 'NO' }
            Install-Schedule (Get-UiAction) ($UI.Time.Value.ToString('HH:mm', $Inv)) (Get-UiScheduleText) ([string][int]$UI.Warn.Value) ([string][int]$UI.Guard.Value) $wake $UI.Msg.Text
        }
    })
    $bTest = New-Ctl Button 380 222 182 32 'Self-test (does nothing)'
    $bTest.Add_Click({ Invoke-UiAction 'Self-test through Task Scheduler' { Invoke-SelfTest } })
    $bNow = New-Ctl Button 568 222 182 32 'Restart now (real test)'
    $UI.BtnNow = $bNow
    $bNow.Add_Click({
        if (-not (Get-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -ErrorAction SilentlyContinue)) {
            [void][System.Windows.Forms.MessageBox]::Show($UI.Form, 'Save and activate a schedule first.', 'Scheduled Restart / Shutdown'); return
        }
        $cfg = Get-InstalledConfig
        $saved = Get-ConfigAction $cfg
        $w = Get-ActionWord $saved
        if ($saved -ne (Get-UiAction)) {
            [void][System.Windows.Forms.MessageBox]::Show($UI.Form, "The saved schedule is set to $($w.Verb). Click 'Save and activate' first to test your new choice.", 'Scheduled Restart / Shutdown'); return
        }
        $extra = ''
        try {
            $up = ((Get-Date) - (Get-CimInstance Win32_OperatingSystem).LastBootUpTime).TotalMinutes
            if ($cfg -and $cfg.MinUptimeMinutes -gt 0 -and $up -lt $cfg.MinUptimeMinutes) {
                $extra = "`n`nNote: Windows started only {0:N0} minutes ago, below the {1}-minute guard, so the task will SKIP it (that is the safety guard working)." -f $up, $cfg.MinUptimeMinutes
            }
        } catch { }
        $warnS = if ($cfg) { $cfg.WarningSeconds } else { '?' }
        if (Confirm-Ui ("This runs the real scheduled task now. The computer WILL $($w.Verb.ToUpperInvariant()) after the $warnS-second warning.`n`nYou can stop it during the warning with 'Cancel pending'.$extra`n`nContinue?")) {
            Invoke-UiAction "Real $($w.Noun) test" { Start-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath; Write-Ok 'Task started. The warning should appear in a few seconds.' }
        }
    })
    $bAbort = New-Ctl Button 380 260 182 32 'Cancel pending'
    $bAbort.Add_Click({ Invoke-UiAction 'Cancel pending restart/shutdown' { Invoke-Abort } })
    $bToggle = New-Ctl Button 568 260 182 32 'Disable'
    $bToggle.Add_Click({
        Invoke-UiAction 'Enable / disable' {
            $t = Get-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -ErrorAction SilentlyContinue
            if (-not $t) { Write-Warn 'Not installed.'; return }
            if ("$($t.State)" -eq 'Disabled') { Enable-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath | Out-Null; Write-Ok 'Schedule ENABLED.' }
            else { Disable-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath | Out-Null; Write-Warn 'Schedule DISABLED. Nothing will happen until you enable it again.' }
        }
    })
    $UI.BtnToggle = $bToggle
    $bCheck = New-Ctl Button 380 298 182 32 'Check everything'
    $bCheck.Add_Click({ Invoke-UiAction 'Check everything' { Show-Status } })
    $bLog = New-Ctl Button 568 298 182 32 'Open log file'
    $bLog.Add_Click({
        if (Test-Path -LiteralPath $LogPath) { Start-Process -FilePath (Join-Path $env:SystemRoot 'notepad.exe') -ArgumentList ('"' + $LogPath + '"') }
        else { Write-Info 'There is no log yet. It is created on the first run or self-test.' }
    })
    $bShortcut = New-Ctl Button 380 336 182 32 'Desktop shortcut'
    $bShortcut.Add_Click({ Invoke-UiAction 'Desktop shortcut' { New-DesktopShortcut } })
    $bRemove = New-Ctl Button 568 336 182 32 'Remove completely'
    $bRemove.ForeColor = [System.Drawing.Color]::Firebrick
    $bRemove.Add_Click({
        if (Confirm-Ui 'Remove the schedule, its files and log, and the desktop shortcut?') {
            Invoke-UiAction 'Remove' { Remove-Schedule }
        }
    })
    $UI.Buttons = @($bSave, $bTest, $bNow, $bAbort, $bToggle, $bCheck, $bLog, $bShortcut, $bRemove)
    $form.Controls.AddRange($UI.Buttons)

    # ---- Output ----
    $box = New-Ctl RichTextBox 10 438 740 222 $null
    $box.ReadOnly = $true
    $box.BackColor = [System.Drawing.Color]::White
    $box.Font = New-Object System.Drawing.Font -ArgumentList 'Consolas', 9
    $box.DetectUrls = $false
    $form.Controls.Add($box)
    $UI.Box = $box

    $form.Add_Shown({
        $UI.Form.Activate()
        try {
            Set-UiFromConfig
            Update-UiStatus
            if (Get-ScheduledTask -TaskName $TaskName -TaskPath $TaskPath -ErrorAction SilentlyContinue) {
                Write-Title 'Current settings loaded. Change them and click "Save and activate" to update.'
            } else {
                Write-Title 'Not installed yet. Choose the time and days, then click "Save and activate".'
            }
            [void](Test-SchedulerService)
        } catch { Write-Bad $_.Exception.Message }
    })
    [void]$form.ShowDialog()
    $UI.Box = $null
}

# ================================================================= main ===
$argv = @("$env:SR_ARGS" -split '\s+' | Where-Object { $_ })
$wasElevated = ($argv.Count -gt 0 -and $argv[0] -eq 'elevated')
if ($wasElevated) { $argv = @($argv | Select-Object -Skip 1) }
$cmd = if ($argv.Count -gt 0) { $argv[0].TrimStart('/', '-').ToLowerInvariant() } else { 'gui' }

$rc = 0
try {
    switch ($cmd) {
        'gui'      { Show-Gui }
        'install'  {
            $t = if ($argv.Count -gt 1) { $argv[1] } else { $env:SR_TIME }
            $d = if ($argv.Count -gt 2) { $argv[2] } else { $env:SR_DAYS }
            $a = if ($argv.Count -gt 3) { $argv[3] } else { $env:SR_ACTION }
            $m = if ((Resolve-Action $a) -eq 'SHUTDOWN') { $env:SR_SHUTDOWN_MESSAGE } else { $env:SR_MESSAGE }
            if (-not (Install-Schedule $a $t $d $env:SR_WARNING_SECONDS $env:SR_MIN_UPTIME_MINUTES $env:SR_WAKE_TO_RUN $m)) { $rc = 1 }
        }
        'status'   { if (-not (Show-Status)) { $rc = 1 } }
        'selftest' { if (-not (Invoke-SelfTest)) { $rc = 1 } }
        'abort'    { if (-not (Invoke-Abort)) { $rc = 1 } }
        'remove'   { if (-not (Remove-Schedule)) { $rc = 1 } }
        default    { Write-Bad "Unknown command '$cmd'. Use: install [HH:MM] [DAYS] [RESTART|SHUTDOWN] | status | selftest | abort | remove"; $rc = 1 }
    }
} catch {
    $rc = 1
    if ($cmd -eq 'gui') {
        try {
            Add-Type -AssemblyName System.Windows.Forms
            [void][System.Windows.Forms.MessageBox]::Show("Scheduled Restart could not start:`n`n" + $_.Exception.Message, 'Scheduled Restart', 'OK', 'Error')
        } catch { }
    } else { Write-Bad $_.Exception.Message }
}
if ($wasElevated -and $cmd -ne 'gui') { Write-Host ''; [void](Read-Host 'Press Enter to close') }
exit $rc
