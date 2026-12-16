import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS, SEED_APP_RULES } from '../types';
import { generateWindowsInstallerBatchFile, generateWindowsUninstallerBatchFile } from './scriptGenerator';
import { recovery } from './installer/recovery';

const ps = path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const config = { settings: DEFAULT_SETTINGS, rules: SEED_APP_RULES };

test('1C.2: both packages acquire the same lock before inspection and prepare before handoff', () => {
  for (const batch of [generateWindowsInstallerBatchFile(config), generateWindowsUninstallerBatchFile()]) {
    const engine = batch.slice(batch.indexOf('param([hashtable]$entries)'), batch.indexOf('\r\noperations.cmd '));
    assert.ok(engine.includes(recovery.replace(/\r?\n/g, '\r\n')));
    assert.match(engine, /Enter-RecoveryLock \$root[\s\S]+Get-RecoveryHistory \$root[\s\S]+return Invoke-Setup[\s\S]+lock\.Dispose/);
    assert.match(engine, /Start-Preparation \$root[\s\S]+Process\]::Start[\s\S]+Complete-Preparation/);
    assert.doesNotMatch(engine, /FIXTURE|TEST_ROOT|test-redirection/i);
  }
});

function probe(t: test.TestContext, body: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Let transaction folders inherit the sandbox's normal scratch permissions.
  fs.writeFileSync(path.join(dir, 'functions.txt'), recovery.replace(
    'CreateDirectory($folder,(New-RecoveryPolicy))', 'CreateDirectory($folder)'));
  fs.writeFileSync(path.join(dir, 'case.txt'), body);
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
  const result = execFileSync(ps, ['-NoProfile','-NonInteractive','-Command',runner], {
    encoding: 'utf8', env: { ...process.env, FIXTURE: dir }, timeout: 30000,
  });
  assert.equal(result.trim(), 'OK');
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
  Write-Journal $p.folder $p.record 'Returned'
  $h=Get-RecoveryHistory $store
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
