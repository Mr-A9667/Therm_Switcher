[Setup]
AppId=ThermSwitchG15
AppName=ThermSwitch
AppVersion=1.5.0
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

procedure ConfigureStartup(Wanted: Boolean);
var
  Service, Folder, Jobs, Job, Def, Trigger, Action: Variant;
  Account, Exe, Marker: String;
  I: Integer;
begin
  try
    Service := CreateOleObject('Schedule.Service');
    Service.Connect();
    Account := Service.ConnectedDomain + '\' + Service.ConnectedUser;
    Marker := 'ThermSwitchG15/Inno/' + Account;
    Exe := ExpandConstant('{app}\ThermSwitchG15.exe');
    Folder := Service.GetFolder('\');
    Jobs := Folder.GetTasks(1);  { Include hidden tasks. }
    for I := 1 to Jobs.Count do begin
      Job := Jobs.Item(I);
      if CompareText(Job.Name, TaskName) = 0 then begin
        Def := Job.Definition;
        if (Def.RegistrationInfo.Source <> Marker) or (Def.Actions.Count <> 1) or
           (Def.Principal.LogonType <> 3) or (Def.Triggers.Count <> 1) then
          RaiseException('Unrecognized startup task. Left unchanged.');
        Action := Def.Actions.Item(1);
        Trigger := Def.Triggers.Item(1);
        if (CompareText(Action.Path, Exe) <> 0) or (Action.Arguments <> '--tray') or
           (CompareText(Trigger.UserId, Def.Principal.UserId) <> 0) then
          RaiseException('Changed startup task. Left unchanged.');
        { Preserve the enabled/disabled preference on upgrades. }
        if not Wanted then Folder.DeleteTask(TaskName, 0);
        Exit;
      end;
    end;
    if not Wanted then Exit;
    Def := Service.NewTask(0);
    Def.RegistrationInfo.Source := Marker;
    Def.Principal.UserId := Account;
    Def.Principal.LogonType := 3;  { Interactive token, no password. }
    Def.Principal.RunLevel := 1;   { Highest available. }
    Trigger := Def.Triggers.Create(9);
    Trigger.UserId := Account;
    Action := Def.Actions.Create(0);
    Action.Path := Exe;
    Action.Arguments := '--tray';
    Action.WorkingDirectory := ExpandConstant('{app}');
    Def.Settings.DisallowStartIfOnBatteries := False;
    Def.Settings.StopIfGoingOnBatteries := False;
    Def.Settings.ExecutionTimeLimit := 'PT0S';
    Def.Settings.MultipleInstances := 2;
    Folder.RegisterTaskDefinition(TaskName, Def, 2, Account, '', 3);  { Create only. }
  except
    MsgBox('Check ThermSwitch startup in Task Scheduler. ' + GetExceptionMessage, mbError, MB_OK);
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
