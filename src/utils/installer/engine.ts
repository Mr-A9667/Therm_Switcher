import { recovery } from './recovery';

// Phase 1C.2 gates preparation and detects interruptions. operations.cmd is
// the existing post-build implementation until journaled operations replace it.
// 1C.2+: bind the requester and configuration location, accept verified legacy
// installations (including signed binaries), preserve user data and certificates.
// Journal fixed resource IDs, never supplied paths/commands. Preserve ambiguous
// resources. Forced shutdown is not graceful. Do not add firmware operations.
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
    $cleanup = $true
    try {
        Set-Location -LiteralPath $folder
        [Environment]::CurrentDirectory = $folder
        foreach ($name in $entries.Keys) {
            if ($name -ne 'engine.ps1') { Write-VerifiedEntry $folder $name $entries[$name] }
        }
        if ($install) {
            $env:STAGE_DIR = $folder
            $env:BACKUP_DIR = $folder + '\backup'
            $null = [IO.Directory]::CreateDirectory($env:BACKUP_DIR)
            $env:STAGE_ICO = $folder + '\ThermSwitch.ico'
            $env:STAGE_EXE = $folder + '\ThermSwitchG15.exe'
            $env:BUILD_JSON = $folder + '\apps.json'
            $env:BUILD_UNINST = $folder + '\Uninstall-ThermSwitchG15.bat'
            Write-Host '[1/6] Compiling validated source in protected staging...'
            try { Build-Application $folder }
            catch { [Console]::Error.WriteLine($_.Exception.Message); return 2 }
        }
        $prepared = Start-Preparation $root $history $install $base
        $cleanup = $false
        $info = [Diagnostics.ProcessStartInfo]::new($env:ComSpec, '/d /v:off /c .\operations.cmd')
        $info.UseShellExecute = $false
        $info.WorkingDirectory = $folder
        $child = [Diagnostics.Process]::Start($info)
        try {
            $child.WaitForExit()
            $status = $child.ExitCode
        } finally { $child.Dispose() }
        if ($status -eq 0) {
            Complete-Preparation $prepared
            $cleanup = $true
        } else {
            [Console]::Error.WriteLine('Operation incomplete. Recovery required before retry.')
        }
        return $status
    } finally {
        Set-Location -LiteralPath $system
        [Environment]::CurrentDirectory = $system
        if ($cleanup) {
            try { [IO.Directory]::Delete($folder,$true) }
            catch { Write-Warning ('Could not remove staging at ' + $folder) }
        } else { Write-Warning ('Recovery files retained at ' + $folder) }
    }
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
        $history = Get-RecoveryHistory $root
        return Invoke-Setup $root $history
    } catch {
        [Console]::Error.WriteLine('Setup stopped. Check recovery evidence before retrying. ' + $_.Exception.Message)
        return 6
    } finally { if ($lock) { $lock.Dispose() } }
}
Invoke-LockedSetup
`;
