#ifndef MyAppVersion
  #define MyAppVersion "0.3.0"
#endif
#ifndef StageDir
  #define StageDir "..\..\..\dist-installers\windows\stage"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\..\dist-installers"
#endif
#define MyAppName "Rume"
#define MyAppPublisher "Habiff"
#define MyAppURL "https://habiff.si/rume"
#define MyAppExeName "rume.cmd"

[Setup]
AppId={{8C5C39E5-F548-4A4A-86E6-F0C65B0A3D11}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL=https://github.com/Habiff/rume/issues
AppUpdatesURL=https://github.com/Habiff/rume/releases
DefaultDirName={localappdata}\Programs\Rume
DefaultGroupName=Rume
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#OutputDir}
OutputBaseFilename=Rume-{#MyAppVersion}-windows-x64-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName=Rume
UninstallDisplayIcon={app}\rume.ico
LicenseFile=..\..\..\LICENSE
SetupIconFile=rume.ico
ChangesEnvironment=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: checkedonce

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Rume"; Filename: "{app}\rume.exe"; Parameters: "open"; WorkingDir: "{app}"; IconFilename: "{app}\rume.ico"
Name: "{autodesktop}\Rume"; Filename: "{app}\rume.exe"; Parameters: "open"; WorkingDir: "{app}"; IconFilename: "{app}\rume.ico"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Environment"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}\bin"; Check: NeedsAddPath('{app}\bin'); Flags: preservestringtype

[Code]
function NeedsAddPath(Param: string): boolean;
var
  OrigPath: string;
begin
  if not RegQueryStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', OrigPath) then
  begin
    Result := True;
    exit;
  end;
  Result := Pos(';' + Param + ';', ';' + OrigPath + ';') = 0;
end;

function RemoveFromPath(Param: string): boolean;
var
  OrigPath: string;
begin
  Result := False;
  if not RegQueryStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', OrigPath) then
    exit;
  if Pos(';' + Param + ';', ';' + OrigPath + ';') = 0 then
    exit;
  StringChangeEx(OrigPath, Param + ';', '', True);
  StringChangeEx(OrigPath, ';' + Param, '', True);
  if (Length(OrigPath) > 0) and (OrigPath[Length(OrigPath)] = ';') then
    Delete(OrigPath, Length(OrigPath), 1);
  RegWriteExpandStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', OrigPath);
  Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ResultCode: Integer;
begin
  if CurUninstallStep = usUninstall then
  begin
    Exec(ExpandConstant('{app}\rume.exe'), 'stop', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
  if CurUninstallStep = usPostUninstall then
    RemoveFromPath(ExpandConstant('{app}\bin'));
end;

[Run]
Filename: "{app}\rume.exe"; Parameters: "setup --no-open"; Description: "Set up Rume"; Flags: postinstall nowait skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Messages]
WelcomeLabel2=This installs Rume and its bundled Node.js runtime. Your room history in %USERPROFILE%\.habiff-rume is not removed during uninstall.