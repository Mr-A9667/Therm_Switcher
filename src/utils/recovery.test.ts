import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS, SEED_APP_RULES } from '../types';
import { generateWindowsInstallerBatchFile, generateWindowsUninstallerBatchFile } from './scriptGenerator';
import { recovery } from './installer/recovery';
import { installationEngine } from './installer/engine';

const ps = path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const config = { settings: DEFAULT_SETTINGS, rules: SEED_APP_RULES };

test('1C.2: both packages acquire the same lock before inspection and prepare before handoff', () => {
  for (const batch of [generateWindowsInstallerBatchFile(config), generateWindowsUninstallerBatchFile()]) {
    const engine = batch.slice(batch.indexOf('param([hashtable]$entries)'), batch.indexOf('\r\noperations.cmd '));
    assert.ok(engine.includes(recovery.replace(/\r?\n/g, '\r\n')));
    assert.match(engine, /Enter-RecoveryLock \$root[\s\S]+Get-RecoveryHistory \$root[\s\S]+return 90[\s\S]+lock\.Dispose/);
    assert.match(engine, /Start-Preparation \$root[\s\S]+Invoke-InstallTransaction \$prepared[\s\S]+state -cne 'Committed'/);
    assert.doesNotMatch(engine.slice(engine.indexOf('function Invoke-LockedSetup')), /Invoke-Setup|Start-Preparation/);
    assert.doesNotMatch(batch, /taskkill\.exe|Stop-Process|Install-Atomic/i);
    assert.doesNotMatch(engine, /FIXTURE|TEST_ROOT|test-redirection/i);
  }
});

function probe(t: test.TestContext, body: string | string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Let transaction folders inherit the sandbox's normal scratch permissions.
  fs.writeFileSync(path.join(dir, 'functions.txt'), recovery.replace(
    'CreateDirectory($folder,(New-RecoveryPolicy))', 'CreateDirectory($folder)'));
  const runner = String.raw`
    $ErrorActionPreference='Stop'
    $root=$env:FIXTURE
    . ([scriptblock]::Create([IO.File]::ReadAllText($root+'\functions.txt')))
    function Require($ok,$msg){ if (!$ok){ throw $msg } }
    function Reject($block,$pattern) {
      try { $null=& $block } catch { if ($_.Exception.Message -match $pattern){return}; throw }
      throw ('Expected failure: '+$pattern)
    }
    function Use-ScratchAcl {
      # Substitute only machine ownership/ACL requirements in the isolated process.
      $script:trustedOwners += [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
      function script:Assert-Descriptor {}
      function script:Open-PrivateFile($path,$mode) { return [IO.File]::Open($path,$mode,'ReadWrite','None') }
    }
    . ([scriptblock]::Create([IO.File]::ReadAllText($root+'\case.txt')))
    'OK'
  `;
  const cases = typeof body === 'string' ? [body] : body;
  for (const [index, script] of cases.entries()) {
    fs.writeFileSync(path.join(dir, 'case.txt'), script);
    const result = spawnSync(ps, ['-NoProfile','-NonInteractive','-Command',runner], {
      encoding: 'utf8', env: { ...process.env, FIXTURE: dir }, timeout: 30000,
    });
    assert.ifError(result.error);
    const last = index === cases.length - 1;
    assert.equal(result.status, last ? 0 : 73, 'worker '+index+' '+result.stderr+result.stdout);
    if (last) assert.equal(result.stdout.trim(), 'OK');
  }
}

test('1C.2: reject untrusted owners, public recovery ACLs, redirected directories and unexpected contents', t => probe(t, String.raw`
  $acl=New-RecoveryPolicy
  Assert-Descriptor $acl $true $false
  $acl.SetSecurityDescriptorSddlForm('O:BUD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)')
  Reject {Assert-Descriptor $acl $true $false} 'owner'
  $acl.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FR;;;BU)')
  Reject {Assert-Descriptor $acl $true $false} 'permissions'
  Reject {Get-RecoveryHistory $root} 'Unknown'
  function Get-ObjectAttributes { return [IO.FileAttributes]::ReparsePoint }
  Reject {Assert-MachinePath $root $true} 'Unsafe path'
`));

test('Windows ACL: legacy Uninstall inheritance is narrow and new registration is protected', t => probe(t, String.raw`
  $prefix='O:BAG:SYD:AI(A;ID;KA;;;BA)(A;ID;KA;;;SY)(A;ID;KR;;;BU)'
  $legacy=$prefix+'(A;ID;CCDCLCSWRPSDRC;;;S-1-5-13)(A;CIIOID;SDGWGR;;;S-1-5-13)'
  $acl=New-RegistrationPolicy $legacy
  Assert-RegistrationAcl $acl
  $fresh=New-RegistrationPolicy $null
  Require ($fresh.AreAccessRulesProtected -and $fresh.GetSecurityDescriptorSddlForm('Access') -notmatch 'S-1-5-13') 'unsafe new key'
  foreach ($ace in '(A;;0x3001f;;;S-1-5-13)','(A;ID;0x7001f;;;S-1-5-13)','(A;ID;0x3001f;;;BU)','(A;ID;KA;;;WD)') {
    Reject {New-RegistrationPolicy ($prefix+$ace)} 'Writable'
  }
  Reject {New-RegistrationPolicy ($legacy.Replace('O:BA','O:S-1-5-13'))} 'Untrusted'
`));

test('Windows ACL: only the requester inherited delete grant is accepted on menu resources', t => probe(t, String.raw`
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $prefix='O:SYG:SYD:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;0x1200a9;;;BU)'
  foreach ($parent in $true,$false) {
    $acl=if ($parent) { [Security.AccessControl.DirectorySecurity]::new() } else { [Security.AccessControl.FileSecurity]::new() }
    $flags=if ($parent) { 'OICIID' } else { 'ID' }
    $acl.SetSecurityDescriptorSddlForm($prefix+'(A;'+$flags+';DTSD;;;'+$sid+')')
    Assert-Descriptor $acl $false $parent $true
    Reject {Assert-Descriptor $acl $false $parent} 'Unsafe'
    Reject {Assert-Descriptor $acl $true $parent $true} 'permissions'
    foreach ($ace in ('(A;;DTSD;;;'+$sid+')'),'(A;ID;DTSD;;;BU)',('(A;ID;0x10042;;;'+$sid+')'),'(A;ID;WD;;;BU)','(A;ID;0x2;;;WD)') {
      $acl.SetSecurityDescriptorSddlForm($prefix+$ace)
      Reject {Assert-Descriptor $acl $false $parent $true} 'Unsafe'
    }
  }
`));

test('Windows ACL: rollback restores changed owner and group and rejects untrusted owners', t => probe(t, String.raw`
  $acl=[Security.AccessControl.FileSecurity]::new()
  $acl.SetSecurityDescriptorSddlForm('O:BAG:BA'+(Get-InstallPolicy $false))
  Require $acl.AreAccessRulesProtected 'shortcut policy inherits delete rights'
  Assert-Descriptor $acl $false $false
  $expected='O:SYG:SYD:P(A;;FA;;;SY)(A;;FA;;;BA)'
  Set-RestoredDescriptor $acl $expected image
  Assert-Same ($acl.GetSecurityDescriptorSddlForm('Owner,Group,Access')) $expected owner
  Reject {Set-RestoredDescriptor $acl ($expected.Replace('O:SY','O:BU')) image} 'owner'
`));

test('1C.2: exclusive lock is busy until released, including after process exit', t => probe(t, String.raw`
  Use-ScratchAcl
  $first=Enter-RecoveryLock $root
  try { Require ($null -eq (Enter-RecoveryLock $root)) 'second holder' } finally { $first.Dispose() }
  $child = '& { $s=[IO.File]::Open(($env:FIXTURE+''\transaction.lock''),''Open'',''ReadWrite'',''None''); exit 0 }'
  & ($PSHOME+'\powershell.exe') -NoProfile -NonInteractive -Command $child
  Require ($LASTEXITCODE -eq 0) 'child lock'
  $second=Enter-RecoveryLock $root
  $second.Dispose()
`));

test('1C.2: ownership classification, verified backups, interruption and strict journal generations', t => probe(t, String.raw`
  Use-ScratchAcl
  $store=$root+'\store'
  $dir=$root+'\old'
  $null=[IO.Directory]::CreateDirectory($store)
  $null=[IO.Directory]::CreateDirectory($dir)
  $exe=$dir+'\ThermSwitchG15.exe'
  $other=$dir+'\unrelated.new'
  [IO.File]::WriteAllText($exe,'historical image')
  [IO.File]::WriteAllText($other,'keep')
  $link=$root+'\missing.lnk'
  Reject {Get-Inventory $dir $link @{}} 'Unexpected'
  Require ([IO.File]::ReadAllText($other) -eq 'keep') 'unrelated data'
  [IO.File]::Move($other,$root+'\saved')
  $target=Get-Digest ($encoding.GetBytes('new image'))
  Require ((Get-InstallKind @() '-' $target $false $false) -eq 'Fresh') 'fresh'
  $ambiguous=Get-Inventory $dir $link @{}
  Reject {New-Preparation $store @() $ambiguous $target} 'ownership'
  $data=Get-Inventory $dir $link @{registry=@{version=1}; task=@{enabled=$true}}
  $p=New-Preparation $store @() $data $target
  Require ($p.record.kind -eq 'Legacy') 'legacy'
  Require ([IO.File]::ReadAllText($p.folder+'\image') -eq 'historical image') 'backup bytes'
  Reject {Get-RecoveryHistory $store} 'Interrupted'
  # Recreate the exact prior two generations without exposing a legacy writer.
  [IO.File]::Move($p.folder+'\journal.json',$p.folder+'\previous.json')
  [IO.File]::WriteAllText($p.folder+'\journal.json',(Format-Journal $p.record Returned))
  $legacy=Read-Transaction $p.folder $p.record.id
  Require ($legacy.state -eq 'Returned') 'legacy state'
  Reject {Get-RecoveryHistory $store} 'Historical Returned'
  $h=@(@{state='Committed'; operation='Install'; target=$target})
  Require ((Get-InstallKind $h $target $target $true $true) -eq 'Reinstall') 'reinstall'
  Require ((Get-InstallKind $h $target ('a'*64) $true $true) -eq 'Upgrade') 'upgrade'
  Reject {Get-InstallKind $h ('b'*64) $target $true $true} 'externally'
  $journal=$p.folder+'\journal.json'
  $valid=[IO.File]::ReadAllText($journal)
  foreach ($invalid in @('{}',$valid.Replace('Returned','Prepared'),$valid.Replace('schema','extra'),$valid.Substring(0,15))) {
    [IO.File]::WriteAllText($journal,$invalid)
    Reject {Get-RecoveryHistory $store} '.'
  }
  [IO.File]::WriteAllText($journal,$valid)
  [IO.File]::WriteAllText($p.folder+'\journal.tmp','partial')
  Reject {Get-RecoveryHistory $store} 'Unexpected'
  [IO.File]::Move($p.folder+'\journal.tmp',$root+'\partial')
  [IO.File]::WriteAllText($p.folder+'\task','bad')
  Reject {Get-RecoveryHistory $store} 'Damaged'
  [IO.File]::Move($journal,$root+'\saved.json')
  Reject {Get-RecoveryHistory $store} 'Unsafe'
  Require ([IO.File]::ReadAllText($exe) -eq 'historical image') 'original changed'
  Require ([IO.File]::Exists($p.folder+'\previous.json')) 'previous lost'
`));

test('1C.2: failed preparation preserves the original and partial evidence', t => probe(t, String.raw`
  Use-ScratchAcl
  $store=$root+'\store'
  $null=[IO.Directory]::CreateDirectory($store)
  $data=@{ image=$encoding.GetBytes('original'); registry=$encoding.GetBytes('registration'); security=$encoding.GetBytes('{}') }
  [IO.File]::WriteAllBytes($root+'\original',$data.image)
  function Open-PrivateFile($path,$mode) {
    if ($path.EndsWith('\registry')) {throw 'simulated backup failure'}
    return [IO.File]::Open($path,$mode,'ReadWrite','None')
  }
  Reject {New-Preparation $store @() $data ('a'*64)} 'simulated'
  Reject {Get-RecoveryHistory $store} 'Unsafe'
  Require ([IO.File]::ReadAllText($root+'\original') -eq 'original') 'original modified'
  Require ([IO.File]::ReadAllText([IO.Directory]::GetDirectories($store)[0]+'\image') -eq 'original') 'evidence lost'
`));

test('1C.3A: query a real retained handle, simulate PID reuse, unknown identity and same-name processes', t => probe(t, String.raw`
  Initialize-ProcessApi $root
  function Stop-VerifiedHandle($handle) { $script:stopped=$handle }
  $h=[SetupProcess]::Open($PID)
  try {
    [SetupProcess]::CheckRequester($h)
    $path=Get-ProcessImage $h
    Require ($path -eq [Diagnostics.Process]::GetCurrentProcess().MainModule.FileName) 'handle path'
    Stop-Candidate $h ($root+'\powershell.exe')
    Require (!$stopped) 'unrelated process selected'
    Stop-Candidate $h $path.ToUpperInvariant()
    Require ([object]::ReferenceEquals($stopped,$h)) 'handle not retained'
  } finally { $h.Dispose() }
  $stopped=$null
  $installed=$root+'\ThermSwitchG15.exe'
  $old=@{id=999; path=$installed}
  $replacement=@{id=999; path=$root+'\other\ThermSwitchG15.exe'}
  function Get-ProcessImage($handle) { $script:current=$replacement; return $handle.path }
  Stop-Candidate $old $installed
  Require ([object]::ReferenceEquals($stopped,$old) -and $current.id -eq $old.id) 'reopened reused PID'
  $stopped=$null
  Stop-Candidate $replacement $installed
  Reject {Stop-Candidate @{} $installed} 'Unknown'
  Require (!$stopped) 'blind termination'
`));

const files = String.raw`
  Use-ScratchAcl
  function Stop-InstalledImage($tx) { Require ($tx.record.state -eq 'Stopping') 'stop intent' }
  function New-InstallDirectory($directory) { $null=[IO.Directory]::CreateDirectory($directory) }
  $store=$root+'\store'
  $dir=$env:INSTALL_DIR=$root+'\destination'
  $env:STAGE_EXE=$root+'\new.exe'
  $env:STAGE_ICO=$root+'\new.ico'
  $env:BUILD_UNINST=$root+'\new.bat'
  $env:CONFIG_DIR=$root
  $null=[IO.Directory]::CreateDirectory($store)
  [IO.File]::WriteAllText($root+'\apps.json','preserve')
  [IO.File]::WriteAllText($env:STAGE_EXE,'new image')
  [IO.File]::WriteAllText($env:STAGE_ICO,'new icon')
  [IO.File]::WriteAllText($env:BUILD_UNINST,'new removal')
  function Prepare($fresh=$false) {
    $integrations=@{}
    if (!$fresh) {
      $null=[IO.Directory]::CreateDirectory($dir)
      foreach ($key in $ownedFiles.Keys) { [IO.File]::WriteAllText(($dir+'\'+$ownedFiles[$key]),('old '+$key)) }
      $integrations.registry=@{registered=$true}
    }
    $data=Get-Inventory $dir ($root+'\missing.lnk') $integrations
    $data.security=$encoding.GetBytes((@{installed=$encoding.GetString($data.security)} | ConvertTo-Json -Compress))
    return New-Preparation $store @() $data (Get-Digest (Read-Bounded $env:STAGE_EXE))
  }
  $publish=(Get-Command Publish-File).ScriptBlock
  function Check-Originals {
    foreach ($key in $ownedFiles.Keys) {
      Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles[$key]) -eq ('old '+$key)) ('destination '+$key)
      Require ([IO.File]::ReadAllText($tx.folder+'\'+$key) -eq ('old '+$key)) ('backup '+$key)
    }
    Require ([IO.File]::ReadAllText($root+'\apps.json') -eq 'preserve') 'configuration modified'
  }
`;

test('1C.3A: verified replacement cannot commit, invalid transitions and altered steps fail closed', t => probe(t, files + String.raw`
  $tx=Prepare
  Reject { Set-Step $tx Committed } 'transition'
  Invoke-FileTransaction $tx
  $r=Read-Transaction $tx.folder $tx.record.id
  Require ($r.state -eq 'FilesVerified') 'not verified'
  foreach ($key in $ownedFiles.Keys) {
    Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles[$key]) -eq ('new '+$key)) 'new bytes'
  }
  Reject { Set-Step $tx Committed } 'transition'
  Set-Step $tx IntegrationPending
  Reject { Set-Step $tx Committing } 'transition'
  Reject { Get-RecoveryHistory $store } 'Interrupted'
  $step=$tx.folder+'\step-04.json'
  [IO.File]::WriteAllText($step,[IO.File]::ReadAllText($step).Replace('Stopped','Stopping'))
  Reject { Read-Transaction $tx.folder $tx.record.id } 'transition|step'
`));

test('1C.3A: failure after executable replacement restores all originals and permits repeat restoration', t => probe(t, files + String.raw`
  $tx=Prepare
  function Publish-File($tx,$key,$source,$before,$after) {
    & $publish @PSBoundParameters
    if ($source -eq $env:STAGE_EXE) {
      Require ((Read-Transaction $tx.folder $tx.record.id).state -eq 'Writing_image') 'missing durable intent'
      [IO.File]::WriteAllText($dir+'\unrelated.new','keep')
      throw 'injected post-replace failure'
    }
  }
  Reject { Invoke-FileTransaction $tx } 'injected'
  Require ((Get-RecoveryHistory $store)[0].state -eq 'RolledBack') 'rollback not verified'
  Check-Originals
  foreach ($key in $ownedFiles.Keys) { Restore-File $tx $key }
  Check-Originals
  Require ([IO.File]::ReadAllText($dir+'\unrelated.new') -eq 'keep') 'unrelated file deleted'
  Require (![IO.Directory]::GetFiles($dir,'*.tmp').Length) 'temporary residue'
`));

test('1C.3A: partial fresh placement rolls back only created files and directory', t => probe(t, files + String.raw`
  $tx=Prepare $true
  function Publish-File($tx,$key,$source,$before,$after) {
    if ($key -eq 'removal') { throw 'partial failure' }
    & $publish @PSBoundParameters
  }
  Reject { Invoke-FileTransaction $tx } 'partial failure'
  Require (![IO.Directory]::Exists($dir)) 'fresh residue'
  Require ((Get-RecoveryHistory $store)[0].state -eq 'RolledBack') 'fresh rollback'
  Require ([IO.File]::ReadAllText($root+'\apps.json') -eq 'preserve') 'settings lost'
`));

test('1C.3A: conflicting destination during restoration retains evidence and verified backups', t => probe(t, files + String.raw`
  $tx=Prepare
  function Publish-File($tx,$key,$source,$before,$after) {
    if ($key -eq 'image') {
      [IO.File]::WriteAllText($dir+'\'+$ownedFiles.removal,'foreign')
      throw 'interrupted'
    }
    & $publish @PSBoundParameters
  }
  Reject { Invoke-FileTransaction $tx } 'rollback failed'
  Require ((Read-Transaction $tx.folder $tx.record.id).state -eq 'RecoveryRequired') 'lost evidence'
  Reject { Get-RecoveryHistory $store } 'Interrupted'
  Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles.removal) -eq 'foreign') 'conflict overwritten'
  foreach ($key in $ownedFiles.Keys) {
    Require ([IO.File]::ReadAllText($tx.folder+'\'+$key) -eq ('old '+$key)) 'backup lost'
  }
`));

test('1C.3A: a sharing conflict blocks placement until the destination is available', t => probe(t, files + String.raw`
  $tx=Prepare
  $exe=$dir+'\'+$ownedFiles.image
  $busy=[IO.File]::Open($exe,'Open','Read','Read')
  try {
    Reject { Invoke-FileTransaction $tx } 'being used|sharing|another process'
    Require ((Read-Transaction $tx.folder $tx.record.id).state -eq 'RolledBack') 'unverified rollback'
  } finally { $busy.Dispose() }
  Assert-Available $exe
  Check-Originals
`));

test('1C.3A: interrupted outcome write permits file restoration but leaves ambiguous history blocked', t => probe(t, files + String.raw`
  $tx=Prepare
  $save=(Get-Command Save-Verified).ScriptBlock
  function Save-Verified($path,[byte[]]$bytes) {
    if (!$script:failed -and $path -like '*step-08.json.*.tmp') {
      $script:failed=$true
      [IO.File]::WriteAllText($path,'partial')
      throw 'injected journal fault'
    }
    & $save @PSBoundParameters
  }
  Reject { Invoke-FileTransaction $tx } 'rollback failed'
  Require $failed 'injection missed'
  Check-Originals
  Reject {Get-RecoveryHistory $store} 'Unexpected'
  Require ($tx.record.state -eq 'RecoveryRequired') 'ambiguous outcome'
`));

const integrated = files + String.raw`
  # Leave the journal, file transaction, config handles, plan and postconditions intact.
  # Never instantiate a real scheduler, registry key, shortcut or process candidate.
  Initialize-ProcessApi $root
  $env:BUILD_JSON=$root+'\initial.json'
  [IO.File]::WriteAllText($env:BUILD_JSON,'{"apps":[]}')
  $env:CONFIG_DIR=$root+'\settings'
  $realRead=(Get-Command Get-IntegrationValue).ScriptBlock
  $realWrite=(Get-Command Set-IntegrationValue).ScriptBlock
  $events=[Collections.Generic.List[string]]::new()
  $live=@{acl_image='old';acl_removal='old';acl_icon='old';acl_directory='old';activation=[ordered]@{xml='legacy';security='private';enabled=$true;compliant=$false};
    registration='original'; DisplayVersion=[ordered]@{type='ExpandString';value='%OLD%'};
    Other='unrelated value';OtherTask='unrelated task';OtherLink='unrelated shortcut'}
  function New-ShortcutSource($tx) { return 'c'*64 }
  function Test-InstalledRunning { return $false }
  function Start-RestoredImage($tx) { throw 'No live process launch allowed' }
  function Test-StartupBusy { return $fault -eq 'busy' }
  function Get-Registration {
    $values=[ordered]@{}
    foreach ($field in $registrationNames) { $values[$field]=$live[$field] }
    return [ordered]@{security=$live.registration;values=$values}
  }
  function Protect-ConfigPath($tx,$path) {
    if ($path -eq $env:CONFIG_DIR) {
      $pin=[SetupOwnership]::Pin($path,$false,$false)
      [SetupOwnership]::AssertSameDirectory($pin,$pin)
      $tx.pins+=$pin
    }
  }
  function Stop-InstalledImage($tx) {
    Require (!$live.activation.enabled) 'process stop with active registration'
    $events.Add('stop')
  }
  function Get-IntegrationValue($tx,$key) {
    if ($key -in @('config','configDirectory')) { return & $realRead $tx $key }
    if ($key -eq 'definition') { return $live.activation }
    if ($fault -eq 'commit' -and $tx.record.state -eq 'Committing' -and $key -eq 'DisplayIcon') { return $null }
    return $live[$key]
  }
  function Set-IntegrationValue($tx,$key,$value,$before) {
    $events.Add($tx.record.state)
    if ($fault -eq 'collision' -and $key -eq 'config') { [IO.File]::WriteAllText($env:CONFIG_DIR+'\apps.json','foreign seed') }
    if ($key -in @('config','configDirectory')) { & $realWrite $tx $key $value $before; return }
    if ($tx.undoing -and $key -eq 'Publisher' -and $fault -eq 'undo') { return }
    if ($key -eq 'definition') {
      if ($value.create) { $value=[ordered]@{xml='new';security='private';enabled=$false;compliant=$true} }
      $live.activation=$value
    } elseif ($key -eq 'registration' -and $value) { $live.registration='created' }
    else { $live[$key]=$value }
    if ($fault -eq 'registry' -and $key -eq 'DisplayName') { $live.InstallLocation=@{type='String';value='foreign'} }
    if (!$tx.undoing -and $key -eq 'DisplayVersion' -and $fault -in @('partial','undo')) { throw 'after write' }
  }
  function Assert-Parents {}
  $checkOwnership=(Get-Command Assert-InstalledOwnership).ScriptBlock
  function Assert-InstalledOwnership($history,$data,$integration) {
    # The initial synthetic legacy fixture consists of plain text, not a PE.
    if (!$history.Count -and $integration.registry.security -eq 'original') { return }
    & $checkOwnership @PSBoundParameters
  }
  function Get-Integrations {
    $registration=$null
    if ($live.registration) { $registration=@{security=$live.registration;values=@{DisplayVersion=$live.DisplayVersion}} }
    return @{task=(With-Enabled $live.activation $live.activation.enabled);registry=$registration}
  }
  function Prepare-Integration($existing=$true,$startup=$true,$fresh=$false) {
    $env:START_MENU=$root+'\missing.lnk'
    if (!$fresh) {
      $null=[IO.Directory]::CreateDirectory($dir)
      foreach ($key in $ownedFiles.Keys) { [IO.File]::WriteAllText(($dir+'\'+$ownedFiles[$key]),('old '+$key)) }
    }
    if ($existing) {
      $null=[IO.Directory]::CreateDirectory($env:CONFIG_DIR)
      [IO.File]::WriteAllText($env:CONFIG_DIR+'\apps.json','existing settings')
    }
    return Start-Preparation $store @() $true LocalApplicationData $startup
  }
  function Check-Independent {
    Require ($live.Other -eq 'unrelated value' -and $live.OtherTask -eq 'unrelated task' -and
      $live.OtherLink -eq 'unrelated shortcut') 'unrelated resources changed'
  }
`;

test('1C.3B: quiesce before stop, verify activation and persist commit without changing existing rules', t => probe(t, integrated + String.raw`
  $tx=Prepare-Integration
  Invoke-InstallTransaction $tx $true
  Require ((Get-RecoveryHistory $store)[0].state -eq 'Committed') 'missing commit'
  Require ($events[0] -eq 'Quiescing' -and $events[1] -eq 'stop') 'quiescence order'
  Require ($live.activation.enabled -and $live.activation.compliant) 'task settings'
  Require ([IO.File]::ReadAllText($env:CONFIG_DIR+'\apps.json') -eq 'existing settings') 'upgrade overwrote configuration'
  Check-Independent
`));

test('1C.3B: foreign configuration created during seeding is never claimed or deleted', t => probe(t, integrated + String.raw`
  $tx=Prepare-Integration $false
  $fault='collision'
  Reject {Invoke-InstallTransaction $tx $true} 'rollback failed'
  Require ([IO.File]::ReadAllText($env:CONFIG_DIR+'\apps.json') -ceq 'foreign seed') 'foreign seed removed'
  Require ((Read-Transaction $tx.folder $tx.record.id).state -eq 'RecoveryRequired') 'ambiguous seed accepted'
`));

test('1C.3B: unsupported credentials, other users and foreign task actions fail before mutation', t => probe(t, integrated + String.raw`
  $user=[Security.Principal.WindowsIdentity]::GetCurrent()
  $actions=[Collections.ArrayList]::new()
  $triggers=[Collections.ArrayList]::new()
  $null=$actions.Add(@{Type=0;Path=$dir+'\ThermSwitchG15.exe';Arguments='--tray'})
  $null=$triggers.Add(@{Type=9;UserId=$user.User.Value})
  $def=@{Principal=@{LogonType=3;UserId=$user.User.Value};Actions=$actions;Triggers=$triggers}
  foreach ($list in $actions,$triggers) { Add-Member -InputObject $list -MemberType ScriptMethod -Name Item -Value {param($n) $this[$n-1]} -Force }
  Assert-TaskIdentity $def $user
  $def.Principal.UserId=$user.Name
  $def.Settings=@{}
  $scheduler=[pscustomobject]@{}
  $scheduler | Add-Member ScriptMethod GetFolder { return $this }
  $scheduler | Add-Member ScriptMethod NewTask { return $def }
  $scheduler | Add-Member ScriptMethod RegisterTaskDefinition { $script:principal=$args[3] }
  function Get-Scheduler {return $scheduler}
  Set-StartupDefinition @{xml='legacy'} $false
  Require ($principal -ceq $user.Name) 'legacy principal rewritten'
  foreach ($kind in 1,2,4,5,6) {
    $def.Principal.LogonType=$kind
    Reject { Assert-TaskIdentity $def $user } 'Unsupported'
  }
  $def.Principal.LogonType=3
  $def.Principal.UserId='foreign'
  Reject { Assert-TaskIdentity $def $user } 'Unsupported'
  $def.Principal.UserId=$user.User.Value
  $actions[0].Path='D:\elsewhere\ThermSwitchG15.exe'
  Reject { Assert-TaskIdentity $def $user } 'Unsupported'
  $tx=Prepare-Integration
  $live.activation.xml='foreign'
  Reject {Invoke-InstallTransaction $tx $true} 'Unexpected'
  Require (!$events.Count) 'changed foreign task'
  Check-Originals
`));

test('1C.3B: queued startup blocks replacement and restores original enabled state', t => probe(t, integrated + String.raw`
  $fault='busy'
  $tx=Prepare-Integration
  Reject {Invoke-InstallTransaction $tx $true} 'idle'
  Require ((Get-RecoveryHistory $store)[0].state -eq 'RolledBack') 'rollback missing'
  Require ($live.activation.enabled -and $events.Count -eq 3) 'unexpected mutation'
  Check-Originals
`));

test('1C.3B: fresh setup creates a disabled task before activation and checks new registration', t => probe(t, integrated + String.raw`
  $live.activation=$live.registration=$live.DisplayVersion=$null
  $tx=Prepare-Integration $false $true $true
  Invoke-InstallTransaction $tx $true
  Require ((Get-RecoveryHistory $store)[0].state -eq 'Committed') 'fresh commit missing'
  Require ($live.registration -eq 'created' -and $live.activation.enabled) 'fresh resources missing'
  Require (($events -join ' ') -match 'Applying_definition Applying_activation') 'activation order'
  Check-Independent
`));

test('1C.3B: partial integration failure reverses typed values, new seed, files and finally startup', t => probe(t, integrated + String.raw`
  $tx=Prepare-Integration $false
  $fault='partial'
  Reject {Invoke-InstallTransaction $tx $true} 'after write'
  Require ((Get-RecoveryHistory $store)[0].state -eq 'RolledBack') 'no verified rollback'
  Require (($events -join ' ') -match 'Undoing_DisplayVersion Undoing_Publisher Undoing_DisplayName Undoing_shortcut Undoing_config Undoing_configDirectory') 'wrong order'
  Require ($events[-1] -eq 'RestoringStartup' -and $live.activation.enabled) 'task resumed early'
  Require ($live.DisplayVersion.type -eq 'ExpandString' -and $live.DisplayVersion.value -ceq '%OLD%') 'value type lost'
  Require (![IO.Directory]::Exists($env:CONFIG_DIR)) 'seed left behind'
  Check-Independent
  Check-Originals
`));

test('1C.3B: false-success restoration keeps recovery evidence and startup disabled', t => probe(t, integrated + String.raw`
  $tx=Prepare-Integration
  $fault='undo'
  Reject {Invoke-InstallTransaction $tx $true} 'rollback failed'
  Require ((Read-Transaction $tx.folder $tx.record.id).state -eq 'RecoveryRequired') 'unsafe terminal state'
  Require (!$live.activation.enabled) 'unsafe automatic restart'
  Reject {Get-RecoveryHistory $store} 'Interrupted'
  Require ([IO.File]::ReadAllText($tx.folder+'\image') -eq 'old image') 'backup lost'
`));

test('1C.3B: changed registration ownership blocks subsequent writes and destructive reversal', t => probe(t, integrated + String.raw`
  $tx=Prepare-Integration
  $fault='registry'
  Reject {Invoke-InstallTransaction $tx $true} 'rollback failed'
  Require (!$events.Contains('Applying_Publisher')) 'registration mutation continued'
  Require ($live.InstallLocation.value -ceq 'foreign') 'foreign location overwritten'
  Require ((Read-Transaction $tx.folder $tx.record.id).state -eq 'RecoveryRequired') 'ownership ignored'
  Check-Independent
`));

test('1C.3B: re-read all mandatory postconditions at commit and quiesce again before rollback', t => probe(t, integrated + String.raw`
  $tx=Prepare-Integration
  $fault='commit'
  Reject {Invoke-InstallTransaction $tx $true} 'DisplayIcon'
  Require ((Get-RecoveryHistory $store)[0].state -eq 'RolledBack') 'false commit'
  Require (($events -join ' ') -match 'Undoing_activation stop Undoing_definition') 'unsafe reverse order'
  Check-Originals
`));

test('1C.3B: disabling automatic startup removes only owned registration and creates initial configuration', t => probe(t, integrated + String.raw`
  $tx=Prepare-Integration $false $false
  Invoke-InstallTransaction $tx $false
  Require ((Get-RecoveryHistory $store)[0].state -eq 'Committed') 'missing commit'
  Require (!$live.activation -and $events.Contains('Applying_definition')) 'startup not removed'
  Require ([IO.File]::ReadAllText($env:CONFIG_DIR+'\apps.json') -ceq '{"apps":[]}') 'seed lost'
  Check-Independent
`));

function worker(boundary: string, script: string) {
  return integrated + String.raw`
    $boundary='${boundary}'
    $model=$root+'\mock-windows.json'
    $env:START_MENU=$root+'\missing.lnk'
    $WarningPreference='SilentlyContinue'
    $lock=Enter-RecoveryLock $store
    Require ($null -ne $lock) 'abandoned lock retained'
    function Save-Windows {
      [IO.File]::WriteAllText($model,($live | ConvertTo-Json -Depth 8 -Compress))
    }
    if ([IO.File]::Exists($model)) {
      # Reload only the simulated OS resources. Remove the new package entirely.
      $live=@{}
      $snapshot=[IO.File]::ReadAllText($model) | ConvertFrom-Json
      foreach ($field in $snapshot.PSObject.Properties) { $live[$field.Name]=$field.Value }
      foreach ($p in $env:BUILD_JSON,$env:BUILD_UNINST,$env:STAGE_EXE,$env:STAGE_ICO) { [IO.File]::Delete($p) }
    }
    function Resolve-RecoveryPaths($tx) { Require ($env:INSTALL_DIR -eq $dir) 'scratch only' }
    $writeStep=(Get-Command Set-Step).ScriptBlock
    function Set-Step($tx,$state,$digest='-',$evidence='') {
      if ($state -ceq $boundary) { Save-Windows; [Environment]::Exit(73) }
      & $writeStep $tx $state $digest $evidence
      if (('after-'+$state) -ceq $boundary) { Save-Windows; [Environment]::Exit(73) }
    }
    function Recover {
      return Invoke-Recovery $store (Get-RecoveryHistory $store $true)
    }
    function Check-Rollback {
      $h=Get-RecoveryHistory $store
      Require ($h[-1].state -eq 'RolledBack') 'missing rollback'
      $tx=@{folder=[IO.Directory]::GetDirectories($store)[0]}
      Check-Originals
      Check-Independent
      Require ($live.activation.enabled -and $live.activation.xml -eq 'legacy') 'original task not restored'
      Require ($live.DisplayVersion.type -eq 'ExpandString' -and $live.DisplayVersion.value -ceq '%OLD%') 'typed registry value lost'
      Require (!$live.shortcut -and !$live.DisplayName -and $live.acl_image -eq 'old') 'integration residue'
    }
    ${script}
    $lock.Dispose()
  `;
}

const startWorker = (boundary: string, existing = true) => worker(boundary, String.raw`
  $tx=Prepare-Integration ${existing ? '$true' : '$false'}
  Save-Windows
  Invoke-InstallTransaction $tx $true
`);
const finishWorker = worker('', String.raw`
  Require ((Recover) -eq 'RolledBack') 'fresh-process recovery failed'
  Check-Rollback
  Require ((Recover) -eq 'RolledBack') 'repeat changed result'
`);

for (const boundary of ['Quiescing','Quiesced','Stopped','Verified_image','Applied_DisplayVersion','Committed']) {
  test('1C.3C: new process recovers before '+boundary, t => probe(t,[startWorker(boundary),finishWorker]));
}

test('1C.3C: recovery resumes interrupted integration and file rollback across multiple processes', t => probe(t,[
  startWorker('Committed',false),
  worker('Undone_DisplayVersion','Recover'),
  worker('Restored_image','Recover'),
  worker('',String.raw`
    Require ((Recover) -eq 'RolledBack') 'incomplete'
    Check-Rollback
    Require (![IO.Directory]::Exists($env:CONFIG_DIR)) 'owned seed survived'
  `),
]));

test('1C.3C: committed result survives process loss, failed cleanup and later changes', t => probe(t,[
  startWorker('after-Committed'),
  worker('',String.raw`
    Require ((Recover) -eq 'Committed') 'commit not verified'
    [IO.File]::WriteAllText($env:CONFIG_DIR+'\apps.json','user edit')
    Require ((Recover) -eq 'Committed') 'ordinary edit blocked upgrade'
    $live.DisplayIcon.value='foreign'
    Require ((Recover) -eq 'CommittedWarning') 'drift missed'
    Require ((Get-RecoveryHistory $store)[0].state -eq 'Committed') 'commit reversed'
    Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles.image) -eq 'new image') 'new image lost'
    Require (!$events.Count) 'committed operation mutated'
  `),
]));

test('1C.4B: committed seed can be replaced by user saves but missing or oversized data blocks setup', t => probe(t,[
  startWorker('after-Committed',false),
  worker('',String.raw`
    $path=$env:CONFIG_DIR+'\apps.json'
    [IO.File]::Move($path,$path+'.original')
    Require ((Recover) -eq 'CommittedWarning') 'missing settings accepted'
    [IO.File]::WriteAllBytes($path,[byte[]]::new(131073))
    Require ((Recover) -eq 'CommittedWarning') 'oversized settings accepted'
    [IO.File]::WriteAllText($path,'{"apps":[]}')
    Require ((Recover) -eq 'Committed') 'new file identity rejected'
    Require (!$events.Count) 'changed committed resources'
  `),
]));

test('1C.3C: corrupt and missing backup refuse all mutation and preserve evidence', t => probe(t,[
  startWorker('Verified_image'),
  worker('',String.raw`
    $backup=[IO.Directory]::GetDirectories($store)[0]+'\image'
    [IO.File]::Move($backup,$root+'\preserved')
    Reject {Recover} 'Unsafe'
    [IO.File]::WriteAllText($backup,'corrupt')
    Reject {Recover} 'Damaged'
    Require (!$events.Count -and [IO.File]::ReadAllText($root+'\preserved') -eq 'old image') 'lost backup'
    Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles.image) -eq 'new image') 'mutation despite damage'
  `),
]));

test('1C.3C: external file replacement and unrelated data survive blocked recovery', t => probe(t,[
  startWorker('Verified_image'),
  worker('',String.raw`
    $exe=$dir+'\'+$ownedFiles.image
    [IO.File]::WriteAllText($dir+'\unrelated.txt','keep')
    [IO.File]::WriteAllText($exe,'foreign')
    Reject {Recover} 'Conflicting application file'
    Require ([IO.File]::ReadAllText($exe) -eq 'foreign') 'foreign executable lost'
    Require ([IO.File]::ReadAllText($dir+'\unrelated.txt') -eq 'keep') 'unrelated data lost'
    Require (!$events.Count) 'unsafe mutation'
  `),
]));

test('1C.3C: different configuration file with identical bytes is preserved', t => probe(t,[
  startWorker('Applied_config',false),
  worker('',String.raw`
    $path=$env:CONFIG_DIR+'\apps.json'
    [IO.File]::Move($path,$root+'\saved-seed')
    [IO.File]::Copy($root+'\saved-seed',$path)
    Reject {Recover} 'config'
    Require ([IO.File]::ReadAllText($path) -eq '{"apps":[]}') 'foreign configuration lost'
  `),
]));

for (const boundary of ['after-Owned_config','Applied_config']) {
  test('1C.3C: fresh configuration rollback at '+boundary, t => probe(t,[
    startWorker(boundary,false),
    worker('',String.raw`
      Require ((Recover) -eq 'RolledBack') 'configuration rollback'
      Check-Rollback
      Require (![IO.Directory]::Exists($env:CONFIG_DIR)) 'configuration residue'
    `),
  ]));
}

test('1C.3C: failed restart is distinct from failed restoration and never retried blindly', t => probe(t,[
  worker('Stopped',String.raw`
    function Test-InstalledRunning { return $true }
    $tx=Prepare-Integration
    Invoke-InstallTransaction $tx $true
  `),
  worker('',String.raw`
    function Start-RestoredImage($tx) { $events.Add('restart'); throw 'unavailable' }
    Require ((Recover) -eq 'RolledBackRestartWarning') 'missing restart warning'
    Check-Rollback
    Require ((Recover) -eq 'RolledBack') 'terminal state changed'
    Require (@($events | Where-Object {$_ -eq 'restart'}).Count -eq 1) 'duplicate restart'
  `),
]));

test('1C.3C: staged replacement interrupted before publication preserves the original', t => probe(t,[
  startWorker('after-Staged_image'),
  worker('',String.raw`
    Require ((Recover) -eq 'RolledBack') 'staged file rollback'
    Check-Rollback
    Require (![IO.Directory]::GetFiles($dir,'*.tmp').Length) 'temporary residue'
  `),
]));

test('1C.3C: fresh install recovers without leaving new files or integrations', t => probe(t,[
  worker('Committed',String.raw`
    $live.activation=$live.registration=$live.DisplayVersion=$null
    $tx=Prepare-Integration $false $true $true
    Invoke-InstallTransaction $tx $true
  `),
  worker('',String.raw`
    Require ((Recover) -eq 'RolledBack') 'fresh recovery failed'
    Require (![IO.Directory]::Exists($dir) -and ![IO.Directory]::Exists($env:CONFIG_DIR)) 'fresh files left'
    Require (!$live.activation -and !$live.registration -and !$live.shortcut) 'fresh integration residue'
    Check-Independent
  `),
]));

test('1C.3C: a flushed unpublished commit cannot win over the last durable step', t => probe(t,[
  worker('never',String.raw`
    $save=(Get-Command Save-Verified).ScriptBlock
    function Save-Verified($path,[byte[]]$bytes) {
      $result=& $save $path $bytes
      if ($path -like '*.json.*.tmp' -and $encoding.GetString($bytes).Contains('"state":"Committed"')) {
        Save-Windows
        [Environment]::Exit(73)
      }
      return $result
    }
    $tx=Prepare-Integration
    Invoke-InstallTransaction $tx $true
  `),
  finishWorker,
]));

test('Windows startup: committed disabled task permits upgrade but changed definition does not', t => probe(t,[
  startWorker('after-Committed'),
  worker('',String.raw`
    $live.activation.enabled=$false
    Require ((Recover) -eq 'Committed') 'disabled startup blocked upgrade'
    Require (!$events.Count -and !$live.activation.enabled) 'preflight changed preference'
    $live.activation.xml='foreign'
    Require ((Recover) -eq 'CommittedWarning') 'foreign task accepted'
  `),
]));

test('Windows startup: disabling during commit remains a conflict', t => probe(t,[
  startWorker('Committed'),
  worker('',String.raw`
    $live.activation.enabled=$false
    Reject {Recover} 'Unexpected integration state: activation'
    Require (!$events.Count) 'changed conflicting task'
  `),
]));

test('1C.4B: uncommitted settings edits remain conflicts and survive recovery', t => probe(t,[
  startWorker('Committed'),
  worker('',String.raw`
    $path=$env:CONFIG_DIR+'\apps.json'
    [IO.File]::WriteAllText($path,'concurrent edit')
    Reject {Recover} 'Unexpected integration state: config'
    Require ([IO.File]::ReadAllText($path) -ceq 'concurrent edit') 'concurrent edit lost'
    Require ((Get-RecoveryHistory $store $true)[0].state -eq 'Committing') 'conflict ignored'
  `),
]));

test('1C.4B: upgrade preserves edited seed and rechecks the new baseline after commit', t => probe(t, removalWorker('',String.raw`
  ${installationEngine.slice(installationEngine.indexOf('function Invoke-CheckedOperation'), installationEngine.indexOf('function Invoke-LockedSetup'))}
  $first=Prepare-Integration $false
  Invoke-InstallTransaction $first $true
  $path=$env:CONFIG_DIR+'\apps.json'
  $edit='{"apps":[],"settings":{}}'
  [IO.File]::WriteAllText($path+'.tmp',$edit)
  [IO.File]::Replace($path+'.tmp',$path,$path+'.old')
  $live.activation.enabled=$false
  $entries=@{'apps.json'=1}
  function New-ProtectedStage { return [IO.Directory]::CreateDirectory($env:FIXTURE+'\scratch').FullName }
  function Open-MenuDirectory { return [SetupOwnership]::Pin($env:FIXTURE,$false,$false) }
  function Get-Integrations { return @{registry=(Get-Registration);task=(With-Enabled $live.activation $live.activation.enabled)} }
  [IO.File]::WriteAllText($env:STAGE_EXE,'upgrade')
  function Invoke-Setup($destination,$history) {
    $root=$env:FIXTURE
    $next=Start-Preparation $destination $history $true LocalApplicationData $true
    Require ($next.record.kind -eq 'Upgrade') 'wrong operation'
    Require (!$next.inventory.task.enabled) 'disabled state not captured'
    Invoke-InstallTransaction $next $true
    return 0
  }
  Require ((Invoke-CheckedOperation $store (Get-RecoveryHistory $store)) -eq 0) 'user save blocked upgrade'
  Require ((Get-RecoveryHistory $store).Count -eq 2) 'upgrade not attempted'
  Require ((Recover) -eq 'Committed') 'upgrade failed'
  Require ([IO.File]::ReadAllText($path) -ceq $edit) 'settings overwritten'
  Check-Independent
`)));

test('1C.4B: stale registration cannot authorize replacing an unrelated legacy image', t => probe(t, integrated + String.raw`
  function Get-Integrations { return @{registry=@{values=@{Publisher=@{value='ThermSwitch Standalone'}}}} }
  Reject {Prepare-Integration} 'Unrecognized legacy image'
  Require (!$events.Count) 'quiesced unrelated installation'
  Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles.image) -eq 'old image') 'image lost'
`));

test('Windows ACL: menu and staged link resist replacement and rollback leaves a foreign link intact', t => probe(t, removalWorker('',String.raw`
  $menu=$env:FIXTURE+'\menu'
  $null=[IO.Directory]::CreateDirectory($menu)
  function Get-SetupRoot { return $menu }
  $pin=Open-MenuDirectory
  try {
    try { [IO.Directory]::Move($menu,$menu+'.other') } catch [IO.IOException] {}
    Require ([IO.Directory]::Exists($menu)) 'menu renamed under pin'
    $env:START_MENU=$menu+'\ThermSwitch.lnk'
    $tx=@{record=@{id='scratch'}}
    $digest=New-ShortcutSource $tx
    function Get-IntegrationValue($tx,$key) {
      $tmp=[IO.Directory]::GetFiles($menu,'*.tmp')
      Require ($tmp.Count -eq 1) 'missing staged link'
      try { [IO.File]::Delete($tmp[0]) } catch [IO.IOException] {}
      Require ([IO.File]::Exists($tmp[0])) 'staged link deleted'
      if ([IO.File]::Exists($env:START_MENU)) { return Get-Digest (Read-Bounded $env:START_MENU) }
    }
    Set-Shortcut $tx $digest $null
    [IO.File]::WriteAllText($tx.linkSource,'upgrade')
    $next=Get-Digest (Read-Bounded $tx.linkSource)
    Set-Shortcut $tx $next $digest
    Assert-Same (Get-Digest (Read-Bounded $env:START_MENU)) $next shortcut
    [IO.File]::WriteAllText($env:START_MENU,'foreign')
    Reject {Set-Shortcut $tx $null $next} 'shortcut'
    Require ([IO.File]::ReadAllText($env:START_MENU) -ceq 'foreign') 'deleted unrelated link'
  } finally { $pin.Dispose() }
`)));

function removalWorker(boundary: string, script: string) {
  return worker(boundary, String.raw`
    # Install only scratch bytes and mocked registrations through the generated functions.
    $adapterRead=(Get-Command Get-IntegrationValue).ScriptBlock
    $adapterWrite=(Get-Command Set-IntegrationValue).ScriptBlock
    $removeFile=(Get-Command Remove-OwnedObject).ScriptBlock
    $script:requests=0
    function New-ShortcutStream($temp,$rights) { return [IO.FileStream]::new($temp,'CreateNew',$rights,'Read',4096,'None') }
    function Write-Host($message) { $script:notice=$message }
    function Request-RemovalReset { $script:requests++; return !$resetFailure }
    function New-ShortcutSource($tx) {
      $tx.linkSource=$root+'\mock-link'
      [IO.File]::WriteAllText($tx.linkSource,'link')
      return Get-Digest (Read-Bounded $tx.linkSource)
    }
    function Get-IntegrationValue($tx,$key) {
      if ($key -eq 'shortcut') {
        if ([IO.File]::Exists($env:START_MENU)) { return Get-Digest (Read-Bounded $env:START_MENU) }
        return $null
      }
      if ($tx.record.operation -eq 'Uninstall' -and $key -in @('configDirectory','config')) { throw 'config access' }
      return & $adapterRead $tx $key
    }
    function Set-IntegrationValue($tx,$key,$value,$before) {
      if ($key -eq 'shortcut') { Set-Shortcut $tx $value $before; return }
      if ($key -eq 'registration' -and $tx.undoing) { $live.registration=$value; return }
      & $adapterWrite $tx $key $value $before
      if ($tx.record.state -eq 'Removing_Publisher' -and $removeFault -eq 'registry') { throw 'registry failure' }
      if ($tx.record.state -eq 'Restoring_Publisher' -and $removeFault -eq 'restore') { $live.Publisher=$null }
    }
    function Remove-OwnedObject($tx,$key) {
      & $removeFile $tx $key
      if ($key -eq 'icon' -and $removeFault -in @('file','restore')) { throw 'file failure' }
    }
    function Prepare-Removal {
      $script:boundarySaved=$script:boundary
      $script:boundary='none'
      $installed=Prepare-Integration
      Invoke-InstallTransaction $installed $true
      $script:boundary=$script:boundarySaved
      $events.Clear()
      if ($keep) { [IO.File]::WriteAllText($dir+'\diagnostic.log','keep me') }
      if ($foreign) { [IO.File]::WriteAllText($dir+'\'+$ownedFiles.removal,'foreign') }
      function Get-Integrations {
        $registry=Get-Registration
        $registry.extra=[bool]$keep
        return @{registry=$registry;task=(With-Enabled $live.activation $live.activation.enabled)}
      }
      return Start-Preparation $store (Get-RecoveryHistory $store) $false $null $null
    }
    function Check-RemovalRollback {
      Require ((Get-RecoveryHistory $store)[-1].state -eq 'RolledBack') 'rollback not verified'
      foreach ($key in $ownedFiles.Keys) {
        Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles[$key]) -eq ('new '+$key)) 'file not restored'
      }
      Require ($live.activation.enabled -and $live.Publisher.value -eq 'ThermSwitch Standalone') 'registration not restored'
      Require ([IO.File]::ReadAllText($env:START_MENU) -eq 'link') 'shortcut lost'
      Require (!$requests) 'firmware requested during rollback'
      Check-Independent
    }
    ${script}
  `);
}

test('1C.4A: committed removal preserves configuration and checks exit and firmware reporting', t => probe(t,
  removalWorker('',String.raw`
    $tx=Prepare-Removal
    Require ((Invoke-Removal $tx) -eq 0) 'exit code'
    Require ($notice -match 'Firmware state has not been verified') 'misleading reset message'
    Require ((Get-RecoveryHistory $store)[-1].state -eq 'Committed') 'commit'
    Require ($requests -eq 1 -and $events[0] -eq 'Quiescing' -and $events[1] -eq 'stop') 'operation order'
    Require (!$live.activation -and !$live.registration -and ![IO.File]::Exists($env:START_MENU)) 'integration residue'
    Require (![IO.Directory]::Exists($dir)) 'empty folder not removed'
    Require ([IO.File]::ReadAllText($env:CONFIG_DIR+'\apps.json') -eq 'existing settings') 'configuration lost'
    Require ((Recover) -eq 'Committed' -and $requests -eq 1) 'duplicate reset'
  `)));

test('1C.4A: unrelated content survives and firmware warning does not reverse commit', t => probe(t,
  removalWorker('',String.raw`
    $keep=$resetFailure=$true
    $tx=Prepare-Removal
    Require ((Invoke-Removal $tx) -eq 8) 'missing warning'
    Require ((Recover) -eq 'Committed') 'rollback after warning'
    Require ($live.registration -and !$live.Publisher) 'key with unrelated data lost'
    Require ([IO.File]::ReadAllText($dir+'\diagnostic.log') -eq 'keep me') 'log lost'
    Check-Independent
  `)));

for (const fault of ['file','registry']) {
  test('1C.4A: verified rollback after partial '+fault+' removal', t => probe(t,removalWorker('',String.raw`
    $removeFault='${fault}'
    $tx=Prepare-Removal
    Require ((Invoke-Removal $tx) -eq 5) 'rollback exit'
    Check-RemovalRollback
  `)));
}

test('1C.4A: failed restoration retains the only backups and blocks retry', t => probe(t,removalWorker('',String.raw`
  $removeFault='restore'
  $tx=Prepare-Removal
  Reject {Invoke-Removal $tx} 'rollback failed'
  Require ((Read-Transaction $tx.folder $tx.record.id).state -eq 'RecoveryRequired') 'false rollback'
  Require ([IO.File]::ReadAllText($tx.folder+'\icon') -eq 'new icon') 'missing backup'
  Reject {Recover} 'Manual recovery'
`)));

test('1C.4A: changed installed companion blocks removal before shutdown', t => probe(t,removalWorker('',String.raw`
  $foreign=$true
  Reject {Prepare-Removal} 'Unrecognized installed file'
  Require (!$events.Count -and $live.activation.enabled) 'unsafe shutdown'
  Require ([IO.File]::ReadAllText($dir+'\'+$ownedFiles.removal) -eq 'foreign') 'foreign data lost'
`)));

test('1C.4A: interruption during removal and rollback resumes in fresh workers', t => probe(t,[
  removalWorker('Removed_directory','$tx=Prepare-Removal; Invoke-Removal $tx'),
  removalWorker('Restored_icon','Recover'),
  removalWorker('','Require ((Recover) -eq "RolledBack") "resume"; Check-RemovalRollback; Require ((Recover) -eq "RolledBack") "repeat"'),
]));

test('1C.4A: shared installation lock excludes an independent removal worker', t => probe(t,removalWorker('',String.raw`
  $child = '& { try { $s=[IO.File]::Open(($env:FIXTURE+''\store\transaction.lock''),''Open'',''ReadWrite'',''None''); $s.Dispose(); exit 1 } catch { if (($_.Exception.GetBaseException().HResult -band 65535) -eq 32) { exit 7 }; exit 2 } }'
  & ($PSHOME+'\powershell.exe') -NoProfile -NonInteractive -Command $child
  Require ($LASTEXITCODE -eq 7 -and !(Enter-RecoveryLock $store)) 'lock contention'
`)));
