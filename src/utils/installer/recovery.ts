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

function Assert-Descriptor($acl, $private, $parent) {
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
            $mask = if ($parent) { 0xD0040 } else { 0xD0156 }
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
    Assert-Descriptor $acl $private $parent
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

# Two durable generations. Returned means the existing handler returned zero
# and file postconditions passed. It is not a claim of integration rollback.
function Format-Journal($record, $phase) {
    $fields = [ordered]@{ schema=1; product='ThermSwitchG15'; id=$record.id; phase=$phase;
        operation=$record.operation; kind=$record.kind; target=$record.target }
    foreach ($key in $resourceIds) { $fields[$key] = $record.$key }
    $fields.checksum = Get-Digest ($encoding.GetBytes(($fields | ConvertTo-Json -Compress)))
    return ($fields | ConvertTo-Json -Compress)
}

function Write-Journal($folder,$record,$phase) {
    $path = $folder+'\journal.json'
    $temp = $folder+'\journal.tmp'
    $text = Format-Journal $record $phase
    $null = Save-Verified $temp ($encoding.GetBytes($text))
    if ($phase -eq 'Prepared') { [IO.File]::Move($temp,$path) }
    elseif ($phase -eq 'Returned') {
        Assert-MachinePath $path $true
        if ($encoding.GetString((Read-Bounded $path 4096)) -cne (Format-Journal $record 'Prepared')) {
            throw 'Prepared journal changed.'
        }
        [IO.File]::Replace($temp,$path,($folder+'\previous.json'))
    } else { throw 'Invalid journal transition.' }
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
        $r.kind -cnotin @('Fresh','Legacy','Upgrade','Reinstall') -or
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
    foreach ($p in [IO.Directory]::GetFileSystemEntries($folder)) {
        if ([IO.Path]::GetFileName($p) -cnotin $expected) { throw 'Unexpected transaction contents.' }
    }
    return $r
}

function Get-RecoveryHistory($root) {
    $history = @()
    foreach ($path in ([IO.Directory]::GetFileSystemEntries($root) | Sort-Object)) {
        $name = [IO.Path]::GetFileName($path)
        if ($name -ceq 'transaction.lock') { continue }
        $prefix = 'tx-{0:D8}-' -f ($history.Count+1)
        if (!$name.StartsWith($prefix,[StringComparison]::Ordinal) -or $name -cnotmatch '\Atx-[0-9]{8}-[0-9a-f]{32}\z') {
            throw 'Unknown or out-of-sequence recovery resource.'
        }
        $record = Read-Transaction $path $name.Substring($prefix.Length)
        if ($record.phase -cne 'Returned') { throw 'Interrupted transaction. Manual recovery required.' }
        if ($record.id -in $history.id) { throw 'Duplicate transaction identity.' }
        if ($history.Count) {
            $last = $history[-1]
            if ($record.image -cne $last.target) { throw 'Discontinuous recovery history.' }
        }
        $history += $record
    }
    return ,$history
}

function Get-Integrations($exe,$directory,$link) {
    $result = @{registry=$null; task=$null}
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\ThermSwitchG15')
    if ($key) {
        try {
            if ($key.GetValue('InstallLocation') -ne $directory -or $key.GetValue('DisplayName') -ne 'ThermSwitch (Dell G15 5511)' -or
                $key.GetValue('UninstallString') -ne ('"'+$directory+'\Uninstall-ThermSwitchG15.bat"') -or $key.SubKeyCount) {
                throw 'Conflicting Installed Apps entry.'
            }
            $values = @()
            foreach ($name in $key.GetValueNames()) {
                if ($name -notin @('InstallLocation','DisplayName','Publisher','DisplayVersion','DisplayIcon','UninstallString')) {
                    throw 'Unexpected uninstall registry value.'
                }
                $values += @{name=$name; type=$key.GetValueKind($name).ToString(); value=$key.GetValue($name,$null,'DoNotExpandEnvironmentNames')}
            }
            $result.registry = @{values=$values; security=$key.GetAccessControl().GetSecurityDescriptorSddlForm('Owner,Group,Access')}
        } finally { $key.Dispose() }
    }
    if ($null -ne (Get-ObjectAttributes $link)) {
        Assert-MachinePath $link
        $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
        if ($shortcut.TargetPath -ne $exe -or $shortcut.Arguments) { throw 'Conflicting Start Menu shortcut.' }
    }
    $service = New-Object -ComObject Schedule.Service
    $service.Connect()
    $task = $null
    try { $task = $service.GetFolder('\').GetTask('ThermSwitchG15') }
    catch { if ($_.Exception.GetBaseException().HResult -ne -2147024894) { throw } }
    if ($task) {
        $action = $task.Definition.Actions
        $principal = $task.Definition.Principal
        $user = [Security.Principal.WindowsIdentity]::GetCurrent()
        if ($action.Count -ne 1 -or $action.Item(1).Type -ne 0 -or $action.Item(1).Path -ne $exe -or
            $action.Item(1).Arguments -ne '--tray' -or $principal.LogonType -ne 3 -or
            $principal.UserId -notin @($user.Name,$user.User.Value)) { throw 'Conflicting login task.' }
        $result.task = @{xml=$task.Xml; security=$task.GetSecurityDescriptor(7); enabled=$task.Enabled}
    }
    return $result
}

function Get-InstallKind($history,$original,$target,$registration,$otherResources) {
    $prior = if ($history.Count) { $history[-1] }
    if ($original -eq '-') {
        if ($target -eq '-' -or $registration -or $otherResources -or ($prior -and $prior.operation -eq 'Install')) {
            throw 'Incomplete or conflicting installation.'
        }
        return 'Fresh'
    }
    if (!$registration) { throw 'Cannot establish ownership of existing application.' }
    if (!$prior) { return 'Legacy' }
    if ($prior.operation -ne 'Install' -or $prior.target -cne $original) { throw 'Installed image changed externally.' }
    if ($original -ceq $target) { return 'Reinstall' }
    return 'Upgrade'
}

function Get-Inventory($directory,$link,$integration) {
    $data = @{}
    $security = [ordered]@{}
    if ($null -ne (Get-ObjectAttributes $directory)) {
        Assert-MachinePath $directory
        $security.directory = [IO.Directory]::GetAccessControl($directory).GetSecurityDescriptorSddlForm('Owner,Group,Access')
        foreach ($p in [IO.Directory]::GetFileSystemEntries($directory)) {
            if ([IO.Path]::GetFileName($p) -notin $ownedFiles.Values) { throw 'Unexpected installation content. Left untouched.' }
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
    Write-Journal $folder $record 'Prepared'
    $verified = Read-Transaction $folder $id
    return @{folder=$folder; record=$verified}
}

function Start-Preparation($root,$history,$install,$location) {
    $directory = $env:INSTALL_DIR
    $link = $env:START_MENU
    Assert-Parents ([IO.Path]::GetDirectoryName($directory))
    Assert-Parents ([IO.Path]::GetDirectoryName($link))
    $integration = Get-Integrations ($directory+'\ThermSwitchG15.exe') $directory $link
    $data = Get-Inventory $directory $link $integration
    $target = '-'
    if ($install) {
        $target = Get-Digest (Read-Bounded $env:STAGE_EXE)
        # Existing user data stays in place. Record metadata for ACL recovery.
        $settings = [ordered]@{location=$location; directory=$null; config=$null}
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
        $data.security = $encoding.GetBytes((@{installed=$encoding.GetString($data.security); settings=$settings} | ConvertTo-Json -Depth 4 -Compress))
    }
    return New-Preparation $root $history $data $target
}

function Complete-Preparation($prepared) {
    $r = $prepared.record
    $exe = $env:INSTALL_DIR+'\ThermSwitchG15.exe'
    if ($r.operation -eq 'Install') {
        Assert-MachinePath $env:INSTALL_DIR
        Assert-MachinePath $exe
        if ((Get-Digest (Read-Bounded $exe)) -cne $r.target) { throw 'Installed image mismatch.' }
    } elseif ($null -ne (Get-ObjectAttributes $env:INSTALL_DIR)) { throw 'Removal incomplete.' }
    $null = Read-Transaction $prepared.folder $r.id
    Write-Journal $prepared.folder $r 'Returned'
    $null = Read-Transaction $prepared.folder $r.id
}
`;
