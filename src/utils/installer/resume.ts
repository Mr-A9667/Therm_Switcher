// Restart orchestration. Only the latest transaction may be pending. Inputs
// are data from the protected store, never stage paths or executable commands.
export const resume = String.raw`
function Get-Fingerprint($value) {
    if ($null -eq $value) { return Get-Digest ($encoding.GetBytes('null')) }
    return Get-Digest ($encoding.GetBytes((ConvertTo-Json -InputObject $value -Depth 10 -Compress)))
}

function New-OwnedDirectory($tx,$directory) {
    $temp = $directory+'.'+$tx.record.id
    if ($null -ne (Get-ObjectAttributes $temp)) { throw 'Installation directory collision.' }
    New-InstallDirectory $temp
    Assert-MachinePath $temp
    $handle = [SetupOwnership]::Pin($temp,$false,$true)
    try {
        Set-Step $tx Owned_directory '-' ([SetupOwnership]::Identity($handle,$true))
        [IO.Directory]::Move($temp,$directory)
    } finally { $handle.Dispose() }
}

function Remove-StagedDirectory($tx,$key,$destination) {
    $proof = $tx.record.steps['Owned_'+$key]
    if (!$proof -or [IO.Directory]::Exists($destination)) { return }
    $temp = $destination+'.'+$tx.record.id
    if ($null -eq (Get-ObjectAttributes $temp)) { return }
    $handle = [SetupOwnership]::Pin($temp,$true,$false)
    try {
        Assert-Same ([SetupOwnership]::Identity($handle,$true)) $proof.evidence $key
        [SetupOwnership]::RemoveOwned($handle)
    } finally { $handle.Dispose() }
}

function Remove-StagedFile($tx,$key) {
    if ($key -eq 'config') {
        $proof = $tx.record.steps.Owned_config
        $temp = $env:CONFIG_DIR+'\seed-'+$tx.record.id+'.tmp'
        $digest = $tx.settings.seed
    } else {
        $proof = $tx.record.steps['Staged_'+$key]
        $temp = $env:INSTALL_DIR+'\'+$ownedFiles[$key]+'.'+$tx.record.id+'.tmp'
        $digest = $tx.touched[$key]
    }
    if (!$proof -or $null -eq (Get-ObjectAttributes $temp)) { return }
    if ([IO.File]::GetAttributes($temp) -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected temporary file.' }
    $stream = [IO.FileStream]::new($temp,'Open',[Security.AccessControl.FileSystemRights]'Read,Delete','None',4096,'None')
    try {
        Assert-Same ([SetupOwnership]::Identity($stream.SafeFileHandle,$false)) $proof.evidence $key
        if ($stream.Length -gt 16777216) { throw 'Unexpected temporary file length.' }
        Assert-Same (Get-Digest ([IO.BinaryReader]::new($stream).ReadBytes([int]$stream.Length))) $digest $key
        [SetupOwnership]::RemoveOwned($stream.SafeFileHandle)
    } finally { $stream.Dispose() }
}

function Open-OwnedSeed($tx) {
    $path = $env:CONFIG_DIR+'\apps.json'
    if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe seed.' }
    $tx.seed = [IO.FileStream]::new($path,'Open',[Security.AccessControl.FileSystemRights]'Read,Delete','Read',4096,'None')
    Assert-Same ([SetupOwnership]::Identity($tx.seed.SafeFileHandle,$false)) $tx.record.steps.Owned_config.evidence config
    Assert-Same (Get-IntegrationValue $tx config) $tx.settings.seed config
}

function Test-InstalledRunning {
    $exe = $env:INSTALL_DIR+'\'+$ownedFiles.image
    if (![IO.File]::Exists($exe)) { return $false }
    foreach ($candidate in [Diagnostics.Process]::GetProcessesByName('ThermSwitchG15')) {
        try {
            $handle = [SetupProcess]::Open($candidate.Id)
            try {
                if ([string]::Equals((Get-ProcessImage $handle),$exe,[StringComparison]::OrdinalIgnoreCase)) {
                    [SetupProcess]::CheckRequester($handle)
                    return $true
                }
            } finally { $handle.Dispose() }
        } finally { $candidate.Dispose() }
    }
    return $false
}

function Start-RestoredImage($tx) {
    $exe = $env:INSTALL_DIR+'\'+$ownedFiles.image
    Assert-MachinePath $env:INSTALL_DIR
    if ($tx.record.image -ceq '-' -or (Get-InstalledHash $exe) -cne $tx.record.image) { throw 'Image changed.' }
    $info = [Diagnostics.ProcessStartInfo]::new($exe,'--tray')
    $info.WorkingDirectory = $env:INSTALL_DIR
    $info.UseShellExecute = $false
    $process = [Diagnostics.Process]::Start($info)
    try {
        if ($process.WaitForExit(1000) -or !(Test-InstalledRunning)) { throw 'Restart could not be confirmed.' }
    } finally { $process.Dispose() }
}

function Restore-RunningState($tx) {
    if (!$tx.settings.running -or !$tx.record.steps.Stopping) { return }
    try {
        if ($tx.settings.session -ne [Diagnostics.Process]::GetCurrentProcess().SessionId -or
            $tx.settings.requester -cne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {
            throw 'Original session is unavailable.'
        }
        if (!(Test-InstalledRunning)) { Start-RestoredImage $tx }
    } catch {
        $tx.restartWarning = $true
        Write-Warning ('Rollback verified. Restart the previous application manually. '+$_.Exception.Message)
    }
}

function Read-BackupObject($tx,$name) {
    if ($tx.record.$name -ceq '-') { return $null }
    $bytes = Read-Bounded ($tx.folder+'\'+$name)
    if ((Get-Digest $bytes) -cne $tx.record.$name) { throw 'Backup changed during recovery.' }
    return ConvertFrom-Json -InputObject ($encoding.GetString($bytes))
}

function Read-OriginalInventory($tx) {
    $metadata = Read-BackupObject $tx security
    $tx.settings = $metadata.settings
    $tx.security = ConvertFrom-Json -InputObject $metadata.installed
    $s = $tx.settings
    if ($s.schema -ne 2 -or $s.session -isnot [int] -or $s.running -isnot [bool] -or
        $s.requester -cne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {
        throw 'Incompatible preparation or requesting account.'
    }
    if ($tx.record.operation -ceq 'Uninstall') {
        Assert-RemovalSettings $tx
    } elseif ($s.location -cnotin @('CommonApplicationData','LocalApplicationData') -or
        $s.autoStart -isnot [bool] -or $s.seed -cnotmatch '\A[0-9a-f]{64}\z' -or
        ($s.config -and $s.config -cnotmatch '\A[0-9a-f]{64}\z')) {
        throw 'Invalid installation settings.'
    }
    $task = Read-BackupObject $tx task
    if ($task -and (!$task.xml -or !$task.security -or $task.enabled -isnot [bool] -or $task.compliant -isnot [bool])) {
        throw 'Invalid task inventory.'
    }
    $registry = Read-BackupObject $tx registry
    if ($registry) {
        $values = [ordered]@{}
        foreach ($field in $registry.values.PSObject.Properties) {
            if ($field.Name -cnotin $registrationNames) { throw 'Unknown registry field.' }
            $item = $field.Value
            $value = $item.value
            switch -CaseSensitive ($item.type) {
                'Binary' { $value = [byte[]]$value }
                'MultiString' { $value = [string[]]$value }
                'DWord' { $value = [int]$value }
                'QWord' { $value = [long]$value }
                'String' { $value = [string]$value }
                'ExpandString' { $value = [string]$value }
                default { throw 'Invalid registry type.' }
            }
            $values[$field.Name] = [ordered]@{type=$item.type;value=$value}
        }
        $registry = @{security=$registry.security;values=$values}
    }
    $tx.inventory = @{task=$task;registry=$registry}
}

function Resolve-RecoveryPaths($tx) {
    $env:INSTALL_DIR = [IO.Path]::Combine((Get-SetupRoot 'ProgramFiles'),'ThermSwitch')
    $env:START_MENU = [IO.Path]::Combine((Get-SetupRoot 'CommonPrograms'),'ThermSwitch.lnk')
    if ($tx.record.operation -eq 'Install') {
        $env:CONFIG_DIR = [IO.Path]::Combine((Get-SetupRoot $tx.settings.location),'ThermSwitch')
    }
    Assert-Parents ([IO.Path]::GetDirectoryName($env:INSTALL_DIR))
    Assert-Parents ([IO.Path]::GetDirectoryName($env:START_MENU))
}

function Read-FileProgress($tx) {
    $r = $tx.record
    $steps = $r.steps
    $tx.touched = @{}
    $tx.created = $false
    if ($null -ne (Get-ObjectAttributes $env:INSTALL_DIR)) {
        Assert-MachinePath $env:INSTALL_DIR
        if (!$tx.security.directory) {
            $handle = [SetupOwnership]::Pin($env:INSTALL_DIR,$false,$false)
            try { Assert-Same ([SetupOwnership]::Identity($handle,$true)) $steps.Owned_directory.evidence directory }
            finally { $handle.Dispose() }
            $tx.created = $true
        }
    } elseif ($tx.security.directory) { throw 'Original application directory missing.' }
    foreach ($key in $ownedFiles.Keys) {
        $intent = $steps['Writing_'+$key]
        $current = Get-InstalledHash ($env:INSTALL_DIR+'\'+$ownedFiles[$key])
        if ($intent -and $intent.digest -ne '-' -and $intent.digest -cne $r.$key) {
            $tx.touched[$key] = $intent.digest
        }
        if ($current -ceq $r.$key) {
            if ($steps['Verified_'+$key] -and $tx.touched[$key] -and !$steps['Restoring_'+$key]) {
                throw ('External replacement: '+$key)
            }
        } elseif ($current -cne $tx.touched[$key] -or $steps['Restored_'+$key]) {
            throw ('Conflicting application file: '+$key)
        } else {
            $handle = [SetupOwnership]::Pin(($env:INSTALL_DIR+'\'+$ownedFiles[$key]),$false,$false)
            try {
                # ReplaceFile preserves creation time from the old file. Compare
                # volume and file index for replacement, full identity for a move.
                $identity = [SetupOwnership]::Identity($handle,$false)
                $proof = $steps['Staged_'+$key].evidence
                $length = if ($r.$key -eq '-') { 40 } else { 24 }
                Assert-Same $identity.Substring(0,$length) $proof.Substring(0,$length) $key
            } finally { $handle.Dispose() }
        }
    }
}

function Open-RecoveryConfig($tx) {
    Protect-ConfigPath $tx ([IO.Path]::GetDirectoryName($env:CONFIG_DIR))
    $steps = $tx.record.steps
    if ($null -eq (Get-ObjectAttributes $env:CONFIG_DIR)) {
        if ($tx.settings.directory) { throw 'Configuration directory disappeared.' }
        return
    }
    if ($tx.settings.directory) { Protect-ConfigPath $tx $env:CONFIG_DIR }
    else {
        $pin = [SetupOwnership]::Pin($env:CONFIG_DIR,$false,$false)
        $tx.pins += $pin
        Assert-Same ([SetupOwnership]::Identity($pin,$true)) $steps.Owned_configDirectory.evidence configDirectory
        $tx.newDirectory = $pin
    }
    if ($tx.record.state -cne 'Committed' -and !$tx.settings.config -and
        $null -ne (Get-ObjectAttributes ($env:CONFIG_DIR+'\apps.json'))) {
        Open-OwnedSeed $tx
    }
}

# Reconstruct expected endpoints from fixed policy and the original backups.
# Live values only stand in for dynamic results if their recorded hash matches.
function Read-IntegrationProgress($tx) {
    $steps = $tx.record.steps
    $plan = $tx.plan
    $tx.suspending = [bool]$steps.Quiescing
    if (!$steps.IntegrationPending) { return }
    foreach ($key in $integrationKeys) {
        $intent = $steps['Applying_'+$key]
        if (!$intent) { break }
        if ($steps['Undone_'+$key]) { continue }
        $now = Get-IntegrationValue $tx $key
        if ($key -eq 'config' -and $tx.record.state -ceq 'Committed') {
            # The journal proves the original install. User saves can replace
            # apps.json afterward. Recheck today's bounded file at final readback.
            Assert-Same (Get-Fingerprint $plan.after.config) $steps.Applied_config.evidence config
            if (!$now) { throw 'Missing committed configuration.' }
            $plan.after.config = $now
            continue
        }
        if ($key -clike 'acl_*') {
            if ($intent.evidence) {
                $plan.before[$key] = $intent.evidence
                $plan.after[$key] = Get-InstallPolicy ($key -eq 'acl_directory')
            }
        } elseif ($key -eq 'shortcut') {
            $plan.after.shortcut = $intent.evidence
        } elseif ($key -eq 'activation') {
            $plan.before.activation = $plan.after.definition
            $plan.after.activation = With-Enabled $plan.after.definition $true
        }
        $prior = $plan.before[$key]
        $outcome = $steps['Applied_'+$key]
        $undo = $steps['Undoing_'+$key]
        $plan.attempted[$key] = $true
        $observed = $now
        if ($key -eq 'definition' -and $steps.Applying_activation) { $observed = With-Enabled $now $false }
        if ((Test-Same $observed $prior) -and ($undo -or !$outcome)) {
            # A crash can separate disabling the new task from waiting for
            # its process to exit. Repeat the exit check on this boundary.
            if ($key -eq 'activation' -and $undo -and $prior) { $plan.changed.activation = $true }
            $plan.after[$key] = $prior
            continue
        }
        if ($key -eq 'definition' -and $plan.after.definition.create) {
            $stamp = $steps.Owned_definition.evidence
            if (!$stamp -and $observed.compliant -and $observed.xml) {
                # Registration may have completed before the first readback.
                $xml = [xml]$observed.xml
                if ($xml.Task.RegistrationInfo.Source -cne $plan.after.definition.tag) { throw 'Unproven startup definition.' }
            } else { Assert-Same (Get-Fingerprint $observed) $stamp definition }
            $plan.after.definition = $observed
        } elseif ($key -eq 'registration' -and !$prior) {
            Assert-Same (Get-Fingerprint $now) $steps.Owned_registration.evidence registration
            $plan.after.registration = $now
        } elseif ($key -eq 'configDirectory' -and !$prior) {
            if (!$tx.newDirectory) { throw 'Unproven configuration directory.' }
            $plan.after.configDirectory = $now
        }
        $expected = $plan.after[$key]
        if ($outcome) { Assert-Same (Get-Fingerprint $expected) $outcome.evidence $key }
        if ($key -eq 'activation' -and $tx.record.state -ceq 'Committed' -and $expected) {
            # Task Manager may disable startup after commit. Only Enabled is mutable.
            Assert-Same (With-Enabled $observed $true) $expected activation
            $plan.after.activation = $observed
            continue
        }
        Assert-Same $observed $expected $key
        if (!(Test-Same $prior $expected)) { $plan.changed[$key] = $true }
    }
}

function Invoke-Recovery($root,$history) {
    if (!$history.Count) { return 'Clean' }
    $r = $history[-1]
    if ($r.state -ceq 'RolledBack') { return 'RolledBack' }
    if ($r.phase -cne 'Prepared' -or $r.state -ceq 'RecoveryRequired') {
        throw 'Manual recovery required. Evidence retained.'
    }
    $folder = $root + ('\tx-{0:D8}-' -f $history.Count) + $r.id
    $r = Read-Transaction $folder $r.id
    $tx = @{record=$r; folder=$folder; recovering=$true}
    try {
        Read-OriginalInventory $tx
        Resolve-RecoveryPaths $tx
        if ($r.operation -ceq 'Uninstall') { return Resume-Removal $tx }
        New-IntegrationPlan $tx $tx.settings.autoStart
        Read-FileProgress $tx
        Open-RecoveryConfig $tx
        Read-IntegrationProgress $tx
        $steps = $r.steps
        if ($r.state -ceq 'Committed') {
            $tx.integrating = $true
            Assert-Postconditions $tx
            return 'Committed'
        }
        if (!$steps.Protecting -or $steps.RestoringStartup) {
            Assert-InstalledFiles $tx $true
            Restore-Startup $tx
        } else {
            if ($steps.IntegrationPending -and !$steps.RollingBack) { Undo-Integrations $tx }
            Undo-FileChanges $tx
        }
        if ($tx.restartWarning) { return 'RolledBackRestartWarning' }
        return 'RolledBack'
    } catch {
        if ($r.state -ceq 'Committed') {
            Write-Warning ('Committed transaction retained. Post-installation state differs or cannot be checked. '+$_.Exception.Message)
            return 'CommittedWarning'
        }
        # Preserve the last valid intent for retry after transient failures.
        throw ('Recovery required. Evidence retained. '+$_.Exception.Message)
    } finally {
        if ($tx.seed) { $tx.seed.Dispose() }
        foreach ($pin in $tx.pins) { $pin.Dispose() }
    }
}
`;
