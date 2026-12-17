// Fixed resource names only. The shared engine holds the lock and executes
// from the verified snapshot even when the installed launcher is removed.
export const removal = String.raw`
$removeKeys = @('definition','shortcut') + $registrationNames + @('registration','removal','icon','image','directory')
$removeNext = @{
    Prepared='Quiescing'; Quiescing='Quiesced'; Quiesced='Stopping'; Stopping='Stopped'
    CheckingIntegrations='IntegrationsVerified'; IntegrationsVerified='Committing'; Committing='Committed'
    CheckingRollback='RestoringStartup'; RestoringStartup='StartupRestored'; StartupRestored='RolledBack'
}
$forward = 'Stopped'
$reverse = 'RollingBack'
for ($i=0; $i -lt $removeKeys.Count; $i++) {
    $key = $removeKeys[$i]
    $removeNext[$forward] = 'Removing_'+$key
    $forward = 'Removed_'+$key
    $removeNext['Removing_'+$key] = $forward
    $key = $removeKeys[-1-$i]
    $removeNext[$reverse] = 'Restoring_'+$key
    $reverse = 'Restored_'+$key
    $removeNext['Restoring_'+$key] = $reverse
}
$removeNext[$forward] = 'CheckingIntegrations'
$removeNext[$reverse] = 'CheckingRollback'

function Assert-RemovalTransition($r,$state,$digest,$evidence) {
    if ($r.phase -cne 'Prepared' -or !$removeNext.ContainsKey($r.state) -or
        $digest -cne '-' -or $evidence -cne '' -or
        ($state -cne $removeNext[$r.state] -and $state -cne 'RecoveryRequired' -and
        !($state -ceq 'RollingBack' -and !$r.steps.RollingBack))) {
        throw 'Invalid removal transition.'
    }
}

function Get-RemovalPath($key) {
    if ($key -eq 'directory') { return $env:INSTALL_DIR }
    if ($key -eq 'shortcut') { return $env:START_MENU }
    if (!$ownedFiles.Contains($key)) { throw 'Unknown removal resource.' }
    return $env:INSTALL_DIR+'\'+$ownedFiles[$key]
}

function Assert-InstalledOwnership($history,$data,$integration) {
    if (!$data.image -or !$integration.registry -or
        $integration.registry.values.Publisher.value -cne 'ThermSwitch Standalone') {
        throw 'Missing ThermSwitch registration or image.'
    }
    $last = $history | Where-Object { $_.state -ceq 'Committed' } | Select-Object -Last 1
    if ($last) {
        if ($last.operation -cne 'Install') { throw 'No current installation.' }
        foreach ($name in $ownedFiles.Keys) {
            $expected = $last.steps['Writing_'+$name].digest
            if ($expected -ceq '-') { $expected = $last.$name }
            if ($data[$name] -and (Get-Digest $data[$name]) -cne $expected) {
                throw ('Unrecognized installed file: '+$name)
            }
        }
        if ($data.shortcut -and (Get-Digest $data.shortcut) -cne $last.steps.Applying_shortcut.evidence) {
            throw 'Unrecognized installed shortcut.'
        }
        if ($integration.task) {
            Assert-Same (Get-Fingerprint (With-Enabled $integration.task $false)) $last.steps.Applied_definition.evidence definition
        }
    } else {
        # Older signed or unsigned builds have no journal. Require corroborating
        # product metadata in addition to the checked registration and safe ACLs.
        $info = [Diagnostics.FileVersionInfo]::GetVersionInfo((Get-RemovalPath image))
        if ($info.ProductName -cne 'ThermSwitch' -or $info.FileDescription -cne 'ThermSwitch') {
            throw 'Unrecognized legacy image.'
        }
        if ($data.removal) {
            $batch = [Text.Encoding]::ASCII.GetString($data.removal)
            if ($batch -notmatch 'ThermSwitchG15\.exe' -or $batch -notmatch 'AWCCWmiMethodFunction' -or
                $batch -notmatch 'Thermal_Control\(0xA001\)') { throw 'Unrecognized legacy removal entry.' }
        }
        if ($data.icon -and ($data.icon.Length -lt 22 -or [BitConverter]::ToUInt32($data.icon,0) -ne 65536 -or
            $data.icon[6] -ne 48 -or $data.icon[7] -ne 48)) { throw 'Unrecognized legacy icon.' }
    }
}

function New-RemovalSettings($data,$integration) {
    $ids = [ordered]@{}
    foreach ($key in @('directory','shortcut') + @($ownedFiles.Keys)) {
        if ($key -ne 'directory' -and !$data[$key]) { continue }
        $handle = [SetupOwnership]::Pin((Get-RemovalPath $key),$false,$false)
        try { $ids[$key] = [SetupOwnership]::Identity($handle,($key -eq 'directory')) }
        finally { $handle.Dispose() }
    }
    $keep = $false
    foreach ($p in [IO.Directory]::GetFileSystemEntries($env:INSTALL_DIR)) {
        if ([IO.Path]::GetFileName($p) -notin $ownedFiles.Values) { $keep = $true }
    }
    return [ordered]@{schema=2;location='Uninstall';requester=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        session=[Diagnostics.Process]::GetCurrentProcess().SessionId;running=(Test-InstalledRunning)
        keepDirectory=$keep;keepRegistration=[bool]$integration.registry.extra;ids=$ids}
}

function Assert-RemovalSettings($tx) {
    $s = $tx.settings
    if ($s.location -cne 'Uninstall' -or $s.keepDirectory -isnot [bool] -or $s.keepRegistration -isnot [bool] -or
        !$tx.security.directory -or $tx.record.registry -eq '-' -or $tx.record.image -eq '-') { throw 'Invalid removal inventory.' }
    foreach ($key in @('directory','shortcut') + @($ownedFiles.Keys)) {
        if ($key -ne 'directory' -and $tx.record.$key -eq '-') { continue }
        if ($s.ids.$key -cnotmatch '\A[0-9a-f]{40}\z' -or !$tx.security.$key) { throw 'Missing removal identity.' }
    }
}

function New-RemovalPlan($tx) {
    $tx.originalTask = $tx.inventory.task
    $tx.quiet = With-Enabled $tx.originalTask $false
    $before = @{definition=$tx.quiet;directory=$tx.security.directory;registration=$tx.inventory.registry.security}
    foreach ($name in $registrationNames) { $before[$name] = $tx.inventory.registry.values[$name] }
    foreach ($key in @('shortcut') + @($ownedFiles.Keys)) {
        if ($tx.record.$key -ne '-') { $before[$key]=$tx.record.$key }
    }
    $tx.plan = @{before=$before;after=@{registration=$before.registration}}
    $tx.suspending = [bool]$tx.record.steps.Quiescing
}

function Get-RemovalValue($tx,$key) {
    if ($key -eq 'directory' -or $ownedFiles.Contains($key) -or $key -eq 'shortcut') {
        $path = Get-RemovalPath $key
        if ($null -eq (Get-ObjectAttributes $path)) { return $null }
        Assert-MachinePath $path
        if ($key -eq 'directory') {
            return [IO.Directory]::GetAccessControl($path).GetSecurityDescriptorSddlForm('Owner,Group,Access')
        }
        Assert-Same ([IO.File]::GetAccessControl($path).GetSecurityDescriptorSddlForm('Owner,Group,Access')) $tx.security.$key $key
        if ($key -ne 'shortcut') { return Get-InstalledHash $path }
    }
    return Get-IntegrationValue $tx $key
}

function Get-RemovalTarget($tx,$key) {
    if (($key -eq 'directory' -and $tx.settings.keepDirectory) -or
        ($key -eq 'registration' -and $tx.settings.keepRegistration)) { return $tx.plan.before[$key] }
    return $null
}

function Remove-OwnedObject($tx,$key) {
    $path = Get-RemovalPath $key
    if ($key -eq 'directory') {
        $handle = [SetupOwnership]::Pin($path,$true,$false)
        try {
            Assert-Same ([SetupOwnership]::Identity($handle,$true)) $tx.settings.ids.directory directory
            # The kernel rejects deletion of a nonempty directory.
            [SetupOwnership]::RemoveOwned($handle)
        } finally { $handle.Dispose() }
        return
    }
    $stream = [IO.FileStream]::new($path,'Open',[Security.AccessControl.FileSystemRights]'Read,Delete','None',4096,'None')
    try {
        Assert-Same ([SetupOwnership]::Identity($stream.SafeFileHandle,$false)) $tx.settings.ids.$key $key
        if ($stream.Length -gt 16777216) { throw 'Installed resource changed.' }
        Assert-Same (Get-Digest ([IO.BinaryReader]::new($stream).ReadBytes([int]$stream.Length))) $tx.record.$key $key
        [SetupOwnership]::RemoveOwned($stream.SafeFileHandle)
    } finally { $stream.Dispose() }
}

function Set-RestoredDescriptor($acl,$expected,$key) {
    $sections = [Security.AccessControl.AccessControlSections]::Access
    $saved = [Security.AccessControl.RawSecurityDescriptor]::new($expected)
    foreach ($section in 'Owner','Group') {
        if ($acl.GetSecurityDescriptorSddlForm($section) -cne $saved.GetSddlForm($section)) {
            $sections = $sections -bor [Security.AccessControl.AccessControlSections]$section
        }
    }
    $acl.SetSecurityDescriptorSddlForm($expected,$sections)
    Assert-Descriptor $acl $false $false ($key -eq 'shortcut')
}

function Restore-FileSecurity($tx,$key,$path) {
    $expected = $tx.security.$key
    $acl = [IO.File]::GetAccessControl($path)
    if ($acl.GetSecurityDescriptorSddlForm('Owner,Group,Access') -ceq $expected) { return }
    Set-RestoredDescriptor $acl $expected $key
    [IO.File]::SetAccessControl($path,$acl)
    Assert-Same ([IO.File]::GetAccessControl($path).GetSecurityDescriptorSddlForm('Owner,Group,Access')) $expected $key
}

function Restore-RemovalObject($tx,$key) {
    if ($key -eq 'directory') {
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $acl.SetSecurityDescriptorSddlForm($tx.security.directory)
        Assert-Descriptor $acl $false $false
        # Inherited ACEs are supplied by the parent. Passing them again at
        # creation can turn them into explicit permissions.
        if (!$acl.AreAccessRulesProtected -and !$acl.GetAccessRules($true,$false,[Security.Principal.SecurityIdentifier]).Count) {
            $null = [IO.Directory]::CreateDirectory($env:INSTALL_DIR)
        } else {
            $null = [IO.Directory]::CreateDirectory($env:INSTALL_DIR,$acl)
        }
    } elseif ($ownedFiles.Contains($key)) {
        Publish-File $tx $key ($tx.folder+'\'+$key) '-' $tx.record.$key
    } else {
        Set-IntegrationValue $tx $key $tx.plan.before[$key] $null
    }
}

function Assert-RemovalPostconditions($tx) {
    foreach ($key in $removeKeys) {
        Assert-Same (Get-RemovalValue $tx $key) (Get-RemovalTarget $tx $key) $key
    }
    $saved = Read-Transaction $tx.folder $tx.record.id
    Assert-Same $saved.chain $tx.record.chain journal
}

function Undo-Removal($tx) {
    $steps = $tx.record.steps
    $tx.undoing = $true
    Set-Step $tx RollingBack
    for ($i=$removeKeys.Count-1; $i -ge 0; $i--) {
        $key = $removeKeys[$i]
        if ($steps['Restored_'+$key]) { continue }
        $prior = $tx.plan.before[$key]
        Set-Step $tx ('Restoring_'+$key)
        if ($steps['Removing_'+$key]) {
            $now = Get-RemovalValue $tx $key
            if (!(Test-Same $now $prior)) {
                Assert-Same $now (Get-RemovalTarget $tx $key) $key
                if ($key -in $registrationNames) { Assert-RegistrationBoundary $tx.plan $key $now }
                Restore-RemovalObject $tx $key
            }
            Assert-Same (Get-RemovalValue $tx $key) $prior $key
        }
        Set-Step $tx ('Restored_'+$key)
    }
    Set-Step $tx CheckingRollback
    Assert-InstalledFiles $tx $true
    $null = Read-Transaction $tx.folder $tx.record.id
    Restore-Startup $tx
}

function Resume-Removal($tx) {
    New-RemovalPlan $tx
    if ($tx.record.state -ceq 'Committed') {
        Assert-RemovalPostconditions $tx
        return 'Committed'
    }
    Undo-Removal $tx
    if ($tx.restartWarning) { return 'RolledBackRestartWarning' }
    return 'RolledBack'
}

function Request-RemovalReset {
    $wmi = Get-WmiObject -Namespace root\wmi -Class AWCCWmiMethodFunction -ErrorAction Stop | Select-Object -First 1
    if (!$wmi) { return $false }
    $ok = $true
    try { $null = $wmi.SetGMode(0) } catch { $ok = $false }
    Start-Sleep -Milliseconds 50
    try { $result = $wmi.Thermal_Control(0xA001) } catch { $result = $null }
    if ($result.argr -ne 0) { $result = $wmi.Thermal_Control(0x9701) }
    return ($ok -and $result.argr -eq 0)
}

function Invoke-Removal($tx) {
    $saved = Read-Transaction $tx.folder $tx.record.id
    if ($saved.operation -cne 'Uninstall' -or $saved.state -cne 'Prepared') { throw 'Invalid removal preparation.' }
    $tx.record = $saved
    Read-OriginalInventory $tx
    New-RemovalPlan $tx
    try {
        Set-Step $tx Quiescing
        Suspend-Startup $tx
        Set-Step $tx Quiesced
        Set-Step $tx Stopping
        Stop-InstalledImage $tx
        Assert-StartupIdle $tx
        Set-Step $tx Stopped
        foreach ($key in $removeKeys) {
            $prior = $tx.plan.before[$key]
            $target = Get-RemovalTarget $tx $key
            Assert-Same (Get-RemovalValue $tx $key) $prior $key
            Set-Step $tx ('Removing_'+$key)
            if (!(Test-Same $prior $target)) {
                if ($key -in $registrationNames) { Assert-RegistrationBoundary $tx.plan $key $prior }
                if ($ownedFiles.Contains($key) -or $key -in @('directory','shortcut')) { Remove-OwnedObject $tx $key }
                else { Set-IntegrationValue $tx $key $null $prior }
            }
            Assert-Same (Get-RemovalValue $tx $key) $target $key
            Set-Step $tx ('Removed_'+$key)
        }
        Set-Step $tx CheckingIntegrations
        Set-Step $tx IntegrationsVerified
        Set-Step $tx Committing
        Set-Step $tx Committed
    } catch {
        $failure = $_
        if ($tx.commitAttempted) { throw 'Removal commit uncertain. Preserve recovery evidence.' }
        try { Undo-Removal $tx }
        catch {
            Set-Step $tx RecoveryRequired
            throw ('Removal rollback failed. Preserve recovery evidence. '+$_.Exception.Message)
        }
        Write-Warning ('Removal failed. Verified rollback. '+$failure.Exception.Message)
        return 5
    }
    # Best effort only, outside the file transaction. Never replay on recovery.
    try { $requested = Request-RemovalReset } catch { $requested = $false }
    Write-Host 'Removal committed. Firmware state has not been verified.'
    if (!$requested) { Write-Warning 'Firmware reset request incomplete.'; return 8 }
    return 0
}
`;
