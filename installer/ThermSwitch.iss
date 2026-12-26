[Setup]
SetupLogging=yes
AppId=ThermSwitchG15
AppName=ThermSwitch
AppVersion=1.6.0
VersionInfoVersion=1.6.0.0
VersionInfoProductVersion=1.6.0.0
DefaultDirName={autopf}\ThermSwitch
DisableDirPage=yes
UsePreviousAppDir=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
AppMutex=Global\ThermSwitchG15_SingleInstance
CloseApplications=no
RestartApplications=no
SetupIconFile=ThermSwitch.ico
UninstallDisplayIcon={app}\ThermSwitchG15.exe
OutputDir=build
OutputBaseFilename=ThermSwitch-Setup

[Files]
Source: "build\ThermSwitchG15.exe"; DestDir: "{app}"; Flags: replacesameversion

[Icons]
Name: "{commonprograms}\ThermSwitch"; Filename: "{app}\ThermSwitchG15.exe"; WorkingDir: "{app}"

[Tasks]
#if Startup == "1"
Name: "startup"; Description: "Register elevated tray startup at sign-in"
#else
Name: "startup"; Description: "Register elevated tray startup at sign-in"; Flags: unchecked
#endif

[Code]
const
  TaskName = 'ThermSwitchG15';

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  if CompareText(ExpandConstant('{app}'), ExpandConstant('{autopf}\ThermSwitch')) <> 0 then
    Result := 'Install only in Program Files\ThermSwitch.'
  else if FileExists(ExpandConstant('{app}\Uninstall-ThermSwitchG15.bat')) or
    RegKeyExists(HKLM, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\ThermSwitchG15') then
    Result := 'Follow the one-time manual migration in the repository README before installing.';
end;

procedure CreateStartupTask(Xml: String);
var
  Path, Detail: String;
  FileSystem, Stream: Variant;
  Output: TExecOutput;
  Code, I: Integer;
begin
  { Keep elevated input in the protected installation directory. No /F overwrite. }
  Path := GenerateUniqueName(ExpandConstant('{app}'), '.xml');
  { Preserve Task Scheduler's UTF-16 declaration and write UTF-16LE with a BOM. }
  FileSystem := CreateOleObject('Scripting.FileSystemObject');
  Stream := FileSystem.CreateTextFile(Path, False, True);
  try
    try
      Stream.Write(Xml);
    finally
      Stream.Close();
    end;
    if not ExecAndCaptureOutput(ExpandConstant('{sys}\schtasks.exe'),
      '/Create /TN "' + TaskName + '" /XML "' + Path + '"', ExpandConstant('{sys}'),
      SW_HIDE, ewWaitUntilTerminated, Code, Output) then
      RaiseException('Cannot start schtasks.exe: ' + SysErrorMessage(Code));
    if Code <> 0 then begin
      Detail := 'schtasks.exe exited with code ' + IntToStr(Code);
      for I := 0 to GetArrayLength(Output.StdErr) - 1 do
        Detail := Detail + #13#10 + Output.StdErr[I];
      for I := 0 to GetArrayLength(Output.StdOut) - 1 do
        Detail := Detail + #13#10 + Output.StdOut[I];
      RaiseException(Detail);
    end;
  finally
    if FileExists(Path) and not DeleteFile(Path) then Log('Could not remove ' + Path);
  end;
end;

type
  TAccountSid = record
    Data: array[0..16] of Cardinal; { SECURITY_MAX_SID_SIZE = 68 bytes }
  end;

function LookupUser(System: NativeUInt; Name: String; var Sid: TAccountSid;
  var SidBytes: Cardinal; Domain: String; var DomainChars, Kind: Cardinal): Boolean;
  external 'LookupAccountNameW@advapi32.dll stdcall';
function SameSid(var A, B: TAccountSid): Boolean;
  external 'EqualSid@advapi32.dll stdcall';
function ParseSid(Text: String; var Sid: NativeUInt): Boolean;
  external 'ConvertStringSidToSidW@advapi32.dll stdcall';
function SameParsedSid(var A: TAccountSid; B: NativeUInt): Boolean;
  external 'EqualSid@advapi32.dll stdcall';
function FreeSidBuffer(Buffer: NativeUInt): NativeUInt;
  external 'LocalFree@kernel32.dll stdcall';

function ResolveUser(Name: String; var Sid: TAccountSid): Boolean;
var
  Bytes, Chars, Kind: Cardinal;
  Domain: String;
begin
  Bytes := 68;
  Chars := 256;
  Domain := StringOfChar(' ', Chars);
  Result := (Name <> '') and LookupUser(0, Name, Sid, Bytes, Domain, Chars, Kind) and (Kind = 1);
end;

function MatchesAccount(UserId, Account: String): Boolean;
var
  Expected, Actual: TAccountSid;
  Parsed: NativeUInt;
begin
  Result := False;
  if not ResolveUser(Account, Expected) then Exit;
  if Pos('S-1-', UserId) = 1 then begin
    if not ParseSid(UserId, Parsed) then Exit;
    try
      Result := SameParsedSid(Expected, Parsed);
    finally
      FreeSidBuffer(Parsed);
    end;
  end else if ResolveUser(UserId, Actual) then
    Result := SameSid(Expected, Actual);
end;

procedure ConfigureStartup(Wanted: Boolean);
var
  Service, Folder, Jobs, Job, Def, Trigger, Action: Variant;
  Info, Principal, Settings, Triggers, Actions: Variant;
  Account, Exe, Marker, Step, Detail: String;
  Found: Boolean;
  I: Integer;
begin
  try
    Step := 'connect to Task Scheduler';
    Log('ThermSwitch startup requested: ' + IntToStr(Ord(Wanted)));
    Service := CreateOleObject('Schedule.Service');
    Service.Connect();
    Step := 'identify the connected account';
    Account := String(Service.ConnectedDomain) + '\' + String(Service.ConnectedUser);
    Marker := 'ThermSwitchG15/Inno/' + Account;
    Exe := ExpandConstant('{app}\ThermSwitchG15.exe');
    Step := 'enumerate root tasks';
    Folder := Service.GetFolder('\');
    Jobs := Folder.GetTasks(1);  { Include hidden tasks. }
    Found := False;
    for I := 1 to Jobs.Count do begin
      Job := Jobs.Item(I);
      if CompareText(Job.Name, TaskName) = 0 then begin
        Found := True;
        Step := 'check existing task ownership';
        Def := Job.Definition;
        if (Def.RegistrationInfo.Source <> Marker) or (Def.Actions.Count <> 1) or
           (Def.Principal.LogonType <> 3) or (Def.Triggers.Count <> 1) then
          RaiseException('Unrecognized startup task. Left unchanged.');
        Action := Def.Actions.Item(1);
        Trigger := Def.Triggers.Item(1);
        if (CompareText(Action.Path, Exe) <> 0) or (Action.Arguments <> '--tray') or
           not MatchesAccount(Def.Principal.UserId, Account) or
           not MatchesAccount(Trigger.UserId, Account) then
          RaiseException('Changed startup task. Left unchanged.');
        { Preserve the enabled/disabled preference on upgrades. }
        if not Wanted then begin
          Step := 'remove verified startup task';
          Folder.DeleteTask(TaskName, 0);
          Exit;
        end;
        Break;
      end;
    end;
    if not Wanted then Exit;
    if not Found then begin
      Step := 'create task definition';
      Def := Service.NewTask(0);
      Info := Def.RegistrationInfo;
      Info.Source := Marker;
      Step := 'set interactive principal and highest privileges';
      Principal := Def.Principal;
      Principal.UserId := Account;
      Principal.LogonType := 3;
      Principal.RunLevel := 1;
      Step := 'set user logon trigger';
      Triggers := Def.Triggers;
      Trigger := Triggers.Create(9);
      Trigger.UserId := Account;
      Step := 'set tray action';
      Actions := Def.Actions;
      Action := Actions.Create(0);
      Action.Path := Exe;
      Action.Arguments := '--tray';
      Action.WorkingDirectory := ExpandConstant('{app}');
      Step := 'set battery and execution settings';
      Settings := Def.Settings;
      Settings.DisallowStartIfOnBatteries := False;
      Settings.StopIfGoingOnBatteries := False;
      Settings.ExecutionTimeLimit := 'PT0S';
      Settings.MultipleInstances := 2;
      Step := 'register interactive task with schtasks.exe';
      CreateStartupTask(Def.XmlText);
    end;
    Step := 'read back startup task';
    Job := Folder.GetTask(TaskName);
    Def := Job.Definition;
    Principal := Def.Principal;
    Settings := Def.Settings;
    if (Def.RegistrationInfo.Source <> Marker) or (Def.Actions.Count <> 1) or
       (Def.Triggers.Count <> 1) or ((not Found) and (not Job.Enabled)) then
      RaiseException('Unexpected task structure or enabled state.');
    Step := 'verify user and logon trigger';
    Trigger := Def.Triggers.Item(1);
    if (Principal.LogonType <> 3) or (Principal.RunLevel <> 1) or
       not MatchesAccount(Principal.UserId, Account) or (Pos('<LogonTrigger', Def.XmlText) = 0) or
       (not Trigger.Enabled) or not MatchesAccount(Trigger.UserId, Account) then
      RaiseException('Principal or trigger mismatch.');
    Step := 'verify tray action and power settings';
    Action := Def.Actions.Item(1);
    if (CompareText(Action.Path, Exe) <> 0) or
       (Action.Arguments <> '--tray') or (CompareText(Action.WorkingDirectory, ExpandConstant('{app}')) <> 0) or
       Settings.DisallowStartIfOnBatteries or Settings.StopIfGoingOnBatteries or
       (Settings.ExecutionTimeLimit <> 'PT0S') or (Settings.MultipleInstances <> 2) then
      RaiseException('Action or settings mismatch.');
    Log('ThermSwitch startup task verified.');
  except
    Detail := 'ThermSwitch startup failed at step "' + Step + '". ' + GetExceptionMessage;
    Log(Detail);
    if Wanted then Detail := Detail + #13#10 + 'You can still start ThermSwitch from the Start menu.';
    MsgBox(Detail + #13#10 + 'Check ThermSwitchG15 in Task Scheduler.', mbError, MB_OK);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then ConfigureStartup(WizardIsTaskSelected('startup'));
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then ConfigureStartup(False);
end;
