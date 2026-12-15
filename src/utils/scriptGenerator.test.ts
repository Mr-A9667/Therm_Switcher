import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateAllArtifacts,
  generateAppsJsonConfig,
  generateCSharpTrayApp,
  generatePackageZipBytes,
  generatePowerShellScript,
  generateWindowsInstallerBatchFile,
  generateWindowsUninstallerBatchFile,
  PACKAGE_FOLDER_NAME,
} from './scriptGenerator';
import { computeCrc32 } from './zipBuilder';
import { AppConfig, DEFAULT_SETTINGS, SEED_APP_RULES } from '../types';

const baseConfig: AppConfig = {
  rules: [
    ...SEED_APP_RULES,
    {
      id: 'rule-resolve',
      name: 'DaVinci Resolve',
      executable: 'Resolve.exe',
      matchPath: 'C:\\Program Files\\Blackmagic Design\\DaVinci Resolve',
      requireExactPath: true,
      expectedPublisher: 'Blackmagic Design Pty Ltd',
      targetPreset: 'performance',
      exitPreset: 'quiet',
      enabled: true,
    },
  ],
  settings: {
    ...DEFAULT_SETTINGS,
    overlayHotkey: 'Alt+G',
    overlayCorner: 'bottom-left',
    overlayAutoTuckSeconds: 8,
    launchGraceDelaySeconds: 7,
    batteryFallbackPreset: 'quiet',
    gModeKeyBinding: 'F9',
    showGModeOsdToast: true,
    syncWindowsPowerMode: true,
    signInstalledBinary: true,
    lockConfigToProgramData: false,
  },
};

test('Windows 11 C# app fixes Alt+G & direct F9 hotkeys, adds Live Hotkey Picker, Browse .exe + Installed Apps, fullscreen DPI UI, and passes strict C# 5.0 syntax checks', () => {
  const cs = generateCSharpTrayApp(baseConfig);

  // Exact RPM, zero estimated fan percentages
  assert.ok(cs.includes('CpuFanRpm'));
  assert.ok(cs.includes('VideoFanRpm'));
  assert.ok(cs.includes('" RPM"'));
  assert.equal(cs.includes('CpuFanPct'), false);
  assert.equal(cs.includes('DefaultMaxFanRpm'), false);

  // Dual reliable global hotkeys: RegisterHotKey (MOD_NOREPEAT) + WH_KEYBOARD_LL (handles Alt+G WM_SYSKEYDOWN & direct F9) + Dell ACPI
  assert.ok(cs.includes('sealed class GlobalHotkeyManager : NativeWindow, IDisposable'));
  assert.ok(cs.includes('MOD_NOREPEAT = 0x4000u'));
  assert.ok(cs.includes('WH_KEYBOARD_LL = 13'));
  assert.ok(cs.includes('WM_SYSKEYDOWN = 0x0104'));
  assert.ok(cs.includes('SetWindowsHookEx'));
  assert.ok(cs.includes('CallNextHookEx'));
  assert.ok(cs.includes('static class HotkeyCodec'));
  assert.ok(cs.includes('ToggleOverlayHotkeyRecording'));
  assert.ok(cs.includes('ApplyHotkeysLive()'));
  assert.ok(cs.includes('SELECT * FROM AWCCWmiEvent'));
  assert.ok(cs.includes('_gModeKeyBinding = "F9"'));
  assert.ok(cs.includes('_overlayHotkey = "Alt+G"'));

  // Browse .exe + Installed Apps (not just running apps)
  assert.ok(cs.includes('BrowseForExecutable()'));
  assert.ok(cs.includes('new OpenFileDialog()'));
  assert.ok(cs.includes('DereferenceLinks = true'));
  assert.ok(cs.includes('GetAvailableDesktopApps()'));
  assert.ok(cs.includes('ScanAppPathsKey'));
  assert.ok(cs.includes('ScanUninstallAppsKey'));

  // Glitch-free DPI-aware fullscreen-responsive Win11 UI & overlay
  assert.ok(cs.includes('sealed class BufferedPanel : Panel'));
  assert.ok(cs.includes('ControlStyles.ResizeRedraw'));
  assert.ok(cs.includes('sealed class BufferedListView : ListView'));
  assert.ok(cs.includes('FitColumnsToWidth()'));
  assert.ok(cs.includes('AutoScaleMode = AutoScaleMode.Dpi'));
  assert.ok(cs.includes('DarkMode_Explorer'));
  assert.ok(cs.includes('BringTopMostNoActivate'));
  assert.ok(cs.includes('SetProcessDPIAware'));
  assert.ok(cs.includes('DwmSetWindowAttribute'));
  assert.ok(cs.includes('CreateBrandIcon'));
  assert.ok(cs.includes('DrawBrandMark'));
  assert.ok(cs.includes('TuckedWidth = 9'));
  assert.ok(cs.includes('ApplyPillRegion'));
  assert.ok(cs.includes('Local\\ThermSwitchG15_ShowMain'));
  assert.ok(cs.includes('DarkMenuRenderer'));
  assert.ok(cs.includes('sealed class DarkComboBox : Control'));
  assert.ok(cs.includes('MaximumSize = new Size(2000, 30)'));
  assert.ok(cs.includes('sealed class DarkStepper : Control'));
  assert.ok(cs.includes('private DarkStepper CreateDockedNumber(int min, int max)'));
  assert.equal(cs.includes('NumericUpDown'), false);
  assert.ok(cs.includes('UseMnemonic = false'));
  assert.ok(cs.includes('sealed class Win11ComboPopupList : Control'));
  assert.ok(cs.includes('ToolStripDropDown'));
  assert.ok(cs.includes('ToolStripControlHost'));
  assert.ok(cs.includes('GetScrollbarThumbRect'));
  assert.ok(cs.includes('OnRenderMenuItemBackground'));
  assert.ok(cs.includes('WS_EX_NOACTIVATE'));
  assert.ok(cs.includes('ShowWithoutActivation'));

  // Quick preset Alt+1..4 hook support (fixes Alt+3 external RegisterHotKey conflicts) + manual UAC Admin elevation
  assert.ok(cs.includes('FireQuickPresetDebounced'));
  assert.ok(cs.includes('vk >= 0x31u && vk <= 0x34u'));
  assert.ok(cs.includes('vk >= 0x61u && vk <= 0x64u'));
  assert.ok(cs.includes('IsAdministrator()'));
  assert.ok(cs.includes('WindowsBuiltInRole.Administrator'));
  assert.ok(cs.includes('Verb = "runas"'));

  // Zero-tear Win11 tab switching (WS_EX_COMPOSITED + WM_SETREDRAW + BufferedTableLayoutPanel)
  assert.ok(cs.includes('WS_EX_COMPOSITED = 0x02000000'));
  assert.ok(cs.includes('WM_SETREDRAW = 0x000B'));
  assert.ok(cs.includes('SetRedraw(Handle, false)'));
  assert.ok(cs.includes('SetRedraw(Handle, true)'));
  assert.ok(cs.includes('sealed class BufferedTableLayoutPanel : TableLayoutPanel'));

  // Dell G15 5511 BIOS WMI verification: argr==0 status validation, 0x02/0x03 count-slicing, 0x0C+0x0B active mode probing, Performance fallback (0xA4->0xA1->0x99->0x98), and zero unconditional 0x02 fan boost writes
  assert.ok(cs.includes('InvokeControlStatusZero'));
  assert.ok(cs.includes('DiscoverCapabilities'));
  assert.ok(cs.includes('TryQueryCurrentModeCode'));
  assert.ok(cs.includes('0x0Cu'));
  assert.ok(cs.includes('DiscoveredSensorIds'));
  assert.ok(cs.includes('GetCandidateCodesForPreset'));
  assert.ok(cs.includes('0xA4u, 0xA1u, 0x99u, 0x98u'));
  assert.ok(cs.includes('ApplyProfileVerified'));
  assert.equal(cs.includes('ReleaseManualFanOverride'), false);
  assert.ok(cs.includes('SelectPresetFromUi(QuickPresetOrder[index], true)'));
  assert.ok(cs.includes('(!_overlay.Visible || _overlay.IsTucked)'));
  assert.ok(cs.includes('| Fans: " + fansText + " | Sensors: " + sensorsText'));
  assert.ok(cs.includes('unchecked((uint)Convert.ToInt64(pd.Value))'));
  assert.ok(cs.includes('public static bool SetGMode(bool enabled)'));
  assert.ok(cs.includes('public static int GetGMode()'));
  assert.ok(cs.includes('public static bool ApplyProfile(string preset, uint modeCode, bool leavingGMode)'));
  assert.ok(cs.includes('private void PostUiAsync(Action action)'));
  assert.ok(cs.includes('PostUiAsync,\n                OnRawHardwareKeyFromHook'));
  assert.ok(cs.includes('biosOk = DellBiosAcpi.ApplyProfileVerified('));
  assert.ok(cs.includes('BIOS Switch Failed'));
  assert.ok(cs.includes('leavingGMode || GetGMode() == 1'));
  assert.ok(cs.includes('Thread.Sleep(45)'));
  assert.ok(cs.includes('VK_F17 = 0x80u'));
  assert.ok(cs.includes('GMODE_F17_HOTKEY_ID'));
  assert.ok(cs.includes('_manualGModeHold'));
  assert.ok(cs.includes('G-Mode Blocked (Battery)'));
  assert.ok(cs.includes('OnHardwareKeyDetectedFromHook'));
  assert.ok(cs.includes('RunBiosHealthCheckFromUi'));
  assert.ok(cs.includes('RunBiosHealthCheckAsync'));
  assert.ok(cs.includes('public static string RunHealthCheck('));
  assert.ok(cs.includes('private static ManagementObject _cachedWmiObj = null;'));
  assert.ok(cs.includes('private static bool _lastInvokeTransportFault = false;'));
  assert.ok(cs.includes('if (_lastInvokeTransportFault && wmiTry == 0) continue;'));
  assert.ok(cs.includes('public static void ResetWmiCache()'));
  assert.ok(cs.includes('public static void DisposeCache()'));
  assert.ok(cs.includes('private string _pendingPreset = null;'));
  assert.ok(cs.includes('private string EffectivePreset'));
  assert.ok(cs.includes('UpdateSensorPollingCadence()'));
  assert.ok(cs.includes('SyncTempBoostControlState()'));
  assert.ok(cs.includes('Math.Max(40, _tempAutoBoostCpuC - TempBoostCpuHysteresisC)'));
  assert.ok(cs.includes('EvaluateTempAutoBoostOnSensors'));
  assert.ok(cs.includes('_batteryIdlePreset'));
  assert.ok(cs.includes('_tempAutoBoostEnabled'));

  // 6 UI Polish Upgrades: Mica backdrop, top accent glow, live CPU/GPU thermal meter strips, animated capsule OSD, real .exe icons, live sidebar hardware footer
  assert.ok(cs.includes('DWMWA_SYSTEMBACKDROP_TYPE = 38'));
  assert.ok(cs.includes('DWMSBT_MAINWINDOW = 2'));
  assert.ok(cs.includes('DWMWA_BORDER_COLOR = 34'));
  assert.ok(cs.includes('Win11Theme.ApplyMicaBackdrop(Handle)'));
  assert.ok(cs.includes('public Color TopAccentColor { get; set; }'));
  assert.ok(cs.includes('sealed class ThermalMeterStrip : Control'));
  assert.ok(cs.includes('_cpuMeter.PushSample('));
  assert.ok(cs.includes('_gpuMeter.PushSample('));
  assert.ok(cs.includes('static class AppIconCache'));
  assert.ok(cs.includes('Icon.ExtractAssociatedIcon'));
  assert.ok(cs.includes('AppIconCache.DisposeAll()'));
  assert.ok(cs.includes('private readonly System.Windows.Forms.Timer _animTimer;'));
  assert.ok(cs.includes('public void ShowToast(string title, string detail, bool isGMode, string presetKey)'));
  assert.ok(cs.includes('_sidePowerLabel.Text ='));
  assert.ok(cs.includes('_sideBoostLabel.Text ='));

  // Temperature-gated Lock-Screen Auto-Quiet (Win+L) & Settings Preview OSD button
  assert.ok(cs.includes('SystemEvents.SessionSwitch += OnSessionSwitch;'));
  assert.ok(cs.includes('SystemEvents.SessionSwitch -= OnSessionSwitch;'));
  assert.ok(cs.includes('SessionSwitchReason.SessionLock'));
  assert.ok(cs.includes('SessionSwitchReason.SessionUnlock'));
  assert.ok(cs.includes('LockQuietCpuMaxC = 65'));
  assert.ok(cs.includes('LockQuietGpuMaxC = 58'));
  assert.ok(cs.includes('LockQuietWakeCpuC = 75'));
  assert.ok(cs.includes('LockQuietWakeGpuC = 68'));
  assert.ok(cs.includes('EvaluateLockScreenAutoQuiet'));
  assert.ok(cs.includes('public void PreviewOsdFromUi(string corner)'));
  assert.ok(cs.includes('public void PreviewOverlayFromUi(string corner)'));
  assert.ok(cs.includes('"Preview OSD Toast"'));
  assert.ok(cs.includes('"lockScreenAutoQuiet"'));

  // Security hardening: exact path + Authenticode publisher lock, SHA-256 apps.json.bak recovery, startup path self-check
  assert.ok(cs.includes('SetDefaultDllDirectories'));
  assert.ok(cs.includes('Global\\ThermSwitchG15_SingleInstance'));
  assert.ok(cs.includes('MaxConfigBytes = 131072'));
  assert.ok(cs.includes('File.Replace'));
  assert.ok(cs.includes('_uiDispatcher'));
  assert.ok(cs.includes('_launchGraceTimer'));
  assert.ok(cs.includes('_launchGraceDelaySeconds = 7'));
  assert.ok(cs.includes('CancelLaunchGrace()'));
  assert.ok(cs.includes('static class SecuritySelfCheck'));
  assert.ok(cs.includes('VerifyInstallLocation'));
  assert.ok(cs.includes('ComputeSha256Hex'));
  assert.ok(cs.includes('X509Certificate.CreateFromSignedFile'));
  assert.ok(cs.includes('MatchesExpectedPublisher'));
  assert.ok(cs.includes('RequireExactPath'));
  assert.ok(cs.includes('apps.json.bak'));
  assert.ok(cs.includes('TryReadVerifiedConfigFile'));
  assert.ok(cs.includes('Blackmagic Design Pty Ltd'));

  // Strict C# 5.0 (.NET Framework 4.x csc.exe) & pure 7-bit ASCII checks
  assert.equal(/[^\x00-\x7F]/.test(cs), false, 'ThermSwitchG15.cs must be pure 7-bit ASCII');
  assert.equal(/\bprivate readonly Timer\b/.test(cs), false);
  assert.equal(/\bnew Timer\(/.test(cs), false);
  assert.equal(/\$"/.test(cs), false);
  assert.equal(/\?\./.test(cs), false);
  assert.equal(/\bout var\b/.test(cs), false);
  assert.equal(/\bnameof\(/.test(cs), false);
  assert.ok(cs.includes('BeginInvokeSafe(() => EvaluateProcesses(true))'));

  // Verify zero invalid C# escape sequences and balanced {}, (), [] across entire generated source
  const validCSharpEscapes = new Set(['\\', '"', "'", 'n', 'r', 't', '0', 'a', 'b', 'f', 'v', 'u', 'x', 'U']);
  let braces = 0;
  let parens = 0;
  let brackets = 0;
  let inStr = false;
  let inChar = false;
  let inVerb = false;
  let inLineComment = false;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    const n = cs[i + 1];
    if (inLineComment) { if (c === '\n') inLineComment = false; continue; }
    if (inVerb) { if (c === '"' && n === '"') { i++; continue; } if (c === '"') inVerb = false; continue; }
    if (inStr) {
      if (c === '\\') {
        assert.ok(validCSharpEscapes.has(n), `Invalid C# escape \\${n} at index ${i}`);
        i++;
        continue;
      }
      if (c === '"') inStr = false;
      continue;
    }
    if (inChar) { if (c === '\\') { i++; continue; } if (c === "'") inChar = false; continue; }
    if (c === '/' && n === '/') { inLineComment = true; i++; continue; }
    if (c === '@' && n === '"') { inVerb = true; i++; continue; }
    if (c === '"') { inStr = true; continue; }
    if (c === "'") { inChar = true; continue; }
    if (c === '{') braces++;
    else if (c === '}') braces--;
    else if (c === '(') parens++;
    else if (c === ')') parens--;
    else if (c === '[') brackets++;
    else if (c === ']') brackets--;
  }
  assert.equal(braces, 0, 'Unbalanced curly braces in generated C#');
  assert.equal(parens, 0, 'Unbalanced parentheses in generated C#');
  assert.equal(brackets, 0, 'Unbalanced square brackets in generated C#');
  assert.equal(inStr || inChar || inVerb, false, 'Unterminated string/char literal in generated C#');
});

test('All-in-one single-folder ZIP package contains all 6 Windows 11 files with valid CRC-32 and CRLF endings', () => {
  const zip = generatePackageZipBytes(baseConfig);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();

  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50, 'Valid ZIP EOCD signature');
  assert.equal(view.getUint16(eocdOffset + 8, true), 6, 'Must package all 6 files in one folder');

  let offset = 0;
  const files = new Map<string, string>();
  for (let i = 0; i < 6; i++) {
    assert.equal(view.getUint32(offset, true), 0x04034b50);
    const crc = view.getUint32(offset + 14, true);
    const size = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(zip.subarray(offset + 30, offset + 30 + nameLen));
    const data = zip.subarray(offset + 30 + nameLen + extraLen, offset + 30 + nameLen + extraLen + size);
    assert.equal(computeCrc32(data), crc, `CRC-32 mismatch for ${name}`);
    assert.ok(name.startsWith(`${PACKAGE_FOLDER_NAME}/`), `Entry ${name} must live inside ${PACKAGE_FOLDER_NAME}/`);
    const content = decoder.decode(data);
    assert.equal(/(?<!\r)\n/.test(content), false, `Entry ${name} must use Windows CRLF`);
    files.set(name, content);
    offset += 30 + nameLen + extraLen + size;
  }

  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/Install-ThermSwitchG15.bat`));
  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/ThermSwitchG15.cs`));
  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/apps.json`));
  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/Uninstall-ThermSwitchG15.bat`));
  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/ThermSwitchG15.ps1`));
  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/README.txt`));

  const appsJson = JSON.parse(files.get(`${PACKAGE_FOLDER_NAME}/apps.json`)!);
  assert.equal(appsJson.settings.overlayHotkey, 'Alt+G');
  assert.equal(appsJson.settings.gModeKeyBinding, 'F9');
  assert.equal(appsJson.settings.enableGModeKey, true);
  assert.equal(appsJson.settings.configIntegrityBackup, true);
  assert.equal(appsJson.settings.verifyInstallPathOnStartup, true);
  assert.equal(appsJson.settings.batteryIdlePreset, 'quiet');
  assert.equal(appsJson.settings.tempAutoBoostEnabled, false);
  assert.equal(appsJson.settings.lockScreenAutoQuiet, true);
  const resolveRule = appsJson.apps.find((a: { executable: string }) => a.executable === 'Resolve.exe');
  assert.equal(resolveRule.requireExactPath, true);
  assert.equal(resolveRule.expectedPublisher, 'Blackmagic Design Pty Ltd');

  const readme = files.get(`${PACKAGE_FOLDER_NAME}/README.txt`)!;
  assert.ok(readme.includes('ThermSwitch v1.5.0'));
  assert.ok(readme.includes('Battery Idle:'));
  assert.ok(readme.includes('Temp Auto-Boost:'));
  assert.ok(readme.includes('Lock-Screen Quiet:'));

  const uninstaller = files.get(`${PACKAGE_FOLDER_NAME}/Uninstall-ThermSwitchG15.bat`)!;
  assert.ok(uninstaller.includes('SetGMode(0)'));
  assert.ok(uninstaller.includes('Thermal_Control(0xA001)'));
  assert.ok(uninstaller.includes('Thermal_Control(0x9701)'));
  assert.ok(uninstaller.includes('TrustedPublisher'));
  assert.ok(uninstaller.includes('[VERIFIED] Process stopped'));
  assert.ok(uninstaller.includes('[VERIFIED] Scheduled login task removed'));
  assert.ok(uninstaller.includes('[VERIFIED] Local code-signing certificates removed'));
  assert.ok(uninstaller.includes('[VERIFIED] Program Files folder removed'));
});

test('Self-contained Windows 11 Installer auto-elevates via UAC, generates ThermSwitch.ico, uses SID ACLs, and extracts valid source files', () => {
  const installer = generateWindowsInstallerBatchFile(baseConfig);
  const payloadStart = installer.indexOf(':::BEGIN ThermSwitchG15.cs:::');
  assert.ok(payloadStart > 0, 'Installer must contain embedded ThermSwitchG15.cs marker');

  const batchHeader = installer.slice(0, payloadStart);
  assert.equal(/[^\x00-\x7F]/.test(installer), false, 'Install-ThermSwitchG15.bat must be pure 7-bit ASCII');
  assert.equal(/\^\s*$/m.test(batchHeader), false, 'Batch header must not use fragile ^ line continuations');

  assert.ok(batchHeader.includes('Start-Process -FilePath $env:SELF_BAT -Verb RunAs'));
  assert.ok(batchHeader.includes('ThermSwitch.ico'));
  assert.ok(batchHeader.includes('/win32icon:"%INSTALL_DIR%\\ThermSwitch.ico"'));
  assert.ok(batchHeader.includes('/win32manifest:"%BUILD_MANIFEST%"'));
  assert.ok(batchHeader.includes("level=''requireAdministrator''"));
  assert.ok(batchHeader.includes('"1.5.0"'));
  assert.ok(batchHeader.includes('%ProgramFiles%\\ThermSwitch'));
  assert.ok(batchHeader.includes('/reference:System.Core.dll'));
  assert.ok(batchHeader.includes('*S-1-5-18:(OI)(CI)F'));
  assert.ok(batchHeader.includes('*S-1-5-32-544:(OI)(CI)F'));
  assert.ok(batchHeader.includes('*S-1-5-32-545:(OI)(CI)RX'));
  assert.ok(batchHeader.includes('New-SelfSignedCertificate'));
  assert.ok(batchHeader.includes('Set-AuthenticodeSignature'));
  assert.ok(batchHeader.includes('CurrentVersion\\Uninstall\\ThermSwitchG15'));
  assert.ok(batchHeader.includes('DisplayIcon'));
  assert.ok(batchHeader.includes('Start Menu\\Programs\\ThermSwitch.lnk'));
  assert.ok(batchHeader.includes('schtasks /Create /F /RL HIGHEST /SC ONLOGON'));
  assert.ok(batchHeader.includes('AllowStartIfOnBatteries -DontStopIfGoingOnBatteries'));
  assert.ok(batchHeader.includes('--tray'));
  assert.ok(batchHeader.includes('pause'));

  const extracted = new Map<string, string>();
  let currentFile: string | null = null;
  let buffer: string[] = [];
  for (const line of installer.split(/\r?\n/)) {
    if (line.startsWith(':::BEGIN ') && line.endsWith(':::')) {
      currentFile = line.slice(9, line.length - 3);
      buffer = [];
    } else if (line === ':::END FILE:::') {
      if (currentFile) {
        extracted.set(currentFile, buffer.join('\n') + '\n');
        currentFile = null;
      }
    } else if (currentFile) {
      buffer.push(line);
    }
  }

  assert.equal(extracted.size, 3, 'Must extract exactly 3 embedded files');
  assert.equal(extracted.get('ThermSwitchG15.cs'), generateCSharpTrayApp(baseConfig));
  assert.equal(extracted.get('apps.json'), generateAppsJsonConfig(baseConfig));
  assert.equal(extracted.get('Uninstall-ThermSwitchG15.bat'), generateWindowsUninstallerBatchFile());
});

test('generated artifacts remain 100% standalone with zero OEM files, refresh-rate switching, kernel drivers, overclocking, or telemetry', () => {
  const artifacts = generateAllArtifacts(baseConfig);
  assert.equal(artifacts.length, 5);

  const forbiddenPatterns = [
    /Invoke-WebRequest/i,
    /Invoke-RestMethod/i,
    /HttpClient/i,
    /WebClient/i,
    /https?:\/\//i,
    /Alienware/i,
    /AWCC\.exe/i,
    /OC_Control/i,
    /SetFanBoost/i,
    /nvidia-smi/i,
    /SetTCC/i,
    /ChangeDisplaySettingsEx/i,
    /WinRing0/i,
  ];

  for (const artifact of artifacts) {
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        pattern.test(artifact.content),
        false,
        `Artifact ${artifact.filename} unexpectedly matched ${pattern}`
      );
    }
  }
});

test('PowerShell companion respects config path lock, Launch Grace Delay, folder filter, and thermal fail-safe', () => {
  const ps = generatePowerShellScript(baseConfig);
  assert.ok(ps.includes("Join-Path $env:LOCALAPPDATA 'ThermSwitch\\apps.json'"));
  assert.ok(ps.includes('$LaunchGraceDelaySeconds = 7'));
  assert.ok(ps.includes('-SkipLaunchGrace'));
  assert.ok(ps.includes("$BatteryFallbackPreset = 'quiet'"));
  assert.ok(ps.includes("$BatteryIdlePreset = 'quiet'"));
  assert.ok(ps.includes('$cfg.settings.batteryIdlePreset'));
  assert.ok(ps.includes('Test-IsOverheating'));
  assert.ok(ps.includes('SetGMode'));
  assert.ok(ps.includes('-Encoding UTF8'));
  assert.ok(ps.includes('-lt 65000'));

  const psLocked = generatePowerShellScript({
    ...baseConfig,
    settings: { ...baseConfig.settings, lockConfigToProgramData: true },
  });
  assert.ok(psLocked.includes("Join-Path $env:ProgramData 'ThermSwitch\\apps.json'"));
});

test('C# app includes assembly metadata, cached G-Mode support probing, UTF-8 no-BOM config I/O, and rotating diagnostic log', () => {
  const cs = generateCSharpTrayApp(baseConfig);
  assert.ok(cs.includes('using System.Reflection;'));
  assert.ok(cs.includes('using System.Globalization;'));
  assert.ok(cs.includes('[assembly: AssemblyTitle("ThermSwitch")]'));
  assert.ok(cs.includes('[assembly: AssemblyVersion("1.5.0.0")]'));
  assert.ok(cs.includes('[assembly: AssemblyFileVersion("1.5.0.0")]'));
  assert.ok(cs.includes('Dell G15 5511 \\u00B7 v1.5.0'));
  assert.ok(cs.includes('"BIOS OK | v1.5.0 | "'));
  assert.ok(cs.includes('IsMethodNotImplementedException'));
  assert.ok(cs.includes('private static int _getGModeSupport = -1;'));
  assert.ok(cs.includes('private static int _setGModeSupport = -1;'));
  assert.ok(cs.includes('if (_setGModeSupport == 0) return false;'));
  assert.ok(cs.includes('if (_getGModeSupport == 0) return -1;'));
  assert.ok(cs.includes('if (!rawOk && !_lastInvokeTransportFault)'));
  assert.ok(cs.includes('private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);'));
  assert.ok(cs.includes('File.ReadAllText(_appsJsonPath, Utf8NoBom)'));
  assert.ok(cs.includes('File.WriteAllText(tmpPath, serialized, Utf8NoBom)'));
  assert.ok(cs.includes('private const long MaxDiagLogBytes = 65536;'));
  assert.ok(cs.includes('Path.Combine(configDir, "thermswitch.log")'));
  assert.ok(cs.includes('CultureInfo.InvariantCulture'));
  assert.ok(cs.includes('AppendDiagLog("BIOS switch -> "'));
});

