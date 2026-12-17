import { sha256 } from './sha256';
import { installationEngine } from './engine';

const encode = (text: string) => new TextEncoder().encode(text);
const crlf = (text: string) => text.replace(/\r?\n/g, '\r\n');
const limits = {
  'engine.ps1': 131072,
  'operations.cmd': 131072,
  'ThermSwitchG15.cs': 2097152,
  'apps.json': 131072,
  'Uninstall-ThermSwitchG15.bat': 131072,
} as const;

export function checkInitialConfig(json: string): void {
  const size = encode(crlf(json)).length;
  if (size > limits['apps.json']) {
    throw new Error('Initial apps.json is ' + size + ' UTF-8 bytes. The limit is 131072 bytes (128 KiB). ' +
      'Shorten rule names or reduce the rule set before exporting. Your rules have not been changed.');
  }
}

// One physical cmd line. Only this fixed verifier crosses UAC, never a command
// read from the download path. Paths travel as data, not as shell fragments.
// The format is CRLF UTF-8. Hash the whole file with the pin slot zero-filled.
const verifier = String.raw`
param($pathToken,$expected,$requester,$execute);
$ErrorActionPreference='Stop';
try {
  $system=[Environment]::SystemDirectory;
  [Environment]::CurrentDirectory=$system;
  $env:PSModulePath=$PSHOME+'\Modules';
  Set-Location -LiteralPath $system;
  $id=[Security.Principal.WindowsIdentity]::GetCurrent();
  if($id.User.Value -cne $requester){throw 'Use the same Windows account for elevation.'};
  if($execute -and -not ([Security.Principal.WindowsPrincipal]::new($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator access required.'};
  $utf=[Text.UTF8Encoding]::new($false,$true);
  $path=$utf.GetString([Convert]::FromBase64String($pathToken));
  if($path -notmatch '^[a-z]:\\' -or ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint)){throw 'Use a local regular installer file.'};
  $file=[IO.File]::Open($path,'Open','Read','Read');
  try {
    $length=$file.Length;
    if($length -lt 1 -or $length -gt 4194304){throw 'Invalid package size.'};
    $bytes=[IO.BinaryReader]::new($file).ReadBytes([int]$length);
    if($bytes.Length -ne $length -or $file.Length -ne $length){throw 'Package changed.'}
  } finally {$file.Dispose()};
  $sha=[Security.Cryptography.SHA256]::Create();
  function Digest([byte[]]$data){[BitConverter]::ToString($sha.ComputeHash($data)).Replace('-','').ToLowerInvariant()};
  $slot=__OFFSET__;
  if($utf.GetString($bytes,$slot,64) -cne $expected){throw 'Package identity changed.'};
  [Array]::Copy($utf.GetBytes(('0'*64)),0,$bytes,$slot,64);
  if((Digest $bytes) -cne $expected){throw 'Package integrity check failed.'};
  $pos=__BODY__;
  if($utf.GetString($bytes,$pos-8,8) -cne (':::TS1'+[char]13+[char]10)){throw 'Invalid package framing.'};
  $entries=@{};
  foreach($pair in @(__SCHEMA__)){
    $spec=$pair.Split(':');
    $name=$spec[0];
    $nl=[Array]::IndexOf($bytes,[byte]10,$pos);
    if($nl -le $pos -or $nl-$pos -gt 128 -or $bytes[$nl-1] -ne 13){throw 'Invalid entry framing.'};
    $line=$utf.GetString($bytes,$pos,$nl-$pos-1);
    if($line -cnotmatch '\A([A-Za-z0-9.-]+) ([1-9][0-9]{0,6}) ([0-9a-f]{64})\z'){throw 'Invalid entry header.'};
    $pos=$nl+1;
    $n=[int]$Matches[2];
    if($Matches[1] -cne $name -or $n -gt [int]$spec[1] -or $pos+$n -gt $bytes.Length){throw ('Missing or invalid '+$name)};
    $data=[byte[]]::new($n);
    [Array]::Copy($bytes,$pos,$data,0,$n);
    if((Digest $data) -cne $Matches[3]){throw ('Invalid digest for '+$name)};
    $null=$utf.GetCharCount($data);
    $entries[$name]=$data;
    $pos+=$n
  };
  $sha.Dispose();
  if($pos -ne $bytes.Length){throw 'Unexpected package data.'};
  if($execute){
    $engine=[scriptblock]::Create($utf.GetString($entries['engine.ps1']));
    $result=& $engine $entries;
    if($result -isnot [int]){throw 'Missing engine result.'};
    exit $result
  }
} catch {[Console]::Error.WriteLine($_.Exception.Message);exit 1}
`;

const requestElevation = String.raw`
$ErrorActionPreference='Stop';
try {
  $token=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($env:TS_FILE));
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;
  & $verify $token $pin $sid $false;
  $q=[char]39;
  $argsText='& {'+$verify.ToString()+'} '+$q+$token+$q+' '+$q+$pin+$q+' '+$q+$sid+$q+' $true';
  $system=[Environment]::SystemDirectory;
  $info=[Diagnostics.ProcessStartInfo]::new();
  $info.FileName=$system+'\WindowsPowerShell\v1.0\powershell.exe';
  $info.WorkingDirectory=$system;
  $info.Arguments='-NoLogo -NoProfile -NonInteractive -Command '+[char]34+$argsText+[char]34;
  $info.UseShellExecute=$true;
  $info.Verb='runas';
  $child=[Diagnostics.Process]::Start($info);
  $child.WaitForExit();
  $code=$child.ExitCode;
  $child.Dispose();
  if($code -ne 0){
    $hint=@{2='Compilation failed.';5='Changes rolled back.';6='Setup stopped. Preserve recovery files in ProgramData\ThermSwitchInstaller.';7='Another setup is running.';8='Committed with warnings. Check installed state.';90='Development build. Setup disabled.'};
    [Console]::Error.WriteLine('ThermSwitch setup exited with code '+$code+'. '+$hint[$code])
  };
  exit $code
} catch {
  $reason=$_.Exception.GetBaseException();
  [Console]::Error.WriteLine($reason.Message);
  if($reason -is [ComponentModel.Win32Exception] -and $reason.NativeErrorCode -eq 1223){exit 1223};
  exit 1
}
`;

export function buildLauncher(operations: string, install?: { source: string; json: string; uninstall: string }): string {
  if (install) checkInitialConfig(install.json);
  const entries: [keyof typeof limits, string][] = [
    ['engine.ps1', installationEngine],
    ['operations.cmd', operations],
  ];
  if (install) entries.push(['ThermSwitchG15.cs', install.source], ['apps.json', install.json],
    ['Uninstall-ThermSwitchG15.bat', install.uninstall]);
  const body = entries.map(([name, content]) => {
    const text = crlf(content);
    const bytes = encode(text);
    if (!bytes.length || bytes.length > limits[name]) throw new Error('Invalid package size for ' + name);
    return name + ' ' + bytes.length + ' ' + sha256(bytes) + '\r\n' + text;
  }).join('');
  const schema = entries.map(([name]) => "'" + name + ':' + limits[name] + "'").join(',');
  // Release the installed folder before waiting for the elevated removal worker.
  // TS_FILE has already captured the absolute path for snapshot verification.
  const leaveInstalledFolder = install ? '' : 'cd /d "%__APPDIR__%" || exit /b 1\n';
  const prefix = crlf(String.raw`@echo off
setlocal DisableDelayedExpansion
set "TS_FILE=%~f0"
set "ERRORLEVEL="
setlocal EnableDelayedExpansion
set "__APPDIR__="
${leaveInstalledFolder}set "TS_SYSTEM=%__APPDIR__%"
if exist "%__APPDIR__%..\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "TS_SYSTEM=%__APPDIR__%..\Sysnative\"
set "PSModulePath=%TS_SYSTEM%WindowsPowerShell\v1.0\Modules"
"%TS_SYSTEM%WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$pin='`);
  const command = ("';$verify={" + verifier.replace('__SCHEMA__', schema) + '};' + requestElevation)
    .replace(/\s*\r?\n\s*/g, ' ').replace('__OFFSET__', String(prefix.length));
  if (/["%!]/.test(command) || command.length > 7600) throw new Error('Invalid bootstrap command.');
  const tail = command + '" & exit /b !errorlevel!\r\n:::TS1\r\n';
  // Fixed-width decimal offset keeps the bootstrap length independent of the value.
  const offset = prefix.length + 64 + tail.length - '__BODY__'.length + 6;
  const rest = tail.replace('__BODY__', String(offset).padStart(6, '0')) + body;
  return prefix + sha256(encode(prefix + '0'.repeat(64) + rest)) + rest;
}
