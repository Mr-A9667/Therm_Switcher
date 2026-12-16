import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExportView } from '../components/ExportView';
import { DEFAULT_SETTINGS, SEED_APP_RULES } from '../types';
import {
  generateWindowsInstallerBatchFile as installer, generateWindowsUninstallerBatchFile as uninstaller,
  generateAppsJsonConfig, generatePackageZipBytes, generateCSharpTrayApp,
} from './scriptGenerator';

const config = { settings: DEFAULT_SETTINGS, rules: SEED_APP_RULES };
const windows = (text: string) => text.replace(/\r?\n/g, '\r\n');
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

test('1C.1: no adjacent installation source or elevation of the mutable batch file', () => {
  const batch = installer(config);
  assert.equal(batch.includes('inst_use_local'), false);
  assert.equal(batch.includes('SRC_DIR'), false);
  assert.equal(batch.includes('-FilePath $env:SELF_BAT'), false);
  assert.match(batch, /:::TS1\r\nengine\.ps1 /);
});

test('1C.1: initial configuration uses exact on-disk UTF-8 bytes, retains all oversized data', () => {
  for (const fill of ['x', '\u4e2d']) {
    const rule = { ...config.rules[0], enabled: false, name: '' };
    const draft = { ...config, rules: [rule] };
    const room = 131072 - Buffer.byteLength(windows(generateAppsJsonConfig(draft)));
    const width = Buffer.byteLength(fill);
    rule.name = fill.repeat(Math.floor(room / width)) + 'x'.repeat(room % width);
    assert.equal(Buffer.byteLength(windows(generateAppsJsonConfig(draft))), 131072);
    assert.ok(installer(draft));
    rule.name += 'x';
    const before = JSON.stringify(draft);
    for (const generate of [installer, generatePackageZipBytes]) {
      assert.throws(() => generate(draft), /131073.*131072/);
    }
    const html = renderToStaticMarkup(createElement(ExportView, { config: draft, onAcknowledge: () => {} }));
    assert.match(html, /131073.*131072/);
    assert.doesNotMatch(html, /download-package-zip/);
    assert.equal(JSON.stringify(draft), before);
    assert.equal(JSON.parse(generateAppsJsonConfig(draft)).apps[0].name, rule.name);
  }
});

const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const ps = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const pinPattern = /\$pin='([0-9a-f]{64})'/;
function reseal(text: string) {
  const empty = text.replace(pinPattern, "$pin='" + '0'.repeat(64) + "'");
  return empty.replace(pinPattern, "$pin='" + sha(empty) + "'");
}
function scratch(t: test.TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-1c-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function command(batch: string) {
  return batch.match(/ -Command "([^"]+)" & exit \/b !errorlevel!\r\n:::TS1/)![1];
}
const powershell = (code: string, env: NodeJS.ProcessEnv) =>
  execFileSync(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', code],
    { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 30000 });

test('1C.1: PowerShell 5.1 parses and verifies both packages and rejects changed framing and payloads', t => {
  const dir = scratch(t);
  const source = installer(config);
  const good = uninstaller();
  const start = source.indexOf('engine.ps1 ', source.indexOf(':::TS1\r\n'));
  const next = source.indexOf('operations.cmd ', start);
  const entry = source.slice(start, next);
  assert.ok(start > 0 && next > start);
  assert.equal(reseal(source) === source, true);
  assert.equal(reseal(good) === good, true);
  // Recompute the outer digest independently to test the inner checks too.
  const samples = [
    source,
    source.replace('New-ProtectedStage', 'New-UntrustedStage'),
    source.replace('WinVerifyTrust', 'WinVerifyTrusX'),
    source.replace('@echo off', '@echo  ff'),
    reseal(source.replace(entry, '')),
    reseal(source.replace(entry, entry + entry)),
    reseal(source.replace(entry, entry.replace('engine.ps1', 'unknown.ps'))),
    reseal(source.replace(entry, entry.replace(/ \d+ /, ' 1 '))),
    reseal(source.replace(entry, entry.replace(/[a-f0-9]{64}/, '0'.repeat(64)))),
    reseal(source.slice(0, -1)),
    reseal(source + 'trailing'),
    reseal(source.replace(':::TS1\r\n', ':::TS2\r\n')),
    reseal(source.replace(entry, entry.replace('engine.ps1 ', 'engine.ps1  '))),
    'X'.repeat(4194305),
  ];
  for (const [i, s] of samples.entries()) fs.writeFileSync(path.join(dir, i+'.data'), s);
  fs.writeFileSync(path.join(dir, 'remove.data'), good);
  for (const file of ['ThermSwitchG15.cs','apps.json','ThermSwitchG15.ps1','Uninstall-ThermSwitchG15.bat']) {
    fs.writeFileSync(path.join(dir, file), 'INVALID ADJACENT FILE');
  }
  // Instrument the actual verifier in memory. Replace its execution branch with a
  // data return and its process exit with a throw. Never invoke setup or RunAs.
  const checks = [source, good].map((s, idx) => {
    const body = command(s);
    assert.ok(body.includes('if($execute){') && body.includes('$engine=[scriptblock]'));
    const probe = body.slice(0, body.indexOf('if($execute){')) + 'return $entries } catch {throw} };';
    return probe + '\n' + (idx === 0 ? '$files=Check "0.data" $pin; ' : '$files=Check "remove.data" $pin; ') +
      '$tokens=$null;$errors=$null; $text=[Text.Encoding]::UTF8.GetString($files["engine.ps1"]);' +
      '$null=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);' +
      'if($errors.Count){throw ($errors|Out-String)};' +
      (idx === 0 ? '$files["ThermSwitchG15.cs"].Length; $files["apps.json"].Length;' : 'if($files.Count -ne 2){throw "wrong entries"};');
  });
  const script = [
    "$ErrorActionPreference='Stop'",
    'function Check($name,$expectedPin){$token=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([IO.Path]::Combine($env:FIXTURE,$name))); & $verify $token $expectedPin ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value) $false}',
    checks[0],
    ...samples.slice(1).map((s,i) => "try {$null=Check '"+(i+1)+".data' '"+(s.match(pinPattern)?.[1] ?? '0'.repeat(64))+"'; throw 'accepted "+i+"'} catch {if($_.Exception.Message -like 'accepted *'){throw}}"),
    checks[1],
  ].join('\n');
  const result = powershell(script, { FIXTURE: dir }).trim().split(/\s+/);
  assert.deepEqual(result, [generateCSharpTrayApp(config), generateAppsJsonConfig(config)].map(t => String(Buffer.byteLength(windows(t)))));
});


test('1C.1: inert launcher propagates child status, cancellation and rejection between reads', t => {
  const dir = path.join(scratch(t), "a & (b) %TEMP% !^ [x] O'Brien \u6e38\u620f");
  fs.mkdirSync(dir);
  const header = uninstaller().split(':::TS1\r\n')[0] + ':::TS1\r\n';
  const frame = (name: string, data: string) => name+' '+Buffer.byteLength(data)+' '+sha(data)+'\r\n'+data;
  // No real engine, operations or elevation in this fixture. Only the child
  // transport, snapshot verification and exit handling are exercised.
  const inert = header.replace("$info.Verb='runas';", "$info.UseShellExecute=$false;")
    .replace('if($execute -and -not (', 'if($false -and -not (');
  assert.doesNotMatch(inert, /runas|Invoke-Setup/i);
  const run = (prefix: string, code: number) => {
    const body = frame('engine.ps1', 'param($entries)\r\nreturn 17\r\n') +
      frame('operations.cmd', 'inert\r\n');
    const offset = Buffer.byteLength(prefix);
    const text = reseal(prefix.replace(/\$pos=\d{6};/, '$pos='+String(offset).padStart(6,'0')+';') + body);
    fs.writeFileSync(path.join(dir, 'mock.bat'), text);
    const result = spawnSync(path.join(system, 'cmd.exe'), ['/d','/v:off','/c','mock.bat','ignored'], {
      cwd: dir, encoding: 'utf8', timeout: 20000,
      env: { ...process.env, TS_FILE: 'invalid', __APPDIR__: 'untrusted', TS_SYSTEM: 'untrusted', ERRORLEVEL: '0' },
    });
    assert.ifError(result.error);
    assert.equal(result.status, code, result.stderr + result.stdout);
  };
  run(inert,17);
  run(inert.replace('$verify.ToString()', "$verify.ToString().Replace('$id.User.Value -cne $requester', '$true')"),1);
  run(inert.replace('$child=[Diagnostics.Process]::Start($info);', 'throw [ComponentModel.Win32Exception]::new(1223);'),1223);
  run(inert.replace('$child=[Diagnostics.Process]::Start($info);',
    "[IO.File]::AppendAllText($env:TS_FILE,'changed');$child=[Diagnostics.Process]::Start($info);"),1);
});


test('1C.1: isolated engine stages exact bytes and compiles from scratch without adjacent dependencies', t => {
  const dir = scratch(t);
  const draft = { ...config, rules: [{ ...config.rules[0], name: 'Demo \u6e38\u620f' }] };
  const batch = installer(draft);
  const engineHeader = batch.indexOf('engine.ps1 ', batch.indexOf(':::TS1\r\n'));
  const start = batch.indexOf('\r\n', engineHeader) + 2;
  const engine = batch.slice(start, batch.indexOf('operations.cmd ', start));
  // Run only the two staging/compilation functions and the icon helper.
  const functions = engine.slice(engine.indexOf('function Write-VerifiedEntry'), engine.indexOf('function Invoke-Setup'));
  assert.doesNotMatch(functions, /Invoke-Setup|New-ProtectedStage|runas|operations\.cmd/i);
  const source = windows(generateCSharpTrayApp(draft));
  fs.writeFileSync(path.join(dir, 'source.data'), source);
  const probe = [
    "$ErrorActionPreference='Stop'",
    functions,
    'Set-Location -LiteralPath $env:FIXTURE',
    '[Environment]::CurrentDirectory=$env:FIXTURE',
    "$env:STAGE_EXE=$env:FIXTURE+'\\ThermSwitchG15.exe'",
    "$env:STAGE_ICO=$env:FIXTURE+'\\ThermSwitch.ico'",
    "$data=[IO.File]::ReadAllBytes($env:FIXTURE+'\\source.data')",
    "Write-VerifiedEntry $env:FIXTURE 'ThermSwitchG15.cs' $data",
    'Build-Application $env:FIXTURE',
  ].join('\n');
  powershell(probe, { FIXTURE: dir });
  assert.equal(sha(fs.readFileSync(path.join(dir,'ThermSwitchG15.cs'))), sha(source));
  assert.ok(fs.statSync(path.join(dir,'ThermSwitchG15.exe')).size > 0);
  assert.match(fs.readFileSync(path.join(dir,'ThermSwitchG15.manifest'),'utf8'), /requireAdministrator/);
});
