// Windows PowerShell 5.1. All destinations are engine constants or known folders.
// The launch verifier requires the elevated SID to equal the requesting SID.
export const integrations = String.raw`
$uninstallParent = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
$productKey = 'ThermSwitchG15'

function Assert-Same($actual,$expected,$key) {
    if (!(Test-Same $actual $expected)) { throw ('Unexpected integration state: '+$key) }
}

function Assert-RegistrationAcl($acl) {
    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    $rules = $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if ($owner -notin $trustedOwners -or !$rules.Count) { throw 'Untrusted Installed Apps key.' }
    foreach ($rule in $rules) {
        if ($rule.AccessControlType -ne 'Allow' -or $rule.IdentityReference.Value -in $trustedOwners -or
            ($rule.PropagationFlags -band 2)) { continue }
        # Legacy Uninstall child only. Never trust this SID as an owner or
        # accept explicit grants, extra rights or a protected imitation.
        if (!$acl.AreAccessRulesProtected -and $rule.IsInherited -and
            $rule.IdentityReference.Value -eq 'S-1-5-13' -and [int]$rule.RegistryRights -eq 0x3001f -and
            !$rule.InheritanceFlags -and !$rule.PropagationFlags) { continue }
        if ([int]$rule.RegistryRights -band 0xD0006) { throw 'Writable Installed Apps key.' }
    }
}

function New-RegistrationPolicy($original) {
    $acl = [Security.AccessControl.RegistrySecurity]::new()
    $sddl = if ($original) { $original } else { 'O:BAD:P(A;;KA;;;SY)(A;;KA;;;BA)(A;;KR;;;BU)' }
    $acl.SetSecurityDescriptorSddlForm($sddl)
    Assert-RegistrationAcl $acl
    return $acl
}

function Get-Registration {
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($uninstallParent+'\'+$productKey)
    if (!$key) { return $null }
    try {
        $acl = $key.GetAccessControl()
        if ($key.SubKeyCount) { throw 'Untrusted Installed Apps key.' }
        Assert-RegistrationAcl $acl
        $values = [ordered]@{}
        foreach ($name in $registrationNames) {
            if ($name -notin $key.GetValueNames()) { continue }
            $type = $key.GetValueKind($name).ToString()
            if ($type -notin @('String','ExpandString','Binary','DWord','QWord','MultiString')) {
                throw 'Unsupported registration value type.'
            }
            $values[$name] = [ordered]@{type=$type;value=$key.GetValue($name,$null,'DoNotExpandEnvironmentNames')}
        }
        return [ordered]@{values=$values; extra=($key.ValueCount -gt $values.Count); security=$acl.GetSecurityDescriptorSddlForm('Owner,Group,Access')}
    } finally { $key.Dispose() }
}

function Set-RegistrationValue($name,$entry) {
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($uninstallParent+'\'+$productKey,$true)
    try {
        if (!$entry) { $key.DeleteValue($name,$true) }
        else { $key.SetValue($name,$entry.value,[Microsoft.Win32.RegistryValueKind]$entry.type) }
        $key.Flush()
    } finally { $key.Dispose() }
}

function Assert-RegistrationBoundary($plan,$key,$current) {
    # Both directions visit the same boundary. Earlier values have the new
    # data, later values still have (or have regained) the original data.
    $registration = Get-Registration
    Assert-Same $registration.security $plan.after.registration registration
    $expected = $plan.after
    foreach ($name in $registrationNames) {
        if ($name -eq $key) {
            Assert-Same $registration.values[$name] $current $name
            $expected = $plan.before
        } else {
            Assert-Same $registration.values[$name] $expected[$name] $name
        }
    }
}

function Get-Scheduler {
    $service = New-Object -ComObject Schedule.Service
    $service.Connect()
    return $service
}

function Assert-TaskIdentity($definition,$user) {
    $action = $definition.Actions
    $principal = $definition.Principal
    $trigger = $definition.Triggers
    if ($principal.LogonType -ne 3 -or $principal.UserId -notin @($user.Name,$user.User.Value) -or
        $principal.GroupId -or $action.Count -ne 1 -or $action.Item(1).Type -ne 0 -or
        $action.Item(1).Path -ne ($env:INSTALL_DIR+'\'+$ownedFiles.image) -or $action.Item(1).Arguments -cne '--tray' -or
        $trigger.Count -ne 1 -or $trigger.Item(1).Type -ne 9 -or
        ($trigger.Item(1).UserId -and $trigger.Item(1).UserId -notin @($user.Name,$user.User.Value))) {
        throw 'Unsupported task principal, trigger or action. Interactive requester required.'
    }
}

function Get-Startup {
    $service = Get-Scheduler
    try { $task = $service.GetFolder('\').GetTask($productKey) }
    catch { if ($_.Exception.GetBaseException().HResult -eq -2147024894) { return $null }; throw }
    $definition = $task.Definition
    $user = [Security.Principal.WindowsIdentity]::GetCurrent()
    Assert-TaskIdentity $definition $user
    $security = $task.GetSecurityDescriptor(7)
    $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($security)
    $owners = $trustedOwners + $user.User.Value
    if ($descriptor.Owner.Value -notin $owners -or !$descriptor.DiscretionaryAcl.Count) { throw 'Untrusted task owner.' }
    foreach ($ace in $descriptor.DiscretionaryAcl) {
        if ($ace.AceQualifier -eq 'AccessAllowed' -and $ace.SecurityIdentifier.Value -notin $owners -and
            ($ace.AccessMask -band 0x500D0156)) { throw 'Untrusted task write access.' }
    }
    $s = $definition.Settings
    $trigger = $definition.Triggers.Item(1)
    $ok = $definition.Principal.RunLevel -eq 1 -and $trigger.Enabled -and
        $trigger.UserId -in @($user.Name,$user.User.Value) -and !$s.DisallowStartIfOnBatteries -and
        !$s.StopIfGoingOnBatteries -and $s.ExecutionTimeLimit -eq 'PT0S' -and $s.MultipleInstances -eq 2
    # Normalize only Enabled on the detached definition. Compare it separately.
    $s.Enabled = $false
    return [ordered]@{xml=$definition.XmlText;security=$security;enabled=[bool]$task.Enabled;compliant=$ok}
}

function With-Enabled($task,$enabled) {
    if (!$task) { return $null }
    return [ordered]@{xml=$task.xml;security=$task.security;enabled=$enabled;compliant=$task.compliant}
}

function Set-StartupDefinition($entry,$exists) {
    $service = Get-Scheduler
    $root = $service.GetFolder('\')
    if (!$entry) { $root.DeleteTask($productKey,0); return }
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $definition = $service.NewTask(0)
    if ($entry.xml) {
        $definition.XmlText = $entry.xml
        Assert-TaskIdentity $definition ([Security.Principal.WindowsIdentity]::GetCurrent())
        $sid = $definition.Principal.UserId
    } else {
        $definition.RegistrationInfo.Source = $entry.tag
        $definition.Principal.UserId = $sid
        $definition.Principal.LogonType = 3
        $definition.Principal.RunLevel = 1
        $trigger = $definition.Triggers.Create(9)
        $trigger.UserId = $sid
        $trigger.Enabled = $true
        $action = $definition.Actions.Create(0)
        $action.Path = $env:INSTALL_DIR+'\'+$ownedFiles.image
        $action.Arguments = '--tray'
        $definition.Settings.DisallowStartIfOnBatteries = $false
        $definition.Settings.StopIfGoingOnBatteries = $false
        $definition.Settings.ExecutionTimeLimit = 'PT0S'
        $definition.Settings.MultipleInstances = 2
    }
    $definition.Settings.Enabled = $false
    # CREATE or UPDATE only, never upsert. Suppress registration triggers.
    $flags = if ($exists) { 36 } else { 34 }
    if ($entry.security) { $flags = $flags -bor 16 }
    $null = $root.RegisterTaskDefinition($productKey,$definition,$flags,$sid,$null,3,$entry.security)
}

function Test-StartupBusy {
    $task = (Get-Scheduler).GetFolder('\').GetTask($productKey)
    return ($task.Enabled -or $task.State -in @(0,2,4) -or $task.GetInstances(0).Count -ne 0)
}

function Assert-StartupIdle($tx) {
    Assert-Same (Get-IntegrationValue $tx activation) $tx.quiet activation
    if (!$tx.quiet) { return }
    for ($i=0; $i -lt 20; $i++) {
        if (!(Test-StartupBusy)) { return }
        Start-Sleep -Milliseconds 100
    }
    throw 'Startup task did not become idle.'
}

function Get-InstallPolicy($directory) {
    if ($directory) {
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $acl.SetSecurityDescriptorSddlForm('D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)')
    } else {
        $acl = [Security.AccessControl.FileSecurity]::new()
        $acl.SetSecurityDescriptorSddlForm('D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;0x1200a9;;;BU)')
    }
    return $acl.GetSecurityDescriptorSddlForm('Access')
}

function Get-AclPath($key) {
    if ($key -eq 'acl_directory') { return $env:INSTALL_DIR }
    return $env:INSTALL_DIR+'\'+$ownedFiles[$key.Substring(4)]
}

function Set-InstallAcl($key,$sddl) {
    $path = Get-AclPath $key
    Assert-MachinePath $path
    if ($key -eq 'acl_directory') {
        foreach ($p in [IO.Directory]::GetFileSystemEntries($path)) {
            if ([IO.Path]::GetFileName($p) -notin $ownedFiles.Values) { throw 'Unexpected child before ACL change.' }
            Assert-MachinePath $p
        }
        $acl = [IO.Directory]::GetAccessControl($path)
        $acl.SetSecurityDescriptorSddlForm($sddl,'Access')
        Assert-Descriptor $acl $false $false
        [IO.Directory]::SetAccessControl($path,$acl)
    } else {
        $acl = [IO.File]::GetAccessControl($path)
        $acl.SetSecurityDescriptorSddlForm($sddl,'Access')
        Assert-Descriptor $acl $false $false
        [IO.File]::SetAccessControl($path,$acl)
    }
}

function New-ShortcutSource($tx) {
    $tx.linkSource = [IO.Path]::Combine([IO.Path]::GetDirectoryName($env:STAGE_EXE),'ThermSwitch.lnk')
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($tx.linkSource)
    $shortcut.TargetPath = $env:INSTALL_DIR+'\'+$ownedFiles.image
    $shortcut.WorkingDirectory = $env:INSTALL_DIR
    $shortcut.IconLocation = $shortcut.TargetPath+',0'
    $shortcut.Save()
    Assert-MachinePath $tx.linkSource $true
    return Get-Digest (Read-Bounded $tx.linkSource)
}

function New-ShortcutStream($temp,$rights) {
    $acl = [Security.AccessControl.FileSecurity]::new()
    $acl.SetSecurityDescriptorSddlForm('O:BA'+(Get-InstallPolicy $false))
    return [IO.FileStream]::new($temp,'CreateNew',$rights,'Read',4096,'None',$acl)
}

function Set-Shortcut($tx,$digest,$before) {
    $path = $env:START_MENU
    if (!$digest) {
        $file = [IO.FileStream]::new($path,'Open',[Security.AccessControl.FileSystemRights]'Read,Delete','None',4096,'None')
        try {
            $null = [SetupOwnership]::Identity($file.SafeFileHandle,$false)
            if ($file.Length -gt 16777216) { throw 'Unexpected shortcut size.' }
            Assert-Same (Get-Digest ([IO.BinaryReader]::new($file).ReadBytes([int]$file.Length))) $before shortcut
            [SetupOwnership]::RemoveOwned($file.SafeFileHandle)
        } finally { $file.Dispose() }
        return
    }
    $source = if ($tx.undoing) { $tx.folder+'\shortcut' } else { $tx.linkSource }
    Assert-MachinePath $source $true
    $bytes = Read-Bounded $source
    if ((Get-Digest $bytes) -cne $digest) { throw 'Shortcut source changed.' }
    $temp = $path+'.'+$tx.record.id+'.'+[guid]::NewGuid().ToString('N')+'.tmp'
    $rights = [Security.AccessControl.FileSystemRights]'Read,Write,Delete'
    $stream = if ($tx.undoing) { [IO.FileStream]::new($temp,'CreateNew',$rights,'Read',4096,'None') }
              else { New-ShortcutStream $temp $rights }
    try {
        $stream.Write($bytes,0,$bytes.Length)
        $stream.Flush($true)
        if ($tx.undoing) { Restore-FileSecurity $tx shortcut $temp }
        else { Assert-MachinePath $temp }
        # DELETE_CHILD on the parent can override a protected link DACL.
        # Keep the source open without delete sharing and publish by handle.
        Assert-Same (Get-IntegrationValue $tx shortcut) $before shortcut
        [SetupOwnership]::PublishFile($stream.SafeFileHandle,$path,[bool]$before)
    } catch {
        [SetupOwnership]::RemoveOwned($stream.SafeFileHandle)
        throw
    } finally { $stream.Dispose() }
}

function Protect-ConfigPath($tx,$path) {
    $parent = [IO.Path]::GetDirectoryName($path)
    if (!$parent) { return }
    Protect-ConfigPath $tx $parent
    $pin = [SetupOwnership]::Pin($path,$false,$false)
    $tx.pins += $pin
    [SetupOwnership]::AssertSameDirectory($pin,$pin)
}

function Set-ConfigDirectory($tx,$create) {
    if (!$create) {
        if (!$tx.newDirectory) { throw 'No directory ownership proof.' }
        $tx.newDirectory.Dispose()
        $delete = [SetupOwnership]::Pin($env:CONFIG_DIR,$true,$false)
        try {
            Assert-Same ([SetupOwnership]::Identity($delete,$true)) $tx.record.steps.Owned_configDirectory.evidence configDirectory
            [SetupOwnership]::RemoveOwned($delete)
        } finally { $delete.Dispose() }
        return
    }
    $temp = $env:CONFIG_DIR+'.'+$tx.record.id
    if ($null -ne (Get-ObjectAttributes $temp)) { throw 'Directory collision.' }
    if ($tx.settings.location -eq 'CommonApplicationData') {
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $acl.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FR;;;BU)')
        $null = [IO.Directory]::CreateDirectory($temp,$acl)
    } else { $null = [IO.Directory]::CreateDirectory($temp) }
    $original = [SetupOwnership]::Pin($temp,$false,$true)
    try {
        Set-Step $tx Owned_configDirectory '-' ([SetupOwnership]::Identity($original,$true))
        [IO.Directory]::Move($temp,$env:CONFIG_DIR)
        $pin = [SetupOwnership]::Pin($env:CONFIG_DIR,$false,$false)
        $tx.pins += $pin
        [SetupOwnership]::AssertSameDirectory($original,$pin)
        $tx.newDirectory = $pin
    } finally { $original.Dispose() }
}

function Set-ConfigSeed($tx,$digest) {
    if ($tx.settings.config) { throw 'Existing configuration is immutable during setup.' }
    if (!$digest) {
        if (!$tx.seed) { throw 'No configuration ownership proof.' }
        [SetupOwnership]::RemoveOwned($tx.seed.SafeFileHandle)
        $tx.seed.Dispose()
        $tx.seed=$null
        return
    }
    $bytes = Read-Bounded $env:BUILD_JSON 131072
    if ((Get-Digest $bytes) -cne $digest) { throw 'Seed changed.' }
    $rights = [Security.AccessControl.FileSystemRights]'Read,Write,Delete'
    $temp = $env:CONFIG_DIR+'\seed-'+$tx.record.id+'.tmp'
    $stream = [IO.FileStream]::new($temp,'CreateNew',$rights,'Read',4096,'None')
    try {
        $stream.Write($bytes,0,$bytes.Length)
        $stream.Flush($true)
        $identity = [SetupOwnership]::Identity($stream.SafeFileHandle,$false)
        Set-Step $tx Owned_config '-' $identity
        [SetupOwnership]::PublishSeed($stream.SafeFileHandle,($env:CONFIG_DIR+'\apps.json'))
        $tx.seed = $stream
    } catch {
        try { [SetupOwnership]::RemoveOwned($stream.SafeFileHandle) } finally { $stream.Dispose() }
        throw
    }
}

function Get-IntegrationValue($tx,$key) {
    if ($key -in @('definition','activation')) { return Get-Startup }
    if ($key -eq 'registration' -or $key -in $registrationNames) {
        $registration = Get-Registration
        if ($key -eq 'registration') { return $registration.security }
        if (!$registration) { return $null }
        return $registration.values[$key]
    }
    if ($key -eq 'shortcut') {
        if ($null -eq (Get-ObjectAttributes $env:START_MENU)) { return $null }
        Assert-MachinePath $env:START_MENU
        $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:START_MENU)
        if ($link.TargetPath -ne ($env:INSTALL_DIR+'\'+$ownedFiles.image) -or $link.Arguments) { throw 'Foreign shortcut.' }
        return Get-Digest (Read-Bounded $env:START_MENU)
    }
    if ($key -eq 'configDirectory') {
        if ($null -eq (Get-ObjectAttributes $env:CONFIG_DIR)) { return $null }
        if ([IO.File]::GetAttributes($env:CONFIG_DIR) -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected config.' }
        if ($tx.settings.location -eq 'CommonApplicationData') { Assert-MachinePath $env:CONFIG_DIR }
        return [IO.Directory]::GetAccessControl($env:CONFIG_DIR).GetSecurityDescriptorSddlForm('Owner,Group,Access')
    }
    if ($key -eq 'config') {
        $path = $env:CONFIG_DIR+'\apps.json'
        $attr = Get-ObjectAttributes $path
        if ($null -eq $attr) { return $null }
        if ($attr -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected configuration file.' }
        if ($tx.settings.location -eq 'CommonApplicationData') { Assert-MachinePath $path }
        if (!$tx.seed) { return Get-Digest (Read-Bounded $path 131072) }
        # Reopen for independent readback while retaining the exclusive writer/delete handle.
        $stream = [IO.File]::Open($path,'Open','Read','ReadWrite,Delete')
        try {
            if ($stream.Length -gt 131072) { throw 'Seed too large.' }
            return Get-Digest ([IO.BinaryReader]::new($stream).ReadBytes([int]$stream.Length))
        } finally { $stream.Dispose() }
    }
    $path = Get-AclPath $key
    if ($null -eq (Get-ObjectAttributes $path)) { return $null }
    Assert-MachinePath $path
    if ($key -eq 'acl_directory') { $acl = [IO.Directory]::GetAccessControl($path) }
    else { $acl = [IO.File]::GetAccessControl($path) }
    return $acl.GetSecurityDescriptorSddlForm('Access')
}

function Set-IntegrationValue($tx,$key,$value,$before) {
    if ($key -in $registrationNames) { Set-RegistrationValue $key $value; return }
    switch ($key) {
        'activation' {
            $task = (Get-Scheduler).GetFolder('\').GetTask($productKey)
            $task.Enabled = $value.enabled
        }
        'definition' { Set-StartupDefinition $value ([bool]$before) }
        'shortcut' { Set-Shortcut $tx $value $before }
        'config' { Set-ConfigSeed $tx $value }
        'configDirectory' { Set-ConfigDirectory $tx ([bool]$value) }
        'registration' {
            $parent = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($uninstallParent,$true)
            try {
                if ($value) {
                    $original = if ($tx.undoing) { $value }
                    $acl = New-RegistrationPolicy $original
                    [SetupOwnership]::CreateRegistration($parent.Handle,$acl.GetSecurityDescriptorBinaryForm())
                }
                else {
                    $child = $parent.OpenSubKey($productKey)
                    try {
                        if ($child.ValueCount -or $child.SubKeyCount) { throw 'Registration contains unrelated data.' }
                    } finally { $child.Dispose() }
                    $parent.DeleteSubKey($productKey,$true)
                }
            } finally { $parent.Dispose() }
        }
        default { Set-InstallAcl $key $value }
    }
}

function New-IntegrationPlan($tx,$autoStart) {
    if ($tx.settings.requester -cne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -or
        $autoStart -isnot [bool] -or $autoStart -ne $tx.settings.autoStart) { throw 'Requester or startup policy mismatch.' }
    $tx.pins = @()
    $tx.plan = @{autoStart=$autoStart; before=@{}; after=@{}; changed=@{}; attempted=@{}}
    $before = $tx.plan.before
    $after = $tx.plan.after
    $tx.originalTask = $tx.inventory.task
    $tx.quiet = With-Enabled $tx.originalTask $false
    $before.definition = $tx.quiet
    $before.registration = $tx.inventory.registry.security
    $before.configDirectory = $tx.settings.directory
    $before.config = $tx.settings.config
    if ($tx.record.shortcut -ne '-') { $before.shortcut = $tx.record.shortcut }
    $exe = $env:INSTALL_DIR+'\'+$ownedFiles.image
    $fields = @{
        DisplayName='ThermSwitch (Dell G15 5511)'; Publisher='ThermSwitch Standalone'
        DisplayVersion='1.5.0'; DisplayIcon=($exe+',0'); InstallLocation=$env:INSTALL_DIR
        UninstallString=('"'+$env:INSTALL_DIR+'\'+$ownedFiles.removal+'"')
    }
    foreach ($name in $registrationNames) {
        if ($tx.inventory.registry) { $before[$name] = $tx.inventory.registry.values[$name] }
        $after[$name] = [ordered]@{type='String';value=$fields[$name]}
    }
    if (!$tx.recovering) { $after.shortcut = New-ShortcutSource $tx }
    $after.config = if ($before.config) { $before.config } else { $tx.settings.seed }
    $after.configDirectory = if ($before.configDirectory) { $before.configDirectory } else { 'Create' }
    $after.registration = if ($before.registration) { $before.registration } else { 'Create' }
    if ($autoStart) {
        $after.definition = if ($tx.quiet.compliant) { $tx.quiet } else { @{create=$true;security=$tx.quiet.security;tag=('ThermSwitch-'+$tx.record.id)} }
    }
}

function Suspend-Startup($tx) {
    $current = Get-IntegrationValue $tx activation
    Assert-Same $current $tx.originalTask activation
    if ($current.enabled) {
        $tx.suspending = $true
        Set-IntegrationValue $tx activation $tx.quiet $current
    }
    Assert-Same (Get-IntegrationValue $tx activation) $tx.quiet activation
}

function Restore-Startup($tx) {
    Set-Step $tx RestoringStartup
    if ($tx.plan) {
        # Compare against the preparation inventory, independently of which
        # adapter calls reported success or how far the transaction got.
        $checks = @('shortcut','registration')+$registrationNames
        if ($tx.record.operation -eq 'Install') { $checks += @('configDirectory','config') }
        foreach ($name in $checks) {
            Assert-Same (Get-IntegrationValue $tx $name) $tx.plan.before[$name] $name
        }
        if ($tx.security.directory) {
            Assert-Same ([IO.Directory]::GetAccessControl($env:INSTALL_DIR).GetSecurityDescriptorSddlForm('Owner,Group,Access')) $tx.security.directory directory
        }
        if ($tx.security.shortcut) {
            Assert-Same ([IO.File]::GetAccessControl($env:START_MENU).GetSecurityDescriptorSddlForm('Owner,Group,Access')) $tx.security.shortcut shortcut
        }
        $now = Get-IntegrationValue $tx activation
        if ($tx.suspending -and $tx.originalTask.enabled -and !$now.enabled) {
            Assert-Same $now $tx.quiet activation
            Set-IntegrationValue $tx activation $tx.originalTask $now
        }
        Assert-Same (Get-IntegrationValue $tx activation) $tx.originalTask activation
    }
    Set-Step $tx StartupRestored
    Set-Step $tx RolledBack
    if ($tx.plan) { Restore-RunningState $tx }
}

function Test-Same($a,$b) {
    return [string]::Equals((ConvertTo-Json -InputObject $a -Depth 10 -Compress),
        (ConvertTo-Json -InputObject $b -Depth 10 -Compress),[StringComparison]::Ordinal)
}

function Apply-Integration($tx,$key) {
    $plan = $tx.plan
    $current = Get-IntegrationValue $tx $key
    if ($key -clike 'acl_*') {
        # Replaced files inherit a safe DACL or retain the old DACL. Capture
        # the pre-hardening state so the directory can be restored first.
        $plan.before[$key] = $current
        if ($current) { $plan.after[$key] = Get-InstallPolicy ($key -eq 'acl_directory') }
    }
    if ($key -eq 'activation') {
        $plan.before.activation = $plan.after.definition
        $plan.after.activation = With-Enabled $plan.after.definition $true
    }
    $before = $plan.before[$key]
    $desired = $plan.after[$key]
    $evidence = ''
    if ($key -clike 'acl_*') { $evidence = [string]$current }
    if ($key -eq 'shortcut') { $evidence = $desired }
    Set-Step $tx ('Applying_'+$key) '-' $evidence
    $plan.attempted[$key] = $true
    Assert-Same $current $before $key
    if (Test-Same $before $desired) { return }
    if ($key -in $registrationNames) { Assert-RegistrationBoundary $plan $key $current }
    # For existing resources either endpoint is reconcilable if a write throws.
    # For creates, require positive evidence that this operation succeeded.
    if ($null -ne $before) { $plan.changed[$key] = $true }
    Set-IntegrationValue $tx $key $desired $before
    $plan.changed[$key] = $true
    $actual = Get-IntegrationValue $tx $key
    if ($key -eq 'definition' -and $desired.create) {
        if (!$actual.compliant -or $actual.enabled -or !$actual.xml -or !$actual.security -or
            ($before -and $actual.security -cne $before.security)) { throw 'Startup definition verification failed.' }
        Set-Step $tx Owned_definition '-' (Get-Fingerprint $actual)
        $plan.after[$key] = $actual
    } elseif ($key -in @('registration','configDirectory') -and !$before) {
        if (!$actual) { throw 'Creation was not verified.' }
        if ($key -eq 'registration') { Set-Step $tx Owned_registration '-' (Get-Fingerprint $actual) }
        $plan.after[$key] = $actual
    } else { Assert-Same $actual $desired $key }
}

function Assert-Postconditions($tx) {
    if ($tx.record.operation -ceq 'Uninstall') { Assert-RemovalPostconditions $tx; return }
    if (!$tx.plan -or !$tx.integrating) { throw 'Missing integration plan.' }
    Assert-InstalledFiles $tx $false
    $after = $tx.plan.after
    if (!$after.acl_directory -or !$after.acl_image -or !$after.acl_removal -or !$after.configDirectory -or
        !$after.config -or !$after.registration -or !$after.shortcut -or
        ($tx.plan.autoStart -and (!$after.activation.compliant -or
            (!$after.activation.enabled -and $tx.record.state -cne 'Committed'))) -or
        (!$tx.plan.autoStart -and $after.activation)) { throw 'Incomplete integration evidence.' }
    foreach ($key in $integrationKeys) {
        if ($key -eq 'definition') { continue } # activation includes the full registered definition
        if ($key -in $registrationNames -and !$after[$key]) { throw 'Incomplete registry evidence.' }
        Assert-Same (Get-IntegrationValue $tx $key) $after[$key] $key
    }
    $saved = Read-Transaction $tx.folder $tx.record.id
    Assert-Same $saved.chain $tx.record.chain journal
}

function Invoke-Integrations($tx) {
    Set-Step $tx IntegrationPending
    $tx.integrating = $true
    foreach ($key in $integrationKeys) {
        Apply-Integration $tx $key
        Set-Step $tx ('Applied_'+$key) '-' (Get-Fingerprint $tx.plan.after[$key])
    }
    Set-Step $tx CheckingIntegrations
    Set-Step $tx IntegrationsVerified
    Set-Step $tx Committing
    Set-Step $tx Committed
}

function Undo-Integrations($tx) {
    Set-Step $tx UndoIntegrations
    $tx.undoing = $true
    $plan = $tx.plan
    for ($i=$integrationKeys.Count-1; $i -ge 0; $i--) {
        $key = $integrationKeys[$i]
        if ($tx.record.steps.ContainsKey('Undone_'+$key)) { continue }
        Set-Step $tx ('Undoing_'+$key)
        if ($tx.recovering -and $key -eq 'config') { Remove-StagedFile $tx config }
        if ($tx.recovering -and $key -eq 'configDirectory') { Remove-StagedDirectory $tx configDirectory $env:CONFIG_DIR }
        if ($plan.changed[$key]) {
            $now = Get-IntegrationValue $tx $key
            $prior = $plan.before[$key]
            if (!(Test-Same $now $prior)) {
                Assert-Same $now $plan.after[$key] $key
                if ($key -in $registrationNames) { Assert-RegistrationBoundary $plan $key $now }
                Set-IntegrationValue $tx $key $prior $now
            }
            Assert-Same (Get-IntegrationValue $tx $key) $prior $key
        } elseif ($plan.attempted[$key]) {
            # A failed create does not confer ownership of a concurrent arrival.
            Assert-Same (Get-IntegrationValue $tx $key) $plan.before[$key] $key
        }
        if ($key -eq 'activation' -and $plan.changed.activation) {
            # Activation may have raced a logon. Re-check and wait on the new image.
            Stop-InstalledImage @{record=@{image=$tx.record.target}}
        }
        Set-Step $tx ('Undone_'+$key)
    }
    Assert-Same (Get-IntegrationValue $tx definition) $tx.quiet definition
    foreach ($key in $plan.attempted.Keys) {
        if ($key -ne 'activation') { Assert-Same (Get-IntegrationValue $tx $key) $plan.before[$key] $key }
    }
}

function Invoke-InstallTransaction($tx,$autoStart) {
    try {
        New-IntegrationPlan $tx $autoStart
        $parent = [IO.Path]::GetDirectoryName($env:CONFIG_DIR)
        Protect-ConfigPath $tx $parent
        if ($tx.settings.directory) { Protect-ConfigPath $tx $env:CONFIG_DIR }
        Invoke-FileTransaction $tx
    } finally {
        if ($tx.seed) { $tx.seed.Dispose() }
        foreach ($pin in $tx.pins) { $pin.Dispose() }
    }
}
`;
