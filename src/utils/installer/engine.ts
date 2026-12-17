import { recovery } from './recovery';

// Live execution stays disabled through Phase 1C.4 and independent review.
export const installationEngine = String.raw`param([hashtable]$entries)
$ErrorActionPreference = 'Stop'
${recovery}

function New-ProtectedStage {
    # Use the protected machine root, never an inherited TEMP or package directory.
    $root = [Environment]::GetFolderPath('ProgramFiles')
    if (!$root -or ([IO.File]::GetAttributes($root) -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Unsafe staging root.'
    }
    $folder = [IO.Path]::Combine($root, 'ThermSwitchStage_' + [guid]::NewGuid().ToString('N'))
    $security = [Security.AccessControl.DirectorySecurity]::new()
    $security.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)')
    if (Test-Path -LiteralPath $folder) { throw 'Staging collision.' }
    $dir = [IO.Directory]::CreateDirectory($folder, $security)
    if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe staging directory.' }
    $actual = $dir.GetAccessControl()
    if ($actual.GetSecurityDescriptorSddlForm('Owner,Access') -cne $security.GetSecurityDescriptorSddlForm('Owner,Access')) {
        throw 'Staging permissions do not match.'
    }
    return $folder
}

function Write-VerifiedEntry($folder, $name, [byte[]]$bytes) {
    $target = [IO.Path]::Combine($folder, $name)
    $stream = [IO.File]::Open($target, 'CreateNew', 'ReadWrite', 'None')
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Flush()
        $stream.Position = 0
        if ([BitConverter]::ToString($hash.ComputeHash($stream)) -cne [BitConverter]::ToString($hash.ComputeHash($bytes))) {
            throw ('Staging verification failed for ' + $name)
        }
    } finally { $hash.Dispose(); $stream.Dispose() }
}

function New-StageIcon {
    Add-Type -AssemblyName System.Drawing
    $bmp=New-Object System.Drawing.Bitmap(48,48)
    $g=[System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode='AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)
    $bg=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(17,24,39))
    $g.FillRectangle($bg,2,2,44,44)
    $pen=New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(37,99,235),3)
    $g.DrawRectangle($pen,3,3,41,41)
    $b1=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(59,130,246))
    $g.FillRectangle($b1,12,12,24,6)
    $g.FillRectangle($b1,12,12,6,24)
    $b2=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(147,197,253))
    $g.FillRectangle($b2,22,30,14,6)
    $g.FillRectangle($b2,30,22,6,14)
    $w=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(248,250,252))
    $g.FillEllipse($w,20,20,8,8)
    $g.Dispose()
    $ico=[System.Drawing.Icon]::FromHandle($bmp.GetHicon())
    $fs=[System.IO.File]::Create($env:STAGE_ICO)
    $ico.Save($fs)
    $fs.Close()
    $ico.Dispose()
    $bmp.Dispose()
}

function Build-Application($folder) {
    $windows = [Environment]::GetFolderPath('Windows')
    $compiler = [IO.Path]::Combine($windows,'Microsoft.NET\Framework64\v4.0.30319\csc.exe')
    if (![IO.File]::Exists($compiler)) {
        $compiler = [IO.Path]::Combine($windows,'Microsoft.NET\Framework\v4.0.30319\csc.exe')
    }
    if (![IO.File]::Exists($compiler)) { throw 'Windows .NET Framework compiler missing.' }
    $manifest = '<?xml version=''1.0'' encoding=''utf-8''?><assembly xmlns=''urn:schemas-microsoft-com:asm.v1'' manifestVersion=''1.0''><assemblyIdentity version=''1.5.0.0'' processorArchitecture=''*'' name=''ThermSwitchG15'' type=''win32''/><trustInfo xmlns=''urn:schemas-microsoft-com:asm.v3''><security><requestedPrivileges><requestedExecutionLevel level=''requireAdministrator'' uiAccess=''false''/></requestedPrivileges></security></trustInfo></assembly>'
    Write-VerifiedEntry $folder 'ThermSwitchG15.manifest' ([Text.Encoding]::UTF8.GetBytes($manifest))
    $options = @('/nologo','/noconfig','/target:winexe','/optimize+','/codepage:65001',
        '/win32manifest:ThermSwitchG15.manifest','/out:ThermSwitchG15.exe',
        '/reference:System.dll','/reference:System.Core.dll','/reference:System.Windows.Forms.dll',
        '/reference:System.Drawing.dll','/reference:System.Management.dll','/reference:System.Web.Extensions.dll')
    try {
        New-StageIcon
        $options += '/win32icon:ThermSwitch.ico'
    } catch {
        [IO.File]::Delete($env:STAGE_ICO)
        Write-Warning 'Optional icon unavailable. Continuing without a custom icon.'
    }
    $oldTemp = $env:TEMP
    $oldTmp = $env:TMP
    try {
        $env:TEMP = $env:TMP = $folder
        & $compiler @options 'ThermSwitchG15.cs' | Out-Host
        if ($LASTEXITCODE -ne 0 -or ![IO.File]::Exists($env:STAGE_EXE) -or [IO.FileInfo]::new($env:STAGE_EXE).Length -le 0) {
            throw 'Compilation failed or produced no executable. Existing installation untouched.'
        }
    } finally { $env:TEMP = $oldTemp; $env:TMP = $oldTmp }
}

function Get-SetupRoot($kind) {
    $root = [Environment]::GetFolderPath($kind)
    if ($root -notmatch '^[a-z]:\\' -or ![IO.Directory]::Exists($root)) {
        throw ('Could not resolve the Windows folder for ' + $kind)
    }
    return $root
}

function Invoke-Setup($root,$history) {
    $system = [Environment]::SystemDirectory
    $env:TS_SYS = $system
    $env:TS_PS = $system + '\WindowsPowerShell\v1.0\powershell.exe'
    $env:ComSpec = $system + '\cmd.exe'
    $env:PATH = $system
    $env:ERRORLEVEL = $null
    $env:LIB = $null
    $env:TS_FILE = $null
    $env:INSTALL_DIR = [IO.Path]::Combine((Get-SetupRoot 'ProgramFiles'),'ThermSwitch')
    $env:START_MENU = [IO.Path]::Combine((Get-SetupRoot 'CommonPrograms'),'ThermSwitch.lnk')
    $install = $entries.ContainsKey('apps.json')
    if ($install) {
        $json = [Text.Encoding]::UTF8.GetString($entries['apps.json'])
        $config = ConvertFrom-Json -InputObject $json
        if ($config.apps -isnot [array] -or $config.settings.lockConfigToProgramData -isnot [bool]) {
            throw 'Invalid initial configuration.'
        }
        $base = if ($config.settings.lockConfigToProgramData) { 'CommonApplicationData' } else { 'LocalApplicationData' }
        $other = if ($base -eq 'LocalApplicationData') { 'CommonApplicationData' } else { 'LocalApplicationData' }
        $env:CONFIG_DIR = [IO.Path]::Combine((Get-SetupRoot $base),'ThermSwitch')
        $alternate = [IO.Path]::Combine((Get-SetupRoot $other),'ThermSwitch')
        if (Test-Path -LiteralPath ($alternate + '\apps.json')) {
            throw 'Existing rules found in another configuration location. Resolve the location before installing.'
        }
    }
    $folder = New-ProtectedStage
    $menuPin = $null
    $cleanup = $true
    try {
        Set-Location -LiteralPath $folder
        [Environment]::CurrentDirectory = $folder
        foreach ($name in $entries.Keys) {
            if ($name -ne 'engine.ps1') { Write-VerifiedEntry $folder $name $entries[$name] }
        }
        if ($install) {
            $policy = $encoding.GetString($entries['operations.cmd'])
            if ($policy -cnotin @('rem startup=enabled','rem startup=disabled')) { throw 'Unknown startup policy.' }
            $autoStart = $policy -ceq 'rem startup=enabled'
            $env:STAGE_ICO = $folder + '\ThermSwitch.ico'
            $env:STAGE_EXE = $folder + '\ThermSwitchG15.exe'
            $env:BUILD_JSON = $folder + '\apps.json'
            $env:BUILD_UNINST = $folder + '\Uninstall-ThermSwitchG15.bat'
            Write-Host '[1/6] Compiling validated source in protected staging...'
            try { Build-Application $folder }
            catch { [Console]::Error.WriteLine($_.Exception.Message); return 2 }
        }
        Initialize-ProcessApi $folder
        $menuPin = Open-MenuDirectory
        $prepared = Start-Preparation $root $history $install $base $autoStart
        $cleanup = $false
        if ($install) {
            try { Invoke-InstallTransaction $prepared $autoStart }
            catch {
                if ($prepared.record.state -ceq 'RolledBack') {
                    [Console]::Error.WriteLine('Installation failed. Verified rollback. '+$_.Exception.Message)
                    $cleanup = $true
                    return 5
                }
                throw
            }
            if ($prepared.record.state -cne 'Committed') { throw 'Installation not committed.' }
            Write-Host 'Installation complete. Open ThermSwitch from the Start Menu.'
            $cleanup = $true
            return 0
        } else {
            $status = Invoke-Removal $prepared
            $cleanup = $status -in @(0,5,8)
            return $status
        }
    } finally {
        if ($menuPin) { $menuPin.Dispose() }
        Set-Location -LiteralPath $system
        [Environment]::CurrentDirectory = $system
        if ($cleanup) {
            try { [IO.Directory]::Delete($folder,$true) }
            catch { Write-Warning ('Could not remove staging at ' + $folder) }
        } else { Write-Warning ('Recovery files retained at ' + $folder) }
    }
}
function Invoke-CheckedOperation($root,$history) {
    $install = $entries.ContainsKey('apps.json')
    $last = if ($history.Count) { $history[-1] }
    # Removal verifies its own inventory. Never consult or change user settings.
    if ($last -and $last.state -cne 'RolledBack' -and
        !(!$install -and $last.operation -eq 'Install' -and $last.state -eq 'Committed')) {
        $stage = New-ProtectedStage
        $menuPin = $null
        try {
            Initialize-ProcessApi $stage
            $menuPin = Open-MenuDirectory
            $result = Invoke-Recovery $root $history
        } finally {
            if ($menuPin) { $menuPin.Dispose() }
            try { [IO.Directory]::Delete($stage,$true) } catch { Write-Warning 'Recovery staging retained.' }
        }
        if ($result -eq 'CommittedWarning') { return 8 }
        if (!$install -and $result -eq 'Committed') {
            Write-Warning 'Removal already committed. Firmware status unknown. Reset not repeated.'
            return 8
        }
        if ($result -ne 'Committed') {
            Write-Warning 'Previous operation rolled back. Run setup separately to retry.'
            return 5
        }
    }
    return Invoke-Setup $root $history
}

function Invoke-LockedSetup {
    $lock = $null
    try {
        $root = Open-RecoveryRoot
        $lock = Enter-RecoveryLock $root
        if (!$lock) {
            [Console]::Error.WriteLine('Another ThermSwitch setup operation is active.')
            return 7
        }
        $history = Get-RecoveryHistory $root $true
        # Fail before preparation or mutation. No runtime override in exported packages.
        if ($true) {
            [Console]::Error.WriteLine('Development build: installation and removal disabled pending milestone review.')
            return 90
        }
        return Invoke-CheckedOperation $root $history
    } catch {
        [Console]::Error.WriteLine('Setup stopped. Check recovery evidence before retrying. ' + $_.Exception.Message)
        return 6
    } finally { if ($lock) { $lock.Dispose() } }
}
Invoke-LockedSetup
`;
