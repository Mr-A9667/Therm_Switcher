import { removal } from './removal';
import { resume } from './resume';
import { integrations } from './integrations';
import { transaction } from './transaction';

// All paths originate in the engine. Never interpret a recovery record as a
// script, filesystem path or restoration instruction. Both launchers use this.
export const recovery = String.raw`
$machineOwners = @('S-1-5-18','S-1-5-32-544')
$trustedOwners = $machineOwners + 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
$ownedFiles = [ordered]@{ image='ThermSwitchG15.exe'; icon='ThermSwitch.ico'; removal='Uninstall-ThermSwitchG15.bat' }
$resourceIds = @('image','icon','removal','shortcut','registry','task','security')
$encoding = [Text.UTF8Encoding]::new($false,$true)

function Get-ObjectAttributes($path) {
    try { return [IO.File]::GetAttributes($path) }
    catch [IO.FileNotFoundException] { return $null }
    catch [IO.DirectoryNotFoundException] { return $null }
}

function Assert-Descriptor($acl, $private, $parent, $menu=$false) {
    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($owner -notin $trustedOwners) { throw 'Untrusted owner.' }
    $rules = $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if (!$rules.Count) { throw 'Missing access rules.' }
    $full = @()
    foreach ($rule in $rules) {
        $sid = $rule.IdentityReference.Value
        if ($private) {
            if ($sid -notin $machineOwners -or $rule.AccessControlType -ne 'Allow' -or
                $rule.FileSystemRights -ne 'FullControl' -or $rule.PropagationFlags -ne 'None') {
                throw 'Unexpected recovery permissions.'
            }
            $full += $sid
        } elseif ($sid -notin $trustedOwners -and $rule.AccessControlType -eq 'Allow' -and
                  !($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)) {
            # ProgramData permits creating children. It must not allow replacing them.
            # Common Programs may inherit delete-only rights for this account.
            # Never permit creating replacements in that folder.
            if ($menu -and !$acl.AreAccessRulesProtected -and $rule.IsInherited -and
                $sid -eq [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -and
                [int]$rule.FileSystemRights -eq 0x10040) { continue }
            $mask = if ($parent -and !$menu) { 0xD0040 } else { 0xD0156 }
            if ([int]$rule.FileSystemRights -band $mask) { throw 'Unsafe write or deletion rights.' }
        }
    }
    if ($private -and ($owner -notin $machineOwners -or $full.Count -ne 2 -or
        $full -notcontains 'S-1-5-18' -or $full -notcontains 'S-1-5-32-544')) {
        throw 'Invalid private recovery ACL.'
    }
}

function Assert-MachinePath($path, $private = $false, $parent = $false) {
    $attr = Get-ObjectAttributes $path
    if ($null -eq $attr -or ($attr -band [IO.FileAttributes]::ReparsePoint)) { throw ('Unsafe path: '+$path) }
    if ($attr -band [IO.FileAttributes]::Directory) {
        $acl = [IO.Directory]::GetAccessControl($path)
    } else { $acl = [IO.File]::GetAccessControl($path) }
    $menu = [Environment]::GetFolderPath('CommonPrograms')
    $menuObject = ($parent -and $path -eq $menu) -or $path -eq ($menu+'\ThermSwitch.lnk')
    Assert-Descriptor $acl $private $parent $menuObject
}

function Open-MenuDirectory {
    $menu = Get-SetupRoot 'CommonPrograms'
    $pin = [SetupOwnership]::PinMenu($menu)
    try {
        $null = [SetupOwnership]::Identity($pin,$true)
        Assert-Parents $menu
        return $pin
    } catch { $pin.Dispose(); throw }
}

function Assert-Parents($folder) {
    $item = [IO.DirectoryInfo]::new($folder)
    if ($item.Parent) { Assert-Parents $item.Parent.FullName }
    Assert-MachinePath $item.FullName $false $true
}

function New-RecoveryPolicy {
    $policy = [Security.AccessControl.DirectorySecurity]::new()
    $policy.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)')
    return $policy
}

function Open-PrivateFile($path,$mode) {
    $policy = [Security.AccessControl.FileSecurity]::new()
    $policy.SetSecurityDescriptorSddlForm('O:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)')
    return [IO.FileStream]::new($path,[IO.FileMode]$mode,[Security.AccessControl.FileSystemRights]::FullControl,
        [IO.FileShare]::None,4096,[IO.FileOptions]::None,$policy)
}

function Open-RecoveryRoot {
    $base = Get-SetupRoot 'CommonApplicationData'
    Assert-Parents $base
    $root = [IO.Path]::Combine($base,'ThermSwitchInstaller')
    $policy = New-RecoveryPolicy
    if ($null -eq (Get-ObjectAttributes $root)) {
        $null = [IO.Directory]::CreateDirectory($root,$policy)
    }
    Assert-MachinePath $root $true
    $actual = [IO.Directory]::GetAccessControl($root)
    if (!$actual.AreAccessRulesProtected -or
        $actual.GetSecurityDescriptorSddlForm('Access') -cne $policy.GetSecurityDescriptorSddlForm('Access')) {
        throw 'Recovery root must be private and protected from inheritance.'
    }
    return $root
}

function Enter-RecoveryLock($root) {
    $path = $root + '\transaction.lock'
    if ($null -ne (Get-ObjectAttributes $path)) { Assert-MachinePath $path $true }
    try { $lock = Open-PrivateFile $path 'OpenOrCreate' }
    catch [IO.IOException] {
        if (($_.Exception.GetBaseException().HResult -band 65535) -eq 32) { return $null }
        throw
    }
    try {
        if ($lock.Length -ne 0) { throw 'Unexpected lock contents.' }
        return $lock
    } catch { $lock.Dispose(); throw }
}

function Get-Digest([byte[]]$bytes) {
    $hash = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($hash.ComputeHash($bytes)).Replace('-','').ToLowerInvariant() }
    finally { $hash.Dispose() }
}

function Read-Bounded($path, $limit = 16777216) {
    $stream = [IO.File]::Open($path,'Open','Read','Read')
    try {
        if ($stream.Length -gt $limit) { throw 'Recovery input too large.' }
        $bytes = [IO.BinaryReader]::new($stream).ReadBytes([int]$stream.Length)
        if ($bytes.Length -ne $stream.Length) { throw 'Incomplete read.' }
        return ,$bytes
    } finally { $stream.Dispose() }
}

function Save-Verified($path,[byte[]]$bytes) {
    $digest = Get-Digest $bytes
    $stream = Open-PrivateFile $path 'CreateNew'
    try { $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) }
    finally { $stream.Dispose() }
    Assert-MachinePath $path $true
    if ((Get-Digest (Read-Bounded $path)) -cne $digest) { throw 'Backup verification failed.' }
    return $digest
}

# Keep the original preparation and historical Returned format readable.
function Format-Journal($record, $phase) {
    $fields = [ordered]@{ schema=1; product='ThermSwitchG15'; id=$record.id; phase=$phase;
        operation=$record.operation; kind=$record.kind; target=$record.target }
    foreach ($key in $resourceIds) { $fields[$key] = $record.$key }
    $fields.checksum = Get-Digest ($encoding.GetBytes(($fields | ConvertTo-Json -Compress)))
    return ($fields | ConvertTo-Json -Compress)
}

function Write-Journal($folder,$record) {
    $phase = 'Prepared'
    $path = $folder+'\journal.json'
    $temp = $folder+'\journal.tmp'
    $text = Format-Journal $record $phase
    $null = Save-Verified $temp ($encoding.GetBytes($text))
    [IO.File]::Move($temp,$path)
    if ($encoding.GetString((Read-Bounded $path 4096)) -cne $text) { throw 'Journal verification failed.' }
}

function Read-Transaction($folder,$id) {
    Assert-MachinePath $folder $true
    $path = $folder+'\journal.json'
    Assert-MachinePath $path $true
    $text = $encoding.GetString((Read-Bounded $path 4096))
    $r = ConvertFrom-Json -InputObject $text
    foreach ($field in @('id','phase','operation','kind','target')) {
        if ($r.$field -isnot [string]) { throw 'Invalid journal field type.' }
    }
    if ($r.id -cne $id -or $r.id -cnotmatch '\A[0-9a-f]{32}\z' -or
        $r.phase -cnotin @('Prepared','Returned') -or $r.operation -cnotin @('Install','Uninstall') -or
        $r.kind -cnotin @('Fresh','Legacy','Upgrade','Reinstall','Removal') -or
        ($r.kind -ceq 'Removal' -and $r.operation -cne 'Uninstall') -or
        $r.target -cnotmatch '\A(-|[0-9a-f]{64})\z' -or
        (($r.operation -ceq 'Uninstall') -ne ($r.target -ceq '-')) -or
        ![string]::Equals($text,(Format-Journal $r $r.phase),[StringComparison]::Ordinal)) {
        throw 'Invalid journal schema, sequence or checksum.'
    }
    $expected = @('journal.json')
    foreach ($key in $resourceIds) {
        $digest = $r.$key
        if ($digest -isnot [string] -or $digest -cnotmatch '\A(-|[0-9a-f]{64})\z') { throw 'Invalid resource digest.' }
        if ($digest -ceq '-') { continue }
        $expected += $key
        $backup = $folder+'\'+$key
        Assert-MachinePath $backup $true
        if ((Get-Digest (Read-Bounded $backup)) -cne $digest) { throw ('Damaged backup: '+$key) }
    }
    if ($r.security -eq '-' -or (($r.kind -ceq 'Fresh') -ne ($r.image -ceq '-')) -or
        ($r.kind -ceq 'Fresh' -and $r.operation -eq 'Uninstall')) { throw 'Incomplete inventory.' }
    if ($r.phase -ceq 'Returned') {
        $expected += 'previous.json'
        $prior = $folder+'\previous.json'
        Assert-MachinePath $prior $true
        if (![string]::Equals($encoding.GetString((Read-Bounded $prior 4096)),(Format-Journal $r 'Prepared'),[StringComparison]::Ordinal)) {
            throw 'Missing or inconsistent prior generation.'
        }
    }
    $expected += @(Read-Steps $folder $r)
    foreach ($p in [IO.Directory]::GetFileSystemEntries($folder)) {
        if ([IO.Path]::GetFileName($p) -cnotin $expected) { throw 'Unexpected transaction contents.' }
    }
    return $r
}

function Get-RecoveryHistory($root,$allowPending=$false) {
    $history = @()
    foreach ($path in ([IO.Directory]::GetFileSystemEntries($root) | Sort-Object)) {
        $name = [IO.Path]::GetFileName($path)
        if ($name -ceq 'transaction.lock') { continue }
        $prefix = 'tx-{0:D8}-' -f ($history.Count+1)
        if (!$name.StartsWith($prefix,[StringComparison]::Ordinal) -or $name -cnotmatch '\Atx-[0-9]{8}-[0-9a-f]{32}\z') {
            throw 'Unknown or out-of-sequence recovery resource.'
        }
        if ($history.Count -and $history[-1].state -cnotin @('RolledBack','Committed')) { throw 'Non-final pending transaction.' }
        $record = Read-Transaction $path $name.Substring($prefix.Length)
        if ($record.phase -ceq 'Returned') { throw 'Historical Returned record is unverified. Manual review required.' }
        if (!$allowPending -and $record.state -cnotin @('RolledBack','Committed')) { throw 'Interrupted transaction. Manual recovery required.' }
        if ($record.id -in $history.id) { throw 'Duplicate transaction identity.' }
        if ($history.Count) {
            $last = $history[-1]
            $expectedImage = if ($last.state -ceq 'Committed') { $last.target } else { $last.image }
            if ($record.image -cne $expectedImage) { throw 'Discontinuous recovery history.' }
        }
        $history += $record
    }
    return ,$history
}

function Get-Integrations($exe,$directory,$link) {
    $result = @{registry=$null; task=$null}
    $result.registry = Get-Registration
    if ($result.registry) {
        $values = $result.registry.values
        if ($values.InstallLocation.value -ne $directory -or $values.DisplayName.value -ne 'ThermSwitch (Dell G15 5511)' -or
            $values.UninstallString.value -ne ('"'+$directory+'\Uninstall-ThermSwitchG15.bat"')) {
            throw 'Conflicting Installed Apps entry.'
        }
    }
    if ($null -ne (Get-ObjectAttributes $link)) {
        Assert-MachinePath $link
        $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
        if ($shortcut.TargetPath -ne $exe -or $shortcut.Arguments) { throw 'Conflicting Start Menu shortcut.' }
    }
    $result.task = Get-Startup
    return $result
}

function Get-InstallKind($history,$original,$target,$registration,$otherResources) {
    $prior = $history | Where-Object { $_.state -ceq 'Committed' } | Select-Object -Last 1
    if ($original -eq '-') {
        if ($target -eq '-' -or $registration -or $otherResources -or ($prior -and $prior.operation -eq 'Install')) {
            throw 'Incomplete or conflicting installation.'
        }
        return 'Fresh'
    }
    if (!$registration) { throw 'Cannot establish ownership of existing application.' }
    if (!$prior) { return 'Legacy' }
    if ($prior.operation -ne 'Install' -or $prior.target -cne $original) { throw 'Installed image changed externally.' }
    if ($target -eq '-') { return 'Removal' }
    if ($original -ceq $target) { return 'Reinstall' }
    return 'Upgrade'
}

function Get-Inventory($directory,$link,$integration,$removing=$false) {
    $data = @{}
    $security = [ordered]@{}
    if ($null -ne (Get-ObjectAttributes $directory)) {
        Assert-MachinePath $directory
        $security.directory = [IO.Directory]::GetAccessControl($directory).GetSecurityDescriptorSddlForm('Owner,Group,Access')
        foreach ($p in [IO.Directory]::GetFileSystemEntries($directory)) {
            if (!$removing -and [IO.Path]::GetFileName($p) -notin $ownedFiles.Values) { throw 'Unexpected installation content. Left untouched.' }
        }
    }
    $paths = @{shortcut=$link}
    foreach ($name in $ownedFiles.Keys) { $paths[$name] = [IO.Path]::Combine($directory,$ownedFiles[$name]) }
    foreach ($name in $paths.Keys) {
        $p = $paths[$name]
        if ($null -eq (Get-ObjectAttributes $p)) { continue }
        Assert-MachinePath $p
        $security[$name] = [IO.File]::GetAccessControl($p).GetSecurityDescriptorSddlForm('Owner,Group,Access')
        $data[$name] = Read-Bounded $p
        if (!$data[$name].Length) { throw 'Empty installed file.' }
    }
    foreach ($key in @('registry','task')) {
        if ($integration[$key]) { $data[$key] = $encoding.GetBytes(($integration[$key] | ConvertTo-Json -Depth 8 -Compress)) }
    }
    $data.security = $encoding.GetBytes(($security | ConvertTo-Json -Compress))
    return $data
}

function New-Preparation($root,$history,$data,$target) {
    $image = if ($data.image) { Get-Digest $data.image } else { '-' }
    $kind = Get-InstallKind $history $image $target ([bool]$data.registry) ([bool]($data.icon -or $data.removal -or $data.shortcut -or $data.task))
    $id = [guid]::NewGuid().ToString('N')
    $operation = if ($target -eq '-') { 'Uninstall' } else { 'Install' }
    $record = @{id=$id; operation=$operation; kind=$kind; target=$target}
    $folder = $root + ('\tx-{0:D8}-' -f ($history.Count+1)) + $id
    if ($null -ne (Get-ObjectAttributes $folder)) { throw 'Transaction already exists.' }
    $null = [IO.Directory]::CreateDirectory($folder,(New-RecoveryPolicy))
    Assert-MachinePath $folder $true
    foreach ($key in $resourceIds) {
        $record[$key] = '-'
        if ($data.ContainsKey($key)) { $record[$key] = Save-Verified ($folder+'\'+$key) $data[$key] }
    }
    Write-Journal $folder $record
    $verified = Read-Transaction $folder $id
    return @{folder=$folder; record=$verified}
}

function Start-Preparation($root,$history,$install,$location,$autoStart) {
    $directory = $env:INSTALL_DIR
    $link = $env:START_MENU
    Assert-Parents ([IO.Path]::GetDirectoryName($directory))
    Assert-Parents ([IO.Path]::GetDirectoryName($link))
    $integration = Get-Integrations ($directory+'\ThermSwitchG15.exe') $directory $link
    $data = Get-Inventory $directory $link $integration (!$install)
    if (!$install -or $data.image) { Assert-InstalledOwnership $history $data $integration }
    $target = '-'
    if ($install) {
        $target = Get-Digest (Read-Bounded $env:STAGE_EXE)
        # Existing user data stays in place. Record metadata for ACL recovery.
        $settings = [ordered]@{schema=2;running=(Test-InstalledRunning);session=[Diagnostics.Process]::GetCurrentProcess().SessionId
            location=$location; directory=$null; config=$null; autoStart=$autoStart
            requester=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
            seed=(Get-Digest (Read-Bounded $env:BUILD_JSON 131072))}
        if ($null -ne (Get-ObjectAttributes $env:CONFIG_DIR)) {
            $attr = [IO.File]::GetAttributes($env:CONFIG_DIR)
            if ($attr -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe configuration directory.' }
            $settings.directory = [IO.Directory]::GetAccessControl($env:CONFIG_DIR).GetSecurityDescriptorSddlForm('Owner,Group,Access')
            $jsonPath = $env:CONFIG_DIR+'\apps.json'
            if ($null -ne (Get-ObjectAttributes $jsonPath)) {
                if ([IO.File]::GetAttributes($jsonPath) -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe configuration file.' }
                $settings.config = Get-Digest (Read-Bounded $jsonPath 131072)
            }
        }
    } else {
        $settings = New-RemovalSettings $data $integration
    }
    $data.security = $encoding.GetBytes((@{installed=$encoding.GetString($data.security); settings=$settings} | ConvertTo-Json -Depth 5 -Compress))
    $tx = New-Preparation $root $history $data $target
    $tx.inventory = $integration
    $tx.settings = $settings
    return $tx
}

${transaction}
${integrations}
${resume}
${removal}
`;
