// Inserted into the shared Windows PowerShell 5.1 engine.
export const transaction = String.raw`
# Immutable steps extend the preparation checksum. Only fixed resource IDs
# may appear in this graph. There is no replay of journal-provided commands.
$registrationNames = @('DisplayName','Publisher','DisplayVersion','DisplayIcon','InstallLocation','UninstallString')
$integrationKeys = @('acl_image','acl_icon','acl_removal','acl_directory','configDirectory','config','shortcut','registration') +
    $registrationNames + @('definition','activation')
$nextState = @{
    Prepared='Quiescing'; Quiescing='Quiesced'; Quiesced='Stopping'; Stopping='Stopped'; Stopped='Protecting'; Protecting='Protected'
    Protected='Writing_icon'; Writing_icon='Verified_icon'; Verified_icon='Writing_removal'
    Writing_removal='Verified_removal'; Verified_removal='Writing_image'; Writing_image='Verified_image'
    Verified_image='Verifying'; Verifying='FilesVerified'; FilesVerified='IntegrationPending'
    CheckingIntegrations='IntegrationsVerified'; IntegrationsVerified='Committing'; Committing='Committed'
    RollingBack='Restoring_image'; Restoring_image='Restored_image'; Restored_image='Restoring_removal'
    Restoring_removal='Restored_removal'; Restored_removal='Restoring_icon'; Restoring_icon='Restored_icon'
    Restored_icon='CheckingRollback'; CheckingRollback='RestoringStartup'; RestoringStartup='StartupRestored'; StartupRestored='RolledBack'
}

$forward = 'IntegrationPending'
$reverse = 'UndoIntegrations'
for ($i=0; $i -lt $integrationKeys.Count; $i++) {
    $key = $integrationKeys[$i]
    $nextState[$forward] = 'Applying_'+$key
    $forward = 'Applied_'+$key
    $nextState['Applying_'+$key] = $forward
    $key = $integrationKeys[-1-$i]
    $nextState[$reverse] = 'Undoing_'+$key
    $reverse = 'Undone_'+$key
    $nextState['Undoing_'+$key] = $reverse
}
$nextState[$forward] = 'CheckingIntegrations'
$nextState[$reverse] = 'RollingBack'

# Ownership is persisted before publishing a new object. In-place changes
# retain their original identity and use the verified backup instead.
foreach ($name in 'configDirectory','config','registration','definition') {
    $nextState['Owned_'+$name] = 'Applied_'+$name
}
$nextState.Owned_directory = 'Protected'
foreach ($name in $ownedFiles.Keys) { $nextState['Staged_'+$name] = 'Verified_'+$name }
function Format-Step($r,$state,$digest,$evidence) {
    $from = $r.state
    if ($r.operation -ceq 'Uninstall') {
        Assert-RemovalTransition $r $state $digest $evidence
    } elseif ($r.phase -cne 'Prepared' -or !$nextState.ContainsKey($from) -or
        ($state -cne $nextState[$from] -and $state -cne 'RecoveryRequired' -and
        !($state -ceq 'Owned_directory' -and $from -ceq 'Protecting') -and
        !($state -cin @('Staged_image','Staged_icon','Staged_removal') -and $from -ceq ('Writing_'+$state.Substring(7))) -and
        !($state -cin @('Owned_configDirectory','Owned_config','Owned_registration','Owned_definition') -and
            $from -ceq ('Applying_'+$state.Substring(6))) -and
        !($state -ceq 'UndoIntegrations' -and ($from -cmatch '^(Applying|Applied|Owned)_' -or
            $from -cin @('IntegrationPending','CheckingIntegrations','IntegrationsVerified','Committing'))) -and
        !($state -ceq 'RestoringStartup' -and $from -cin @('Prepared','Quiescing','Quiesced','Stopping','Stopped')) -and
        !($state -ceq 'RollingBack' -and $from -cin @('Protecting','Owned_directory','Protected','Staged_image','Staged_icon','Staged_removal','Writing_icon','Verified_icon',
        'Writing_removal','Verified_removal','Writing_image','Verified_image','Verifying','FilesVerified')))) {
        throw 'Invalid transaction transition.'
    }
    if ($digest -isnot [string] -or $digest -cnotmatch '\A(-|[0-9a-f]{64})\z' -or
        ($state -ceq 'Writing_image' -and $digest -cne $r.target) -or
        ($state -ceq 'Writing_removal' -and $digest -ceq '-') -or
        ($state -cnotlike 'Writing_*' -and $digest -cne '-')) { throw 'Invalid step digest.' }
    if ($evidence -isnot [string] -or $evidence.Length -gt 65536) { throw 'Invalid step evidence.' }
    if ($state -clike 'Staged_*' -or $state -cin @('Owned_directory','Owned_configDirectory','Owned_config')) {
        if ($evidence -cnotmatch '\A[0-9a-f]{40}\z') { throw 'Missing object identity.' }
    } elseif ($state -cin @('Owned_registration','Owned_definition','Applying_shortcut') -or
              $state -clike 'Applied_*') {
        if ($evidence -cnotmatch '\A[0-9a-f]{64}\z') { throw 'Missing integration fingerprint.' }
    } elseif ($state -cnotlike 'Applying_acl_*' -and $evidence.Length) { throw 'Unexpected evidence.' }
    $step = [ordered]@{schema=2; sequence=($r.sequence+1); previous=$r.chain; state=$state; digest=$digest; evidence=$evidence}
    $step.checksum = Get-Digest ($encoding.GetBytes(($step | ConvertTo-Json -Compress)))
    return ($step | ConvertTo-Json -Compress)
}

function Accept-Step($r,$text) {
    $step = ConvertFrom-Json -InputObject $text
    if ($step.state -isnot [string] -or
        ![string]::Equals($text,(Format-Step $r $step.state $step.digest $step.evidence),[StringComparison]::Ordinal)) {
        throw 'Invalid transaction step.'
    }
    $r.steps[$step.state] = $step
    $r.state = $step.state
    $r.chain = $step.checksum
    $r.sequence++
}

function Read-Steps($folder,$r) {
    Add-Member -InputObject $r -NotePropertyMembers @{steps=@{}; sequence=0; state=$r.phase; chain=$r.checksum}
    $fragments = [IO.Directory]::GetFiles($folder,'step-*.tmp')
    while ($true) {
        $name = 'step-{0:D2}.json' -f ($r.sequence+1)
        $path = $folder+'\'+$name
        # A fully flushed but unpublished step is evidence only. In particular
        # a temporary Committed record cannot turn a pending commit into success.
        foreach ($fragment in $fragments) {
            $leaf = [IO.Path]::GetFileName($fragment)
            if ($leaf -cnotmatch ('\A'+[regex]::Escape($name)+'\.[0-9a-f]{32}\.tmp\z')) { continue }
            Assert-MachinePath $fragment $true
            try {
                $raw = $encoding.GetString((Read-Bounded $fragment 131072))
                $candidate = ConvertFrom-Json -InputObject $raw
                $canonical = Format-Step $r $candidate.state $candidate.digest $candidate.evidence
                if (![string]::Equals($raw,$canonical,[StringComparison]::Ordinal)) { throw 'Mismatch.' }
            } catch { throw 'Unexpected or corrupt transaction fragment.' }
            $leaf
        }
        if ($null -eq (Get-ObjectAttributes $path)) { break }
        Assert-MachinePath $path $true
        Accept-Step $r ($encoding.GetString((Read-Bounded $path 131072)))
        $name
    }
}

function Set-Step($tx,$state,$digest='-',$evidence='') {
    $r = $tx.record
    if ($tx.recovering -and $r.steps.ContainsKey($state)) { return }
    $text = Format-Step $r $state $digest $evidence
    if ($state -cin @('IntegrationsVerified','Committed')) { Assert-Postconditions $tx }
    $path = $tx.folder + ('\step-{0:D2}.json' -f ($r.sequence+1))
    # A failed write must not occupy the rollback writer's temporary name.
    # Only a complete, validated orphan can coexist with a later rollback.
    $temp = $path+'.'+[guid]::NewGuid().ToString('N')+'.tmp'
    $null = Save-Verified $temp ($encoding.GetBytes($text))
    if ($state -ceq 'Committed') { $tx.commitAttempted = $true }
    [IO.File]::Move($temp,$path)
    Assert-MachinePath $path $true
    if (![string]::Equals($text,$encoding.GetString((Read-Bounded $path 131072)),[StringComparison]::Ordinal)) {
        throw 'Step verification failed.'
    }
    Accept-Step $r $text
}

# A PID is only a lookup hint. Query, terminate and wait on one kernel handle.
function Initialize-ProcessApi($folder) {
    if ('SetupProcess' -as [type]) { return }
    $oldTemp = $env:TEMP
    $oldTmp = $env:TMP
    try {
        $env:TEMP = $env:TMP = $folder
        Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class SetupOwnership {
    [StructLayout(LayoutKind.Sequential)]
    private struct SecurityAttributes {
        public int length;
        public IntPtr descriptor;
        public int inherit;
    }
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode)]
    private static extern int RegCreateKeyEx(SafeRegistryHandle parent, string name, int unused,
        string cls, int options, int access, ref SecurityAttributes security, out SafeRegistryHandle result, out int disposition);
    public static void CreateRegistration(SafeRegistryHandle parent, byte[] descriptor) {
        SafeRegistryHandle key;
        int disposition;
        var pin = GCHandle.Alloc(descriptor, GCHandleType.Pinned);
        try {
            var sa = new SecurityAttributes { length = Marshal.SizeOf(typeof(SecurityAttributes)), descriptor = pin.AddrOfPinnedObject() };
            int error = RegCreateKeyEx(parent, "ThermSwitchG15", 0, null, 0, 0x20019, ref sa, out key, out disposition);
            if (error != 0) throw new Win32Exception(error);
        } finally { pin.Free(); }
        key.Dispose();
        if (disposition != 1) throw new InvalidOperationException("Registration collision.");
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern SafeFileHandle CreateFile(string path, uint access, int share, IntPtr security,
        int mode, int flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool SetFileInformationByHandle(SafeFileHandle file, int kind, ref int data, int length);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool SetFileInformationByHandle(SafeFileHandle file, int kind, byte[] data, int length);
    public static void PublishSeed(SafeFileHandle file, string destination) {
        PublishFile(file, destination, false);
    }
    public static void PublishFile(SafeFileHandle file, string destination, bool replace) {
        // FILE_RENAME_INFO: ReplaceIfExists, aligned null RootDirectory,
        // byte length and a full UTF-16 path. No pathname lookup of the source.
        var name = Encoding.Unicode.GetBytes(destination);
        int lengthOffset = 2 * IntPtr.Size;
        var data = new byte[lengthOffset + 4 + name.Length + 2];
        if (replace) data[0] = 1;
        BitConverter.GetBytes(name.Length).CopyTo(data, lengthOffset);
        name.CopyTo(data, lengthOffset + 4);
        if (!SetFileInformationByHandle(file, 3, data, data.Length)) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle file, [Out] uint[] info);
    public static SafeFileHandle Pin(string path, bool owned, bool moving) {
        return OpenPinned(path, owned ? 0x10080u : 0x80u, moving ? 7 : 3);
    }
    public static SafeFileHandle PinMenu(string path) {
        // An attributes-only open does not prevent directory renames.
        return OpenPinned(path, 0x81u, 3); // FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES
    }
    private static SafeFileHandle OpenPinned(string path, uint access, int share) {
        var h = CreateFile(path, access, share, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);
        if (h.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
        return h;
    }
    public static string Identity(SafeFileHandle handle, bool directory) {
        var info = new uint[13];
        if (!GetFileInformationByHandle(handle,info) || (info[0]&0x410)!=(directory ? 0x10 : 0)
            || (!directory && info[10]!=1)) throw new InvalidOperationException("Ambiguous file identity.");
        return String.Format("{0:x8}{1:x8}{2:x8}{3:x8}{4:x8}",info[7],info[11],info[12],info[1],info[2]);
    }
    public static void AssertSameDirectory(SafeFileHandle original, SafeFileHandle pinned) {
        var a = new uint[13];
        var b = new uint[13];
        if (!GetFileInformationByHandle(original,a) || !GetFileInformationByHandle(pinned,b) ||
            a[7]!=b[7] || a[11]!=b[11] || a[12]!=b[12] || (b[0]&0x410)!=0x10)
            throw new InvalidOperationException("Configuration directory changed.");
    }
    public static void RemoveOwned(SafeFileHandle h) {
        int remove = 1;
        if (!SetFileInformationByHandle(h, 4, ref remove, 4)) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
}

public static class SetupProcess {
    [DllImport("advapi32.dll", SetLastError=true)]
    private static extern bool OpenProcessToken(SafeWaitHandle process, uint rights, out SafeWaitHandle token);
    [DllImport("advapi32.dll", SetLastError=true)]
    private static extern bool GetTokenInformation(SafeWaitHandle token, int kind, out int session, int size, out int used);
    public static void CheckRequester(SafeWaitHandle process) {
        SafeWaitHandle token;
        if (!OpenProcessToken(process, 8, out token)) throw new Win32Exception(Marshal.GetLastWin32Error());
        using (token)
        using (var owner = new System.Security.Principal.WindowsIdentity(token.DangerousGetHandle()))
        using (var self = System.Security.Principal.WindowsIdentity.GetCurrent())
        using (var current = System.Diagnostics.Process.GetCurrentProcess()) {
            int session, used;
            if (!GetTokenInformation(token, 12, out session, 4, out used) ||
                session != current.SessionId || !owner.User.Equals(self.User))
                throw new InvalidOperationException("Different process owner or session.");
        }
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern SafeWaitHandle OpenProcess(uint rights, bool inherit, int id);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool QueryFullProcessImageName(SafeWaitHandle h, int flags, StringBuilder path, ref int count);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool TerminateProcess(SafeWaitHandle h, uint code);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern uint WaitForSingleObject(SafeWaitHandle h, uint timeout);

    public static SafeWaitHandle Open(int id) {
        var h = OpenProcess(0x1000 | 0x100000 | 1, false, id);
        if (h.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
        return h;
    }
    public static string Image(SafeWaitHandle h) {
        int count = 32768;
        var path = new StringBuilder(count);
        if (!QueryFullProcessImageName(h, 0, path, ref count))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return path.ToString();
    }
    public static void Stop(SafeWaitHandle h) {
        if (WaitForSingleObject(h, 0) == 0) return;
        if (!TerminateProcess(h, 1)) throw new Win32Exception(Marshal.GetLastWin32Error());
        if (WaitForSingleObject(h, 10000) != 0) throw new TimeoutException("Cannot confirm installed process exit.");
    }
}
'@
    } finally { $env:TEMP=$oldTemp; $env:TMP=$oldTmp }
}

function Get-ProcessImage($handle) { return [SetupProcess]::Image($handle) }
function Stop-VerifiedHandle($handle) {
    [SetupProcess]::CheckRequester($handle)
    [SetupProcess]::Stop($handle)
}

function Stop-Candidate($handle,$exe) {
    $path = Get-ProcessImage $handle
    if (!$path) { throw 'Unknown process identity.' }
    if ([string]::Equals($path,$exe,[StringComparison]::OrdinalIgnoreCase)) {
        Stop-VerifiedHandle $handle
    }
}

function Get-InstalledHash($path) {
    if ($null -eq (Get-ObjectAttributes $path)) { return '-' }
    Assert-MachinePath $path
    return Get-Digest (Read-Bounded $path)
}

function Stop-InstalledImage($tx) {
    $exe = $env:INSTALL_DIR+'\'+$ownedFiles.image
    if ((Get-InstalledHash $exe) -cne $tx.record.image) { throw 'Installed image changed.' }
    if ($tx.record.image -eq '-') { return }
    foreach ($candidate in [Diagnostics.Process]::GetProcessesByName('ThermSwitchG15')) {
        try {
            $handle = [SetupProcess]::Open($candidate.Id)
            try { Stop-Candidate $handle $exe } finally { $handle.Dispose() }
        } finally { $candidate.Dispose() }
    }
    Assert-Available $exe
    if ((Get-InstalledHash $exe) -cne $tx.record.image) { throw 'Destination changed.' }
}

function Assert-Available($exe) {
    # A new process, scanner or other open handle must not be ignored.
    for ($i=0; $i -lt 20; $i++) {
        try {
            $stream = [IO.File]::Open($exe,'Open','ReadWrite','None')
            $stream.Dispose()
            break
        } catch [IO.IOException] {
            if ($i -eq 19) { throw }
            Start-Sleep -Milliseconds 100
        }
    }
}

function New-InstallDirectory($directory) {
    $policy = [Security.AccessControl.DirectorySecurity]::new()
    $policy.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;GRGX;;;BU)')
    $null = [IO.Directory]::CreateDirectory($directory,$policy)
}

function Publish-File($tx,$key,$source,$before,$after) {
    $directory = $env:INSTALL_DIR
    Assert-MachinePath $directory
    $path = $directory+'\'+$ownedFiles[$key]
    Assert-MachinePath $source $true
    $bytes = Read-Bounded $source
    if ((Get-Digest $bytes) -cne $after) { throw 'Source verification failed.' }
    $publishing = $tx.plan -and $tx.record.state -clike 'Writing_*'
    $suffix = if ($publishing) { $tx.record.id } else { [guid]::NewGuid().ToString('N') }
    $temp = $path+'.'+$suffix+'.tmp'
    $stream = [IO.File]::Open($temp,'CreateNew','Write','None')
    try {
        try {
            Assert-MachinePath $temp
            $stream.Write($bytes,0,$bytes.Length)
            $stream.Flush($true)
            if ($publishing) { Set-Step $tx ('Staged_'+$key) '-' ([SetupOwnership]::Identity($stream.SafeFileHandle,$false)) }
        } finally { $stream.Dispose() }
        if ($tx.record.operation -eq 'Uninstall') { Restore-FileSecurity $tx $key $temp }
        if ((Get-InstalledHash $temp) -cne $after -or (Get-InstalledHash $path) -cne $before) {
            throw 'Replacement precondition failed.'
        }
        if ($before -ceq '-') {
            # A failed no-overwrite move conveys no ownership, even for identical bytes.
            [IO.File]::Move($temp,$path)
            if (!$tx.undoing) { $tx.touched[$key] = $after }
        } else {
            if ($key -eq 'image') { Assert-Available $path }
            # Replace may fail after moving the original. Retain the verified
            # backup and reconcile against both allowed hashes on rollback.
            if (!$tx.undoing) { $tx.touched[$key] = $after }
            [IO.File]::Replace($temp,$path,[Management.Automation.Language.NullString]::Value)
        }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
    if ((Get-InstalledHash $path) -cne $after) { throw 'Replacement verification failed.' }
}

function Restore-File($tx,$key) {
    $path = $env:INSTALL_DIR+'\'+$ownedFiles[$key]
    $before = $tx.record.$key
    $current = Get-InstalledHash $path
    if ($current -ceq $before) { return }
    if (!$tx.touched.ContainsKey($key) -or ($current -cne '-' -and $current -cne $tx.touched[$key])) {
        throw ('Conflicting destination: '+$key)
    }
    if ($before -ceq '-') { [IO.File]::Delete($path) }
    else { Publish-File $tx $key ($tx.folder+'\'+$key) $current $before }
    if ((Get-InstalledHash $path) -cne $before) { throw 'Restoration verification failed.' }
}

function Assert-InstalledFiles($tx,$original) {
    $directory = $env:INSTALL_DIR
    if ($null -ne (Get-ObjectAttributes $directory)) { Assert-MachinePath $directory }
    foreach ($key in $ownedFiles.Keys) {
        $expected = $tx.record.$key
        if (!$original -and $tx.touched.ContainsKey($key)) { $expected = $tx.touched[$key] }
        $path = $directory+'\'+$ownedFiles[$key]
        if ((Get-InstalledHash $path) -cne $expected) {
            throw ('Unexpected application file: '+$key)
        }
        if ($original -and $expected -cne '-' -and $tx.security.$key -cne
            [IO.File]::GetAccessControl($path).GetSecurityDescriptorSddlForm('Owner,Group,Access')) {
            throw ('Original security metadata differs: '+$key)
        }
    }
}

function Undo-FileChanges($tx) {
    Set-Step $tx RollingBack
    $tx.undoing = $true
    if ($tx.plan) { Assert-StartupIdle $tx }
    if ($null -ne (Get-ObjectAttributes $env:INSTALL_DIR)) { Assert-MachinePath $env:INSTALL_DIR }
    foreach ($key in 'image','removal','icon') {
        if ($tx.record.steps.ContainsKey('Restored_'+$key)) { continue }
        Set-Step $tx ('Restoring_'+$key)
        if ($tx.recovering) { Remove-StagedFile $tx $key }
        Restore-File $tx $key
        Set-Step $tx ('Restored_'+$key)
    }
    Set-Step $tx CheckingRollback
    if ($tx.recovering) { Remove-StagedDirectory $tx directory $env:INSTALL_DIR }
    Assert-InstalledFiles $tx $true
    if ($tx.created -and [IO.Directory]::Exists($env:INSTALL_DIR)) { [IO.Directory]::Delete($env:INSTALL_DIR,$false) }
    $null = Read-Transaction $tx.folder $tx.record.id
    Restore-Startup $tx
}

function Invoke-FileTransaction($tx) {
    $tx.touched = @{}
    $tx.created = $false
    $directory = $env:INSTALL_DIR
    $sources = @{image=$env:STAGE_EXE; removal=$env:BUILD_UNINST; icon=$env:STAGE_ICO}
    $targets = @{}
    foreach ($key in $ownedFiles.Keys) {
        if ($key -eq 'icon' -and $null -eq (Get-ObjectAttributes $sources.icon)) { continue }
        Assert-MachinePath $sources[$key] $true
        $targets[$key] = Get-Digest (Read-Bounded $sources[$key])
    }
    if ($targets.image -cne $tx.record.target) { throw 'Compiled image changed.' }
    $saved = Read-Transaction $tx.folder $tx.record.id
    if ($saved.state -cne 'Prepared' -or $saved.chain -cne $tx.record.chain) { throw 'Preparation changed.' }
    $metadata = $encoding.GetString((Read-Bounded ($tx.folder+'\security'))) | ConvertFrom-Json
    $tx.security = ConvertFrom-Json -InputObject $metadata.installed
    Assert-InstalledFiles $tx $true
    Set-Step $tx Quiescing
    try {
        if ($tx.plan) { Suspend-Startup $tx }
        Set-Step $tx Quiesced
        Set-Step $tx Stopping
        Stop-InstalledImage $tx
        if ($tx.plan) { Assert-StartupIdle $tx }
        Set-Step $tx Stopped
        Set-Step $tx Protecting
    } catch {
        $failure = $_
        try { Restore-Startup $tx } catch { Set-Step $tx RecoveryRequired; throw }
        throw $failure
    }
    try {
        if ($null -eq (Get-ObjectAttributes $directory)) {
            if ($tx.plan) { New-OwnedDirectory $tx $directory } else { New-InstallDirectory $directory }
            $tx.created = $true
        }
        Assert-MachinePath $directory
        Set-Step $tx Protected
        foreach ($key in 'icon','removal','image') {
            $digest = if ($targets.ContainsKey($key)) { $targets[$key] } else { '-' }
            Set-Step $tx ('Writing_'+$key) $digest
            $before = $tx.record.$key
            $path = $directory+'\'+$ownedFiles[$key]
            if ((Get-InstalledHash $path) -cne $before) { throw 'Destination changed since backup.' }
            if ($digest -cne '-' -and $digest -cne $before) {
                if ($tx.plan) { Assert-StartupIdle $tx }
                Publish-File $tx $key $sources[$key] $before $digest
                if ($tx.touched[$key] -cne $digest) { throw 'Publication not confirmed.' }
            }
            Set-Step $tx ('Verified_'+$key)
        }
        Set-Step $tx Verifying
        Assert-InstalledFiles $tx $false
        $null = Read-Transaction $tx.folder $tx.record.id
        Set-Step $tx FilesVerified
        if ($tx.plan) { Invoke-Integrations $tx }
    } catch {
        $failure = $_
        if ($tx.commitAttempted) { throw 'Commit persistence uncertain. Preserve recovery evidence.' }
        try {
            if ($tx.integrating) { Undo-Integrations $tx }
            Undo-FileChanges $tx
        }
        catch {
            Set-Step $tx RecoveryRequired
            throw ('File rollback failed. Preserve recovery evidence. '+$_.Exception.Message+' Original failure: '+$failure.Exception.Message)
        }
        throw $failure
    }
}
`;
