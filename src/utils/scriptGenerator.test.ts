import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  generateAllArtifacts,
  generateAppsJsonConfig,
  generateCSharpTrayApp,
  generatePackageZipBytes,
  generatePowerShellScript,
  checkInitialConfig,
  PACKAGE_FOLDER_NAME,
} from './scriptGenerator';
import { computeCrc32 } from './zipBuilder';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExportView } from '../components/ExportView';
import { loadStoredConfig, saveStoredConfig, STORAGE_KEY } from './presetEngine';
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
    lockConfigToProgramData: false,
  },
};

test('Windows 11 C# app fixes Alt+G & direct F9 hotkeys, adds Live Hotkey Picker, Browse .exe + Installed Apps, fullscreen DPI UI, and passes strict C# 5.0 syntax checks', () => {
  const cs = generateCSharpTrayApp(baseConfig);

  // Exact RPM, zero estimated fan percentages
  assert.ok(cs.includes('sensors.CpuFan.Display(true)'));
  assert.ok(cs.includes('sensors.VideoFan.Display(true)'));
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

  // Verify the G15 profile register and do not confuse fan boost with active power.
  assert.ok(cs.includes('InvokeControlStatusZero'));
  assert.ok(cs.includes('DiscoverCapabilities'));
  assert.ok(cs.includes('ActiveModeQueryOp = 0x0Bu'));
  assert.ok(!cs.includes('0x0Cu'));
  assert.ok(cs.includes('DiscoveredSensorIds'));
  assert.ok(cs.includes('PickPreferredMode'));
  assert.match(cs, /PickPreferredMode\(0xA4u,\s*SupportedModeCodes\.Contains\(0xA1u\) && IsG15_5511\(\) \? 0xA1u : 0u, 0x99u, 0x98u\)/);
  assert.ok(cs.includes('ApplyProfileVerified'));
  assert.equal(cs.includes('ReleaseManualFanOverride'), false);
  assert.ok(cs.includes('SelectPresetFromUi(QuickPresetOrder[index], true)'));
  assert.ok(cs.includes('(!_overlay.Visible || _overlay.IsTucked)'));
  assert.ok(cs.includes('| Fans: " + fansText + " | Sensors: " + sensorsText'));
  assert.ok(cs.includes('unchecked((uint)Convert.ToInt64(pd.Value))'));
  assert.ok(cs.includes('private static bool SetGMode(bool enabled, Func<bool> cancelled)'));
  assert.ok(cs.includes('public static int GetGMode()'));
  assert.ok(cs.includes('public static bool ApplyProfileVerified(string preset, uint appliedCode'));
  assert.ok(cs.includes('private void PostUiAsync(Action action)'));
  assert.ok(cs.includes('PostUiAsync,\n                OnRawHardwareKeyFromHook'));
  assert.ok(cs.includes('biosOk = DellBiosAcpi.ApplyProfileVerified('));
  assert.ok(cs.includes('BIOS Switch Failed'));
  assert.ok(cs.includes('current == 0xAB || g == 1'));
  assert.ok(cs.includes('Thread.Sleep(45)'));
  assert.ok(cs.includes('VK_F17 = 0x80u'));
  assert.ok(cs.includes('GMODE_F17_HOTKEY_ID'));
  assert.ok(cs.includes('_manualPreset == "g_mode"'));
  assert.ok(cs.includes('G-Mode Blocked (Battery)'));
  assert.ok(cs.includes('OnHardwareKeyDetectedFromHook'));
  assert.ok(cs.includes('RunBiosHealthCheckFromUi'));
  assert.ok(cs.includes('RunBiosHealthCheckAsync'));
  assert.ok(cs.includes('public static string RunHealthCheck('));
  assert.ok(cs.includes('private static ManagementObject _cachedWmiObj = null;'));
  assert.ok(cs.includes('private static bool _lastInvokeTransportFault = false;'));
  assert.ok(cs.includes('if (!_lastInvokeTransportFault || --reconnects < 0) break;'));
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
  assert.ok(cs.includes('WinVerifyTrust'));
  assert.ok(cs.includes('WTHelperProvDataFromStateData'));
  assert.ok(cs.includes('WTHelperGetProvCertFromChain'));
  assert.ok(cs.includes('WTD_STATEACTION_CLOSE'));
  assert.ok(cs.includes('GetNameInfo(X509NameType.SimpleName, false)'));
  assert.equal(cs.includes('X509Certificate.CreateFromSignedFile'), false);
  assert.equal(cs.includes('subject.IndexOf("CN="'), false);
  assert.ok(cs.includes('QueryFullProcessImageName'));
  assert.ok(cs.includes('PROCESS_QUERY_LIMITED_INFORMATION = 0x1000u'));
  assert.ok(cs.includes('MatchesExecutablePath'));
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

function assertNoCertificateManagement(output: string) {
  const forbidden = /New-SelfSignedCertificate|(?:Get|Set)-AuthenticodeSignature|(?:Import|Export)-(?:Pfx)?Certificate|Cert:\\|TrustedPublisher|ThermSwitch Local Code Signing|thermswitch_local\.cer|inst_sign_failed|X509Store|certutil|signtool/i;
  assert.equal(output.match(forbidden)?.[0], undefined);
}

test('Phase 1B: precompiled unsigned package leaves certificates and firmware alone', () => {
  const read = (file: string) => fs.readFileSync(path.join('installer', file), 'utf8');
  const setup = read('ThermSwitch.iss');
  const build = read('build.mjs');
  assertNoCertificateManagement(setup + build);
  assert.match(setup, /FileExists\(ExpandConstant\('\{app\}\\Uninstall-ThermSwitchG15\.bat'\)\)/);
  assert.doesNotMatch(setup, /taskkill|Stop-Process|Thermal_Control|SetGMode|\[(UninstallDelete|UninstallRun|Run)\]|\b(ShellExec|Exec)\(|\.ps1\b/i);
  assert.match(setup, /AppMutex=Global\\ThermSwitchG15_SingleInstance/);
  assert.match(setup, /CloseApplications=no/);
  assert.match(setup, /PrivilegesRequired=admin/);
  assert.match(setup, /replacesameversion/);
  assert.match(setup, /#if Startup == "1"[\s\S]*#else[\s\S]*Flags: unchecked/);
  assert.match(setup, /Def\.RegistrationInfo\.Source <> Marker[\s\S]*Action\.Arguments <> '--tray'[\s\S]*DeleteTask/);
  assert.match(setup, /Principal := Def\.Principal;[\s\S]*Principal\.RunLevel := 1/);
  assert.match(build, /execFileSync\(csc,[\s\S]+execFileSync\(iscc,/);
  assert.match(read('ThermSwitchG15.manifest'), /requireAdministrator/);
  const app = generateCSharpTrayApp(baseConfig);
  assert.match(app, /WinVerifyTrust/);
  assert.match(app, /WTHelperGetProvSignerFromChain/);
  assert.match(generatePowerShellScript(baseConfig), /Get-AuthenticodeSignature/);
  assert.doesNotMatch(generateAppsJsonConfig(baseConfig), /signInstalledBinary/);
});

test('Inno startup keeps create-only registration, checks the persisted definition and logs the failed step', () => {
  const setup = fs.readFileSync(path.join('installer', 'ThermSwitch.iss'), 'utf8');
  assert.match(setup, /^SetupLogging=yes$/m);
  assert.match(setup, /Principal\.LogonType := 3;[\s\S]*Trigger\.UserId := Account;/);
  assert.match(setup, /if not Found then begin[\s\S]*CreateStartupTask\(Def\.XmlText\)/);
  assert.match(setup, /ExecAndCaptureOutput\(ExpandConstant\('\{sys\}\\schtasks\.exe'\)/);
  assert.match(setup, /'\/Create \/TN "' \+ TaskName \+ '" \/XML "' \+ Path \+ '"'/);
  assert.doesNotMatch(setup, /RegisterTaskDefinition|\/Create[^\n]*\/(?:F|RP)\b/i);
  assert.match(setup, /if Code <> 0 then[\s\S]*Output\.StdErr[\s\S]*finally[\s\S]*DeleteFile\(Path\)/);
  const ownership = setup.slice(setup.indexOf('check existing task ownership'), setup.indexOf('Folder.DeleteTask'));
  assert.ok(ownership.includes('MatchesAccount(Def.Principal.UserId, Account)'));
  assert.ok(ownership.includes('MatchesAccount(Trigger.UserId, Account)'));
  assert.match(setup, /ResolveUser\(Account, Expected\)[\s\S]*SameParsedSid\(Expected, Parsed\)[\s\S]*SameSid\(Expected, Actual\)/);
  const verify = setup.slice(setup.indexOf('Job := Folder.GetTask(TaskName)'));
  for (const check of ['Principal.RunLevel <> 1', 'Principal.LogonType <> 3',
    'MatchesAccount(Principal.UserId, Account)', 'MatchesAccount(Trigger.UserId, Account)',
    'Action.Path, Exe', "Action.Arguments <> '--tray'", 'Settings.DisallowStartIfOnBatteries',
    'Settings.StopIfGoingOnBatteries', 'Log(Detail)', '+ Step +']) assert.ok(verify.includes(check), check);
});

test('Phase 1B: a legacy signing request blocks preview, installer and ZIP until acknowledged', () => {
  const previous = (globalThis as { window?: unknown }).window;
  let stored = '';
  try {
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => key === STORAGE_KEY ? stored : null,
        setItem: (_: string, value: string) => { stored = value; },
      },
    };
    for (const value of [true, ' TRUE ', false, 'false', undefined]) {
      stored = JSON.stringify({ ...baseConfig, settings: { ...baseConfig.settings, signInstalledBinary: value } });
      saveStoredConfig(loadStoredConfig());
      const config = loadStoredConfig();
      const preview = () => renderToStaticMarkup(createElement(ExportView, { config, onAcknowledge: () => {} }));
      if (value === true || value === ' TRUE ') {
        for (const generate of [generateAllArtifacts, generatePackageZipBytes]) {
          assert.throws(() => generate(config), /acknowledge.*unsigned/i);
        }
        const html = preview();
        assert.match(html, /automatic self-signing/i);
        assert.match(html, /I understand.*unsigned/i);
        assert.doesNotMatch(html, /download-package-zip|:::BEGIN/);
        // Apply the acknowledgement and reload the saved browser configuration.
        saveStoredConfig({ ...config, settings: { ...config.settings, signInstalledBinary: undefined } });
        assert.doesNotMatch(stored, /signInstalledBinary/);
      }
      const ready = loadStoredConfig();
      assert.equal(ready.rules.length, baseConfig.rules.length);
      assertNoCertificateManagement(generateCSharpTrayApp(ready));
      assert.ok(generatePackageZipBytes(ready).length > 0);
      assert.match(renderToStaticMarkup(createElement(ExportView, { config: ready, onAcknowledge: () => {} })), /download-package-zip/);
    }
  } finally {
    if (previous === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = previous;
  }
});

test('Build export retains oversized rules and checks exact UTF-8 byte count', () => {
  const config = baseConfig;
  const windows = (text: string) => text.replace(/\r?\n/g, '\r\n');
  for (const fill of ['x', '\u4e2d']) {
    const rule = { ...config.rules[0], enabled: false, name: '' };
    const draft = { ...config, rules: [rule] };
    const room = 131072 - Buffer.byteLength(windows(generateAppsJsonConfig(draft)));
    const width = Buffer.byteLength(fill);
    rule.name = fill.repeat(Math.floor(room / width)) + 'x'.repeat(room % width);
    assert.equal(Buffer.byteLength(windows(generateAppsJsonConfig(draft))), 131072);
    checkInitialConfig(generateAppsJsonConfig(draft));
    assert.ok(generatePackageZipBytes(draft).length > 0);
    rule.name += 'x';
    const before = JSON.stringify(draft);
    for (const generate of [generateAllArtifacts, generatePackageZipBytes]) {
      assert.throws(() => generate(draft), /131073.*131072/);
    }
    const html = renderToStaticMarkup(createElement(ExportView, { config: draft, onAcknowledge: () => {} }));
    assert.match(html, /131073.*131072/);
    assert.doesNotMatch(html, /download-package-zip/);
    assert.equal(JSON.stringify(draft), before);
    assert.equal(JSON.parse(generateAppsJsonConfig(draft)).apps[0].name, rule.name);
  }
});

test('Build ZIP contains customized inputs in one folder with valid CRC-32 and CRLF endings', () => {
  const zip = generatePackageZipBytes(baseConfig);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();

  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50, 'Valid ZIP EOCD signature');
  assert.equal(view.getUint16(eocdOffset + 8, true), 4);

  let offset = 0;
  const files = new Map<string, string>();
  for (let i = 0; i < 4; i++) {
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

  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/ThermSwitchG15.cs`));
  assert.ok(files.has(`${PACKAGE_FOLDER_NAME}/apps.json`));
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
  assert.ok(readme.includes('ThermSwitch v1.6.0'));
  assert.match(readme, /F9 is the default keyboard binding/);
  assert.match(readme, /Global shortcuts work even when the overlay is hidden/);
  assert.ok(readme.includes('Battery Idle:'));
  assert.ok(readme.includes('Temp Auto-Boost:'));
  assert.ok(readme.includes('Lock-Screen Quiet:'));

  assert.match(readme, /unsigned/i);
  assert.match(readme, /Balanced, disable G-Mode and exit/);
  assert.match(readme, /node installer\/build\.mjs/);
  assert.equal(appsJson.settings.autoStartAtLogin, baseConfig.settings.autoStartAtLogin);
  assert.equal(appsJson.settings.skipOnBattery, baseConfig.settings.skipOnBattery);
  assert.equal(JSON.parse(generateAppsJsonConfig({
    ...baseConfig, settings: { ...baseConfig.settings, autoStartAtLogin: false },
  })).settings.autoStartAtLogin, false);
});


test('generated artifacts remain 100% standalone with zero OEM files, refresh-rate switching, kernel drivers, overclocking, or telemetry', () => {
  const artifacts = generateAllArtifacts(baseConfig);
  assert.equal(artifacts.length, 3);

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
  assert.ok(cs.includes('[assembly: AssemblyVersion("1.6.0.0")]'));
  assert.ok(cs.includes('[assembly: AssemblyFileVersion("1.6.0.0")]'));
  assert.ok(cs.includes('Dell G15 5511 \\u00B7 v1.6.0'));
  assert.ok(cs.includes('"BIOS OK | v1.6.0 | "'));
  assert.ok(cs.includes('IsMethodNotImplementedException'));
  assert.ok(cs.includes('private static int _getGModeSupport = -1;'));
  assert.ok(cs.includes('private static int _setGModeSupport = -1;'));
  assert.ok(cs.includes('if (_setGModeSupport == 0) return false;'));
  assert.ok(cs.includes('if (_getGModeSupport == 0) return -1;'));
  assert.ok(cs.includes('if (IsMethodNotImplementedException(ex))'));
  assert.ok(cs.includes('private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);'));
  assert.ok(cs.includes('new StreamReader(file, new UTF8Encoding(false, true), true)'));
  assert.ok(cs.includes('byte[] bytes = Utf8NoBom.GetBytes(serialized)'));
  assert.ok(cs.includes('File.WriteAllBytes(stage, entry.Value)'));
  assert.ok(cs.includes('private const long MaxDiagLogBytes = 65536;'));
  assert.ok(cs.includes('Path.Combine(configDir, "thermswitch.log")'));
  assert.ok(cs.includes('CultureInfo.InvariantCulture'));
  assert.ok(cs.includes('AppendDiagLog("BIOS switch -> "'));
});

test('Pending BIOS confirmation has neutral styling and failures retain the Health Check warning', () => {
  const cs = generateCSharpTrayApp(baseConfig);
  const status = cs.slice(cs.indexOf('string pending = _app.PendingProfileLabel;'), cs.indexOf('else if (paused)', cs.indexOf('string pending = _app.PendingProfileLabel;')));
  assert.doesNotMatch(cs, /Pending confirmation:/);
  assert.match(status, /else if \(pending != null\)\s*\{\s*_statusLine.ForeColor = Win11Theme.TextSecondary;\s*_statusLine.Text = "Switching to " \+ pending/);
  assert.match(status, /else if \(!string.IsNullOrEmpty\(biosErr\)\)[\s\S]*AccentAmber[\s\S]*BIOS Switch Notice:[\s\S]*Run Health Check/);
});

test('Combo dismissal keeps the dropdown handle alive through Closed and disposes on the next UI turn', () => {
  const cs = generateCSharpTrayApp(baseConfig);
  const handler = cs.slice(cs.indexOf('dd.Closed +='), cs.indexOf('_activePopup = dd;'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-popup-'));
  try {
    // Invoke the generated handler on a real hidden dropdown, without showing UI or starting the app.
    fs.writeFileSync(path.join(dir, 'Popup.cs'), `
using System;
using System.Windows.Forms;
class Popup : ToolStripDropDown {
    [STAThread] static void Main() {
        var dd = new Popup();
        var handle = dd.Handle;
        var owner = new Control();
        dd.Items.Add(new ToolStripControlHost(owner));
        var _activePopup = dd;
        var _activeList = owner;
        bool _droppedDown = true;
        long _lastClosedTick = 0;
        Action Invalidate = () => {};
        ${handler}
        dd.OnClosed(new ToolStripDropDownClosedEventArgs(ToolStripDropDownCloseReason.AppClicked));
        // SetVisibleCore still needs Handle to reparent the window after raising Closed.
        if (dd.Handle != handle || _activePopup != null || _droppedDown) throw new Exception("premature disposal");
        Application.DoEvents();
        if (!dd.IsDisposed || !owner.IsDisposed) throw new Exception("popup leak");
    }
}`);
    const csc = path.join(process.env.SystemRoot!, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    execFileSync(csc, ['/nologo', '/langversion:5', 'Popup.cs'], { cwd: dir, stdio: 'inherit' });
    execFileSync(path.join(dir, 'Popup.exe'), [], { timeout: 5000 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Findings 6.1 & 6.2: Generated C# compiles cleanly with csc.exe and passes native behavioural tests (WinVerifyTrust, QueryFullProcessImageName, path matching)', () => {
  const csc64 = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe');
  const csc32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET\\Framework\\v4.0.30319\\csc.exe');
  const csc = fs.existsSync(csc64) ? csc64 : csc32;
  assert.ok(fs.existsSync(csc), 'Expected .NET Framework 4.x csc.exe on Windows');

  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thermswitch-p1-'));
  try {
    const csPath = path.join(scratchDir, 'ThermSwitchG15.cs');
    const exePath = path.join(scratchDir, 'ThermSwitchG15.exe');
    const driverCsPath = path.join(scratchDir, 'TestDriver.cs');
    const driverExePath = path.join(scratchDir, 'TestDriver.exe');

    fs.writeFileSync(csPath, generateCSharpTrayApp(baseConfig), 'utf8');
    const seedPath = path.join(scratchDir, 'defaults.json');
    fs.writeFileSync(seedPath, generateAppsJsonConfig(baseConfig), 'utf8');

    execFileSync(csc, [
      '/nologo',
      '/warnaserror+',
      '/target:winexe',
      '/optimize+',
      `/resource:${seedPath},ThermSwitch.defaults.json`,
      `/out:${exePath}`,
      '/reference:System.Core.dll',
      '/reference:System.Windows.Forms.dll',
      '/reference:System.Drawing.dll',
      '/reference:System.Management.dll',
      '/reference:System.Web.Extensions.dll',
      csPath,
    ], { stdio: 'pipe' });

    assert.ok(fs.existsSync(exePath), 'Compiled ThermSwitchG15.exe must exist');

    const driverCs = `using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.Serialization;
using System.Web.Script.Serialization;

class TestDriver {
    static void Require(bool cond, string msg) {
        if (!cond) throw new Exception("Assertion failed: " + msg);
    }

    static int Main(string[] args) {
        Assembly asm = Assembly.LoadFrom(args[0]);
        Type sec = asm.GetType("ThermSwitchG15.SecuritySelfCheck", true);
        BindingFlags bf = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static;

        MethodInfo matchPath = sec.GetMethod("MatchesExecutablePath", bf);
        MethodInfo tryProcPath = sec.GetMethod("TryGetProcessImagePath", bf);
        MethodInfo verifyAuth = sec.GetMethod("VerifyAuthenticode", bf);
        MethodInfo readPub = sec.GetMethod("ReadPublisherName", bf);
        MethodInfo matchPub = sec.GetMethod("MatchesExpectedPublisher", bf);

        // 1. Path matching semantics (Finding 6.2)
        Require((bool)matchPath.Invoke(null, new object[] { @"C:\\Games\\Game\\game.exe", "game.exe", @"C:\\Games\\Game", false }), "exact dir match");
        Require((bool)matchPath.Invoke(null, new object[] { @"C:\\Games\\Game\\Bin\\win64\\game.exe", "game.exe", @"C:\\Games\\Game", false }), "child dir match");
        Require(!(bool)matchPath.Invoke(null, new object[] { @"C:\\Games\\GameFake\\game.exe", "game.exe", @"C:\\Games\\Game", false }), "similar-prefix dir must reject");
        Require(!(bool)matchPath.Invoke(null, new object[] { @"D:\\Backup\\C\\Games\\Game\\game.exe", "game.exe", @"C:\\Games\\Game", false }), "unrelated substring must reject");
        Require((bool)matchPath.Invoke(null, new object[] { "c:/games/GAME/Bin/GAME.EXE", "game.exe", "C:/Games/Game/", false }), "case + mixed + trailing slash");
        Require((bool)matchPath.Invoke(null, new object[] { @"\\\\?\\C:\\Games\\Game\\game.exe", "game.exe", @"C:\\Games\\Game", true }), "extended-length prefix exact match");
        Require(!(bool)matchPath.Invoke(null, new object[] { @"C:\\Games\\Game\\sub\\game.exe", "game.exe", @"C:\\Games\\Game", true }), "exact path must reject child dir");
        Require((bool)matchPath.Invoke(null, new object[] { @"\\\\srv\\share\\Games\\MyGame\\bin\\game.exe", "game.exe", @"\\\\srv\\share\\Games\\MyGame", false }), "UNC child dir match");
        Require(!(bool)matchPath.Invoke(null, new object[] { @"\\\\srv\\share\\Games\\MyGameFake\\game.exe", "game.exe", @"\\\\srv\\share\\Games\\MyGame", false }), "UNC similar-prefix reject");
        Require(!(bool)matchPath.Invoke(null, new object[] { "game.exe", "game.exe", @"C:\\Games\\Game", false }), "unresolved bare exe must reject");
        Require(!(bool)matchPath.Invoke(null, new object[] { "", "game.exe", @"C:\\Games\\Game", false }), "empty path must reject");
        Require(!(bool)matchPath.Invoke(null, new object[] { @"C:\\Games\\Game\\..\\GameFake\\game.exe", "game.exe", @"C:\\Games\\Game", false }), "traversal to sibling must reject");

        // 2. Process image resolution via QueryFullProcessImageName (Finding 6.2)
        string selfImg = (string)tryProcPath.Invoke(null, new object[] { Process.GetCurrentProcess() });
        Require(!string.IsNullOrEmpty(selfImg) && selfImg.EndsWith("TestDriver.exe", StringComparison.OrdinalIgnoreCase), "TryGetProcessImagePath self resolution");

        // 3. WinVerifyTrust Authenticode & exact publisher matching (Finding 6.1)
        object unsignedRes = verifyAuth.Invoke(null, new object[] { args[0] });
        int unsignedStatus = Convert.ToInt32(unsignedRes.GetType().GetField("Status").GetValue(unsignedRes));
        Require(unsignedStatus == 1, "Unsigned exe must report Unsigned (1), got " + unsignedStatus);
        Require((string)readPub.Invoke(null, new object[] { args[0] }) == "", "Unsigned exe must not report publisher");
        Require(!(bool)matchPub.Invoke(null, new object[] { args[0], "ThermSwitch" }), "Unsigned exe must fail publisher match");

        object missingRes = verifyAuth.Invoke(null, new object[] { Path.Combine(Path.GetDirectoryName(args[0]), "nonexistent.exe") });
        int missingStatus = Convert.ToInt32(missingRes.GetType().GetField("Status").GetValue(missingRes));
        Require(missingStatus == 5, "Missing exe must report Error (5), got " + missingStatus);

        string signedSample = args.Length > 1 ? args[1] : "";
        if (!string.IsNullOrEmpty(signedSample) && File.Exists(signedSample)) {
            object signedRes = verifyAuth.Invoke(null, new object[] { signedSample });
            int signedStatus = Convert.ToInt32(signedRes.GetType().GetField("Status").GetValue(signedRes));
            string signedPub = (string)signedRes.GetType().GetField("PublisherName").GetValue(signedRes);
            Require(signedStatus == 0, "Signed binary must verify Valid (0), got " + signedStatus);
            Require(!string.IsNullOrEmpty(signedPub), "Signed binary must have verified publisher");
            Require((bool)matchPub.Invoke(null, new object[] { signedSample, signedPub }), "Exact publisher match must succeed");
            Require((bool)matchPub.Invoke(null, new object[] { signedSample, "  " + signedPub.ToLowerInvariant() + "  " }), "Case/whitespace-normalized exact publisher match must succeed");
            Require(!(bool)matchPub.Invoke(null, new object[] { signedSample, signedPub.Substring(0, Math.Min(4, signedPub.Length)) }), "Partial substring publisher must reject");
            Require(!(bool)matchPub.Invoke(null, new object[] { signedSample, "Fake " + signedPub + " Wrapper" }), "Publisher impersonation wrapper must reject");

            // Tampered copy of signed binary must fail cryptographic Authenticode verification
            string tamperedCopy = Path.Combine(Path.GetDirectoryName(args[0]), "tampered_sample.exe");
            File.Copy(signedSample, tamperedCopy, true);
            byte[] bytes = File.ReadAllBytes(tamperedCopy);
            bytes[Math.Min(1024, bytes.Length - 1)] ^= 0xFF;
            File.WriteAllBytes(tamperedCopy, bytes);
            object tamperedRes = verifyAuth.Invoke(null, new object[] { tamperedCopy });
            int tamperedStatus = Convert.ToInt32(tamperedRes.GetType().GetField("Status").GetValue(tamperedRes));
            Require(tamperedStatus != 0, "Tampered signed binary must NOT verify Valid");
            Require((string)readPub.Invoke(null, new object[] { tamperedCopy }) == "", "Tampered binary must not report trusted publisher");
            Require(!(bool)matchPub.Invoke(null, new object[] { tamperedCopy, signedPub }), "Tampered binary must fail publisher lock even with matching embedded cert");

            // P1-08: Timestomped + same-size modification of a cached binary must immediately invalidate cache
            string cachedPath = Path.Combine(Path.GetDirectoryName(args[0]), "cache_invalidation_sample.exe");
            File.Copy(signedSample, cachedPath, true);
            DateTime origCreate = File.GetCreationTimeUtc(cachedPath);
            DateTime origWrite = File.GetLastWriteTimeUtc(cachedPath);
            long origLen = new FileInfo(cachedPath).Length;

            object firstRes = verifyAuth.Invoke(null, new object[] { cachedPath });
            Require(Convert.ToInt32(firstRes.GetType().GetField("Status").GetValue(firstRes)) == 0, "P1-08 initial copy must verify Valid");

            using (var fs = new FileStream(cachedPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) {
                fs.Seek(Math.Min(1024L, origLen - 1), SeekOrigin.Begin);
                int b = fs.ReadByte();
                fs.Seek(Math.Min(1024L, origLen - 1), SeekOrigin.Begin);
                fs.WriteByte((byte)(b ^ 0xFF));
            }
            File.SetCreationTimeUtc(cachedPath, origCreate);
            File.SetLastWriteTimeUtc(cachedPath, origWrite);
            Require(new FileInfo(cachedPath).Length == origLen, "P1-08 size must remain identical");

            object postTamperRes = verifyAuth.Invoke(null, new object[] { cachedPath });
            int postTamperStatus = Convert.ToInt32(postTamperRes.GetType().GetField("Status").GetValue(postTamperRes));
            Require(postTamperStatus != 0, "P1-08 timestomped + same-size modified binary must NOT reuse cached Valid result");
            Require(!(bool)matchPub.Invoke(null, new object[] { cachedPath, signedPub }), "P1-08 publisher match must reject timestomped replacement");
        }

        // 4. P1-11 & Phase 1A.1: Complete native configuration ingestion, strict restriction parsing, persistence, Quick Add, and filename consistency
        Type ruleType = asm.GetType("ThermSwitchG15.AppRuleConfig", true);
        object invalidConstructed = Activator.CreateInstance(ruleType, new object[] { "BadRule", "game.exe", @"C:\\Games\\..\\Windows", false, "", "performance", "default" });
        Require((bool)ruleType.GetField("HasInvalidRestriction").GetValue(invalidConstructed), "Direct AppRuleConfig must flag traversal matchPath as invalid");
        Require(!(bool)ruleType.GetField("Enabled").GetValue(invalidConstructed), "Invalid AppRuleConfig must be disabled");
        Require((string)ruleType.GetField("MatchPath").GetValue(invalidConstructed) == "", "Invalid rule must not retain active MatchPath");

        object mismatchConstructed = Activator.CreateInstance(ruleType, new object[] { "Mismatch", "demo.exe", @"C:\\Games\\other.exe", true, "", "performance", "default" });
        Require((bool)ruleType.GetField("HasInvalidRestriction").GetValue(mismatchConstructed), "Correction E: mismatched .exe filename in matchPath must flag invalid");
        Require(!(bool)matchPath.Invoke(null, new object[] { @"C:\\Games\\other.exe", "demo.exe", @"C:\\Games\\other.exe", true }), "Correction E: MatchesExecutablePath must reject mismatched filename");

        Type trayCtxType = asm.GetType("ThermSwitchG15.StandaloneTrayApp", true);
        MethodInfo seed = trayCtxType.GetMethod("SeedInitialConfig", bf);
        string initial = Path.Combine(Path.GetDirectoryName(args[0]), "first-run.json");
        foreach (string suffix in new string[] { ".sha256", ".bak", ".bak.sha256" }) {
            File.WriteAllText(initial + suffix, "preserved");
            seed.Invoke(null, new object[] { initial });
            Require(!File.Exists(initial) && File.ReadAllText(initial + suffix) == "preserved", "preserve config sidecar");
            File.Delete(initial + suffix);
        }
        seed.Invoke(null, new object[] { initial });
        Require(File.ReadAllText(initial) == File.ReadAllText(Path.Combine(Path.GetDirectoryName(args[0]), "defaults.json")), "seed exported rules");
        File.WriteAllText(initial, "edited");
        seed.Invoke(null, new object[] { initial });
        Require(File.ReadAllText(initial) == "edited", "preserve existing user settings");
        MethodInfo parseRules = trayCtxType.GetMethod("ParseConfiguredRules", bf, null, new Type[] { typeof(object), typeof(int).MakeByRefType(), typeof(List<string>) }, null);
        string longPath = @"C:\\" + new string('a', 230);
        string sampleAppsJson = @"{ ""apps"": [
            { ""name"": ""UnrestrictedOK"", ""executable"": ""ok1.exe"", ""targetPreset"": ""performance"", ""exitPreset"": ""default"", ""enabled"": true },
            { ""name"": ""ScopedOK"", ""executable"": ""ok2.exe"", ""matchPath"": ""C:\\\\Games\\\\Valid"", ""requireExactPath"": true, ""targetPreset"": ""g_mode"", ""exitPreset"": ""quiet"", ""enabled"": true },
            { ""name"": ""BadTraversal"", ""executable"": ""bad1.exe"", ""matchPath"": ""C:\\\\Games\\\\..\\\\Windows"", ""targetPreset"": ""g_mode"", ""exitPreset"": ""default"", ""enabled"": true },
            { ""name"": ""BadOverlength"", ""executable"": ""bad2.exe"", ""matchPath"": """ + longPath.Replace("\\\\", "\\\\\\\\") + @""", ""targetPreset"": ""g_mode"", ""exitPreset"": ""default"", ""enabled"": true },
            { ""name"": ""BadExactNoPath"", ""executable"": ""bad3.exe"", ""matchPath"": """", ""requireExactPath"": true, ""targetPreset"": ""g_mode"", ""exitPreset"": ""default"", ""enabled"": true },
            { ""name"": ""BadNumericBool"", ""executable"": ""bad4.exe"", ""requireExactPath"": 1, ""targetPreset"": ""g_mode"", ""exitPreset"": ""default"", ""enabled"": true },
            { ""name"": ""BadStringBool"", ""executable"": ""bad5.exe"", ""matchPath"": ""C:\\\\Games\\\\Valid"", ""requireExactPath"": ""invalid"", ""targetPreset"": ""g_mode"", ""exitPreset"": ""default"", ""enabled"": true },
            { ""name"": ""BadWhitespacePath"", ""executable"": ""bad6.exe"", ""matchPath"": ""   "", ""targetPreset"": ""g_mode"", ""exitPreset"": ""default"", ""enabled"": true },
            { ""name"": ""BadExeMismatch"", ""executable"": ""bad7.exe"", ""matchPath"": ""C:\\\\Games\\\\other.exe"", ""targetPreset"": ""g_mode"", ""exitPreset"": ""default"", ""enabled"": true }
        ] }";
        var ser = new JavaScriptSerializer();
        var rootMap = (Dictionary<string, object>)ser.DeserializeObject(sampleAppsJson);
        var diagnostics = new List<string>();
        object[] invokeArgs = new object[] { rootMap["apps"], 0, diagnostics };
        var parsedRules = (IList)parseRules.Invoke(null, invokeArgs);
        int rejectedCount = (int)invokeArgs[1];

        Require(parsedRules.Count == 9, "Correction D: all 9 rules preserved in list (2 active + 7 disabled/invalid), got " + parsedRules.Count);
        Require(rejectedCount == 7, "Correction A/D/E: must flag all 7 invalid/malformed rules, got " + rejectedCount);
        Require(diagnostics.Count == 7, "Must emit diagnostics for all 7 invalid rules");

        int activeAfterParse = 0;
        foreach (object r in parsedRules) {
            bool en = (bool)ruleType.GetField("Enabled").GetValue(r);
            bool inv = (bool)ruleType.GetField("HasInvalidRestriction").GetValue(r);
            if (en && !inv) activeAfterParse++;
            string exe = (string)ruleType.GetField("Executable").GetValue(r);
            if (exe.StartsWith("bad")) {
                Require(!en && inv, "Invalid rule " + exe + " must stay disabled and flagged invalid");
            }
        }
        Require(activeAfterParse == 2, "Only the 2 valid rules may be active, got " + activeAfterParse);

        // Correction D: Test real PersistAppsJsonAtomic -> reload round-trip preserves invalid rules without weakening them
        object appStub = FormatterServices.GetUninitializedObject(trayCtxType);
        BindingFlags instBf = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
        string testCfgDir = Path.Combine(Path.GetDirectoryName(args[0]), "cfg_roundtrip");
        Directory.CreateDirectory(testCfgDir);
        string testAppsPath = Path.Combine(testCfgDir, "apps.json");
        trayCtxType.GetField("_appsJsonPath", instBf).SetValue(appStub, testAppsPath);
        trayCtxType.GetField("_diagLogPath", instBf).SetValue(appStub, Path.Combine(testCfgDir, "thermswitch.log"));
        trayCtxType.GetField("_diagLogLock", instBf).SetValue(appStub, new object());
        trayCtxType.GetField("_isShuttingDown", instBf).SetValue(appStub, true);
        trayCtxType.GetField("_defaultAppPreset", instBf).SetValue(appStub, "performance");
        trayCtxType.GetField("_defaultExitPreset", instBf).SetValue(appStub, "balanced");
        trayCtxType.GetField("_skipOnBattery", instBf).SetValue(appStub, true);
        trayCtxType.GetField("_batteryFallbackPreset", instBf).SetValue(appStub, "balanced");
        trayCtxType.GetField("_batteryIdlePreset", instBf).SetValue(appStub, "quiet");
        trayCtxType.GetField("_tempAutoBoostPreset", instBf).SetValue(appStub, "performance");
        trayCtxType.GetField("_overlayHotkey", instBf).SetValue(appStub, "Alt+G");
        trayCtxType.GetField("_overlayCorner", instBf).SetValue(appStub, "top-right");
        trayCtxType.GetField("_gModeKeyBinding", instBf).SetValue(appStub, "F9");
        trayCtxType.GetField("_watchedRules", instBf).SetValue(appStub, parsedRules);

        Func<string> saveSnapshot = () => (string)trayCtxType.GetMethod("PersistAppsJsonAtomic", instBf).Invoke(appStub, new object[] {
            trayCtxType.GetField("_watchedRules", instBf).GetValue(appStub),
            trayCtxType.GetMethod("GetSettingsSnapshot", instBf).Invoke(appStub, null)
        });
        Require(saveSnapshot() == "", "Expected successful snapshot save");
        Require(File.Exists(testAppsPath), "PersistAppsJsonAtomic must write apps.json");
        string savedJson = File.ReadAllText(testAppsPath);
        var savedMap = (Dictionary<string, object>)ser.DeserializeObject(savedJson);
        Require((bool)((Dictionary<string, object>)savedMap["settings"])["skipOnBattery"], "Phase 3: battery guard lost on rule save");
        var reloadDiags = new List<string>();
        object[] reloadArgs = new object[] { savedMap["apps"], 0, reloadDiags };
        var reloadedRules = (IList)parseRules.Invoke(null, reloadArgs);
        Require((int)reloadArgs[1] == 7, "Correction D: reloaded saved config must STILL flag all 7 invalid rules, got " + reloadArgs[1]);
        Require(reloadedRules.Count == 9, "Correction D: reloaded saved config must retain all 9 rules without dropping invalid rows");

        // Correction B: QuickAddWatchedApp with unavailable, traversal, overlength, and valid paths
        IList qaList = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(ruleType));
        trayCtxType.GetField("_watchedRules", instBf).SetValue(appStub, qaList);
        MethodInfo quickAdd = trayCtxType.GetMethod("QuickAddWatchedApp", instBf);
        quickAdd.Invoke(appStub, new object[] { "NoPath", "nopath.exe", "", true });
        Require(qaList.Count == 0, "Correction B: QuickAdd with unavailable path must decline adding unrestricted rule");
        quickAdd.Invoke(appStub, new object[] { "BadTrav", "badtrav.exe", @"C:\\Games\\..\\Windows", false });
        Require(qaList.Count == 0, "Correction B: QuickAdd with invalid traversal path must reject");
        quickAdd.Invoke(appStub, new object[] { "TooLong", "toolong.exe", longPath, false });
        Require(qaList.Count == 0, "Correction B: QuickAdd with overlength path must reject");
        quickAdd.Invoke(appStub, new object[] { "ValidGame", "validgame.exe", @"C:\\Games\\ValidGame", false });
        Require(qaList.Count == 1, "Correction B: QuickAdd with valid path must succeed");

        // 5. Phase 1A.2 (G1, G2, G3, G5): Native explicit repair identity, capacity=256, preset preservation, and whitespace rejection
        // G5: Direct AppRuleConfig & AddRuleFromUi whitespace-only restriction rejection
        object wsConstructed = Activator.CreateInstance(ruleType, new object[] { "WhitespaceDirect", "ws.exe", "   ", false, "", "performance", "default" });
        Require((bool)ruleType.GetField("HasInvalidRestriction").GetValue(wsConstructed), "G5: direct AppRuleConfig with whitespace matchPath must flag invalid");
        Require(!(bool)ruleType.GetField("Enabled").GetValue(wsConstructed), "G5: direct AppRuleConfig with whitespace matchPath must be disabled");

        IList g1List = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(ruleType));
        object invSame1 = Activator.CreateInstance(ruleType, new object[] { "Inv1", "game.exe", @"C:\\Games\\..\\A", false, "", "g_mode", "keep" });
        object invSame2 = Activator.CreateInstance(ruleType, new object[] { "Inv2", "game.exe", @"C:\\Games\\..\\B", false, "", "quiet", "balanced" });
        g1List.Add(invSame1);
        g1List.Add(invSame2);
        trayCtxType.GetField("_watchedRules", instBf).SetValue(appStub, g1List);
        MethodInfo addRule = trayCtxType.GetMethod("AddRuleFromUi", instBf);

        string wsErr = (string)addRule.Invoke(appStub, new object[] { "WS", "ws.exe", "   ", false, "", "performance", "default" });
        Require(!string.IsNullOrEmpty(wsErr), "G5: AddRuleFromUi must reject whitespace-only matchPath");
        Require(g1List.Count == 2, "G5: rejected whitespace AddRuleFromUi must not modify rules");

        // G1: Normal AddRuleFromUi must preserve existing invalid rules sharing same executable
        string addValidErr = (string)addRule.Invoke(appStub, new object[] { "ValidGame", "game.exe", @"D:\\ValidGame", true, "", "performance", "quiet" });
        Require(addValidErr == "", "G1: normal AddRuleFromUi must succeed alongside invalid same-exe rules, got: " + addValidErr);
        Require(g1List.Count == 3, "G1: normal AddRuleFromUi must preserve both existing invalid rules, got " + g1List.Count);

        // G1 + G3: RepairRuleFromUi targets exact rule via InternalId, preserves other invalid same-exe rule, survives exe rename, and fails cleanly
        MethodInfo repairRule = trayCtxType.GetMethod("RepairRuleFromUi", instBf);
        Require(repairRule != null, "G1: RepairRuleFromUi method must exist");
        string id1 = (string)ruleType.GetField("InternalId").GetValue(invSame1);
        string id2 = (string)ruleType.GetField("InternalId").GetValue(invSame2);
        string badRepairErr = (string)repairRule.Invoke(appStub, new object[] { id1, "Inv1", "game.exe", @"C:\\Still\\..\\Bad", false, "", "g_mode", "keep" });
        Require(!string.IsNullOrEmpty(badRepairErr), "G1: failed repair validation must return error");
        Require((bool)ruleType.GetField("HasInvalidRestriction").GetValue(g1List[0]), "G1: failed repair must leave original invalid rule untouched");

        string goodRepairErr = (string)repairRule.Invoke(appStub, new object[] { id1, "Inv1 Repaired", "fixedgame.exe", @"C:\\Games\\Fixed", true, "", "g_mode", "keep" });
        Require(goodRepairErr == "", "G1: valid repair changing exe must succeed, got: " + goodRepairErr);
        Require(g1List.Count == 3, "G1: repair must replace in-place keeping total count 3");
        Require((string)ruleType.GetField("Executable").GetValue(g1List[0]) == "fixedgame.exe", "G1: repaired rule at index 0 must reflect new exe");
        Require((string)ruleType.GetField("LaunchPreset").GetValue(g1List[0]) == "g_mode", "G3: repaired rule must preserve g_mode launch preset");
        Require((string)ruleType.GetField("ExitPreset").GetValue(g1List[0]) == "keep", "G3: repaired rule must preserve keep exit preset");
        Require((string)ruleType.GetField("InternalId").GetValue(g1List[1]) == id2 && (bool)ruleType.GetField("HasInvalidRestriction").GetValue(g1List[1]), "G1: second invalid same-exe rule must remain untouched");

        // G3 + G1: MainDashboardForm repair UI restores Launch/Exit presets and handles cancel cleanly
        Type formType = asm.GetType("ThermSwitchG15.MainDashboardForm", true);
        object form = Activator.CreateInstance(formType, new object[] { appStub });
        try {
            var rulesLv = (System.Windows.Forms.ListView)formType.GetField("_rulesList", instBf).GetValue(form);
            IntPtr lvHandle = rulesLv.Handle;
            if (lvHandle == IntPtr.Zero) throw new Exception("ListView handle missing");
            rulesLv.Items[1].Selected = true; // invSame2 (quiet / balanced)
            formType.GetMethod("LoadSelectedRuleIntoForm", instBf).Invoke(form, null);
            var launchCombo = formType.GetField("_ruleLaunchCombo", instBf).GetValue(form);
            var exitCombo = formType.GetField("_ruleExitCombo", instBf).GetValue(form);
            Require((int)launchCombo.GetType().GetProperty("SelectedIndex").GetValue(launchCombo, null) == 0, "G3: LoadSelectedRuleIntoForm must restore quiet (index 0)");
            Require((int)exitCombo.GetType().GetProperty("SelectedIndex").GetValue(exitCombo, null) == 1, "G3: LoadSelectedRuleIntoForm must restore balanced (index 1)");

            // H1: a failed form submission or deletion must keep the current repair selected.
            var editId = formType.GetField("_repairingRuleId", instBf);
            var feedback = (System.Windows.Forms.Control)formType.GetField("_ruleErrorLabel", instBf).GetValue(form);
            ((System.Windows.Forms.TextBox)formType.GetField("_ruleFolderBox", instBf).GetValue(form)).Text = "C:/Fixed";
            using (var locked = new FileStream(testAppsPath, FileMode.Open, FileAccess.Read, FileShare.Read)) {
                formType.GetMethod("SubmitNewRule", instBf).Invoke(form, null);
                Require(feedback.Text.Contains("Not saved") && (string)editId.GetValue(form) == id2, "H1: failed submit lost repair or feedback");
                feedback.Text = "";
                formType.GetMethod("DeleteSelectedRule", instBf).Invoke(form, null);
                Require(feedback.Text.Contains("Not saved") && (string)editId.GetValue(form) == id2, "H1: failed delete lost repair or feedback");
                Require(g1List.Count == 3 && Object.ReferenceEquals(g1List[1], invSame2), "H1: failed repair changed original rule");
            }

            // Cancel repair clears repair context so subsequent Add adds a new rule instead of overwriting invSame2
            formType.GetMethod("CancelRuleEdit", instBf).Invoke(form, null);
            ((System.Windows.Forms.TextBox)formType.GetField("_ruleNameBox", instBf).GetValue(form)).Text = "AfterCancel";
            ((System.Windows.Forms.TextBox)formType.GetField("_ruleExeBox", instBf).GetValue(form)).Text = "aftercancel.exe";
            ((System.Windows.Forms.TextBox)formType.GetField("_ruleFolderBox", instBf).GetValue(form)).Text = "";
            ((System.Windows.Forms.CheckBox)formType.GetField("_ruleExactPathCheck", instBf).GetValue(form)).Checked = false;
            formType.GetMethod("SubmitNewRule", instBf).Invoke(form, null);
            Require(g1List.Count == 4, "G1: SubmitNewRule after CancelRuleEdit must add a new rule (count 4), leaving invSame2 intact");
            Require((bool)ruleType.GetField("HasInvalidRestriction").GetValue(g1List[1]), "G1: cancelled repair must leave invSame2 untouched");
        } finally {
            ((IDisposable)form).Dispose();
        }

        // G2: Consistent total capacity = 256 across Add, QuickAdd, Repair, ParseConfiguredRules, and PersistAppsJsonAtomic
        IList capList = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(ruleType));
        for (int i = 0; i < 250; i++) {
            capList.Add(Activator.CreateInstance(ruleType, new object[] { "App" + i, "app" + i + ".exe", "", false, "", "performance", "default" }));
        }
        for (int i = 0; i < 6; i++) {
            capList.Add(Activator.CreateInstance(ruleType, new object[] { "InvCap" + i, "invcap" + i + ".exe", @"C:\\Bad\\..\\" + i, false, "", "g_mode", "keep" }));
        }
        trayCtxType.GetField("_watchedRules", instBf).SetValue(appStub, capList);
        string capErr = (string)addRule.Invoke(appStub, new object[] { "Overflow", "overflow.exe", "", false, "", "performance", "default" });
        Require(!string.IsNullOrEmpty(capErr), "G2: AddRuleFromUi must refuse rule #257 when 250 valid + 6 invalid = 256 rules exist");
        Require(capList.Count == 256, "G2: total count must stay 256 after rejected Add");

        quickAdd.Invoke(appStub, new object[] { "QaOverflow", "qaoverflow.exe", @"C:\\Games\\QA", false });
        Require(capList.Count == 256, "G2: QuickAdd must refuse rule #257 at capacity 256");

        string capRepairId = (string)ruleType.GetField("InternalId").GetValue(capList[250]);
        string capRepairErr = (string)repairRule.Invoke(appStub, new object[] { capRepairId, "RepairedCap", "invcap0.exe", @"C:\\Games\\Repaired0", true, "", "g_mode", "keep" });
        Require(capRepairErr == "", "G2: RepairRuleFromUi must succeed at max capacity 256, got: " + capRepairErr);
        Require(capList.Count == 256, "G2: Repair at max capacity must keep total count 256");

        // G2: External config > 256 rules emits diagnostics and preserves excess rules across PersistAppsJsonAtomic
        var bigApps = new object[260];
        for (int i = 0; i < 260; i++) {
            bigApps[i] = new Dictionary<string, object> {
                { "name", "Big" + i },
                { "executable", "big" + i + ".exe" },
                { "targetPreset", "performance" },
                { "exitPreset", "default" },
                { "enabled", true }
            };
        }
        string bigJsonPath = Path.Combine(testCfgDir, "big_apps.json");
        trayCtxType.GetField("_appsJsonPath", instBf).SetValue(appStub, bigJsonPath);
        string bigJson = ser.Serialize(new Dictionary<string, object> { { "apps", bigApps } });
        File.WriteAllText(bigJsonPath, bigJson);
        trayCtxType.GetMethod("ReloadExternalConfig", instBf).Invoke(appStub, null);
        IList loadedBig = (IList)trayCtxType.GetField("_watchedRules", instBf).GetValue(appStub);
        Require(loadedBig.Count == 256, "G2: ReloadExternalConfig must cap active/stored list at 256, got " + loadedBig.Count);
        Require((int)trayCtxType.GetField("_excessConfigRuleCount", instBf).GetValue(appStub) == 4, "G2: must track 4 excess rules");
        Require(saveSnapshot() == "", "Expected successful snapshot save");
        var savedBigMap = (Dictionary<string, object>)ser.DeserializeObject(File.ReadAllText(bigJsonPath));
        Require(((object[])savedBigMap["apps"]).Length == 260, "G2: unrelated save must preserve all 260 rules in apps.json without destroying excess rules");

        // Exercise exact byte boundaries with multibyte data in a preserved excess row.
        var overflow = (List<Dictionary<string, object>>)trayCtxType.GetField("_preservedExcessApps", instBf).GetValue(appStub);
        overflow[0]["note"] = new string((char)0x4e2d, 1000);
        Require(saveSnapshot() == "", "H1: could not measure baseline");
        int padding = 131072 - (int)new FileInfo(bigJsonPath).Length;
        overflow[0]["note"] += new string('x', padding);
        Require(saveSnapshot() == "" && new FileInfo(bigJsonPath).Length == 131072, "H1: exact limit must fit");
        overflow[0]["note"] += "x";
        Require(saveSnapshot().Contains("128") && new FileInfo(bigJsonPath).Length == 131072, "H1: one extra byte must fail");

        MethodInfo reload = trayCtxType.GetMethod("ReloadExternalConfig", instBf);
        FieldInfo rulesField = trayCtxType.GetField("_watchedRules", instBf);
        MethodInfo remove = trayCtxType.GetMethod("RemoveRuleAtFromUi", instBf);
        // H3: a quarantined rule must remember explicit intent across unrelated saves.
        foreach (object intent in new object[] { false, true, null }) {
            File.WriteAllText(bigJsonPath, ser.Serialize(new { apps = new [] {
                new { executable = "demo.exe", enabled = intent, matchPath = "relative" }
            } }));
            reload.Invoke(appStub, null);
            Require(saveSnapshot() == "", "Expected successful snapshot save");
            reload.Invoke(appStub, null);
            IList current = (IList)rulesField.GetValue(appStub);
            Require(!(bool)ruleType.GetField("Enabled").GetValue(current[0]), "H3: invalid rule active");
            string id = (string)ruleType.GetField("InternalId").GetValue(current[0]);
            string err = (string)repairRule.Invoke(appStub, new object[] { id, "Fixed", "demo.exe", "C:/Games", true, "Studio", "g_mode", "keep" });
            Require(err == "", "H3: repair failed " + err);
            reload.Invoke(appStub, null);
            current = (IList)rulesField.GetValue(appStub);
            Require((bool)ruleType.GetField("Enabled").GetValue(current[0]) == Object.Equals(intent, true), "H3: repair changed intended enabled state");
        }

        // Compact input fits, but reserializing all rows and settings would exceed 128 KiB.
        foreach (string note in new [] { new string('x', 110000), new string((char)0x4e2d, 35000) }) {
            var compact = new List<object>();
            for (int i = 0; i < 256; ++i) compact.Add(new { executable = "demo" + i + ".exe" });
            compact.Add(new { executable = "excess.exe", note });
            string original = ser.Serialize(new { apps = compact });
            File.WriteAllText(bigJsonPath, original);
            Require(new FileInfo(bigJsonPath).Length <= 131072, "H1: input must fit");
            reload.Invoke(appStub, null);
            IList before = (IList)rulesField.GetValue(appStub);
            object first = before[0];
            string id = (string)ruleType.GetField("InternalId").GetValue(first);
            string err = (string)repairRule.Invoke(appStub, new object[] { id, "Changed", "changed.exe", "", false, "", "quiet", "keep" });
            Require(!string.IsNullOrEmpty(err) && err.Contains("128"), "H1: oversized repair must report failure");
            Require(Object.ReferenceEquals(first, ((IList)rulesField.GetValue(appStub))[0]), "H1: preserve repair identity");
            Require(!string.IsNullOrEmpty((string)remove.Invoke(appStub, new object[] { 0 })), "H1: oversized delete must fail");
            var idle = trayCtxType.GetField("_defaultExitPreset", instBf);
            object previousIdle = idle.GetValue(appStub);
            var draft = trayCtxType.GetMethod("GetSettingsSnapshot", instBf).Invoke(appStub, null);
            draft.GetType().GetField("IdlePreset").SetValue(draft, Object.Equals(previousIdle, "quiet") ? "balanced" : "quiet");
            string settingsError = (string)trayCtxType.GetMethod("ApplySettingsFromUi", instBf).Invoke(appStub, new object[] { draft });
            Require(settingsError.Contains("128") && Object.Equals(previousIdle, idle.GetValue(appStub)), "H1: failed settings save changed live settings");
            Require(before.Count == 256 && File.ReadAllText(bigJsonPath) == original, "H1: failed writes must preserve all rows");
        }

        // Fail the final replacement after the backup and hash writes. Retry after unlocking.
        File.WriteAllText(bigJsonPath, ser.Serialize(new { apps = new [] { new { executable = "one.exe", enabled = true } } }));
        reload.Invoke(appStub, null);
        trayCtxType.GetField("_configIntegrityBackup", instBf).SetValue(appStub, true);
        Require(saveSnapshot() == "", "H1: baseline save");
        var disk = new Dictionary<string, string>();
        foreach (string suffix in new [] { "", ".sha256", ".bak", ".bak.sha256" })
            disk[bigJsonPath + suffix] = Convert.ToBase64String(File.ReadAllBytes(bigJsonPath + suffix));
        object[] addition = { "Two", "two.exe", "", false, "", "performance", "default" };
        using (var locked = new FileStream(bigJsonPath, FileMode.Open, FileAccess.Read, FileShare.Read)) {
            Require(!string.IsNullOrEmpty((string)addRule.Invoke(appStub, addition)), "H1: locked add reported success");
            quickAdd.Invoke(appStub, new object[] { "Three", "three.exe", "C:/Games", false });
            Require(((IList)rulesField.GetValue(appStub)).Count == 1, "H1: uncommitted rule became active");
        }
        foreach (var pair in disk)
            Require(pair.Value == Convert.ToBase64String(File.ReadAllBytes(pair.Key)), "H1: rollback failed for " + pair.Key);
        Require((string)addRule.Invoke(appStub, addition) == "", "H1: retry failed");
        reload.Invoke(appStub, null);
        Require(((IList)rulesField.GetValue(appStub)).Count == 2, "H1: retry did not persist");

        // Phase 4: manual edits may change a local hash but never rewrite the user's JSON or the good backup.
        var readSnapshot = trayCtxType.GetMethod("ReadConfigSnapshot", instBf);
        var strictRead = trayCtxType.GetMethod("TryReadVerifiedConfigFile", bf);
        string edited = ser.Serialize(new { apps = new[] { new { executable = "local-edit.exe", enabled = true } } });
        string backupText = File.ReadAllText(bigJsonPath + ".bak");
        string baselineHash = File.ReadAllText(bigJsonPath + ".sha256");
        File.WriteAllText(bigJsonPath, edited, new System.Text.UTF8Encoding(true));
        Require(strictRead.Invoke(null, new object[] { bigJsonPath, true, null }) == null, "Locked hash mismatch accepted");
        reload.Invoke(appStub, null);
        var localRows = (IList)rulesField.GetValue(appStub);
        Require(localRows.Count == 1 && (string)ruleType.GetField("Executable").GetValue(localRows[0]) == "local-edit.exe",
            "Valid local edit was rejected");
        Require(File.ReadAllText(bigJsonPath) == edited && File.ReadAllText(bigJsonPath + ".bak") == backupText &&
            File.ReadAllText(bigJsonPath + ".sha256") != baselineHash, "Edit or backup overwritten, or checksum stale");
        Require(strictRead.Invoke(null, new object[] { bigJsonPath, true, null }) != null, "Refreshed hash invalid");
        string editHash = File.ReadAllText(bigJsonPath + ".sha256");
        foreach (string bad in new[] { "{", "{}", ser.Serialize(new { apps = "broken" }), ser.Serialize(new { apps = new[] { 2 } }), edited + new string(' ', 131072) }) {
            File.WriteAllText(bigJsonPath, bad);
            reload.Invoke(appStub, null);
            Require(Object.ReferenceEquals(localRows, rulesField.GetValue(appStub)), "Partial save changed live rules");
            Require(readSnapshot.Invoke(appStub, new object[] { true }) != null &&
                (bool)trayCtxType.GetField("_configRecoveredFromBackup", instBf).GetValue(appStub), "Backup not used on startup");
            Require(File.ReadAllText(bigJsonPath) == bad && File.ReadAllText(bigJsonPath + ".sha256") == editHash &&
                File.ReadAllText(bigJsonPath + ".bak") == backupText, "Corruption was blessed or overwritten");
        }
        File.WriteAllText(bigJsonPath + ".bak.sha256", "bad");
        Require(readSnapshot.Invoke(appStub, new object[] { true }) == null, "Invalid backup metadata accepted");
        File.Delete(bigJsonPath + ".bak.sha256");
        Require(readSnapshot.Invoke(appStub, new object[] { true }) == null, "Missing backup metadata accepted");

        // G4 end-to-end: Browser stored config -> loadStoredConfig -> generateAppsJsonConfig -> native C# ParseConfiguredRules
        if (args.Length > 2 && File.Exists(args[2])) {
            var webMap = (Dictionary<string, object>)ser.DeserializeObject(File.ReadAllText(args[2]));
            var webDiags = new List<string>();
            object[] webArgs = new object[] { webMap["apps"], 0, webDiags };
            IList webIngested = (IList)parseRules.Invoke(null, webArgs);
            Require(webIngested.Count == 5, "G4 E2E: expected all 5 web-exported rules, got " + webIngested.Count);
            Require((int)webArgs[1] == 4, "G4 E2E: expected 4 malformed/invalid rules from web export to be flagged invalid in native C#, got " + webArgs[1]);
            int webInvalid = 0;
            foreach (object r in webIngested) {
                if ((bool)ruleType.GetField("HasInvalidRestriction").GetValue(r)) {
                    Require(!(bool)ruleType.GetField("Enabled").GetValue(r), "G4 E2E: invalid web-exported rule must stay disabled in native C#");
                    webInvalid++;
                }
            }
            Require(webInvalid == 4, "G4 E2E: expected 4 disabled invalid rules in native C#, got " + webInvalid);
        }
        return 0;
    }
}`;
    const webExportJsonPath = path.join(scratchDir, 'web_exported_apps.json');
    const prevWindow = (globalThis as { window?: unknown }).window;
    try {
      const storedRaw = JSON.stringify({
        rules: [
          { id: 'w1', name: 'ValidWeb', executable: 'validweb.exe', matchPath: 'C:\\Games\\Web', requireExactPath: 'true', targetPreset: 'performance', exitPreset: 'quiet', enabled: 'true' },
          { id: 'w2', name: 'BadBool', executable: 'badbool.exe', requireExactPath: 1, targetPreset: 'g_mode', exitPreset: 'quiet', enabled: true },
          { id: 'w3', name: 'BadWs', executable: 'badws.exe', matchPath: '   ', targetPreset: 'g_mode', exitPreset: 'quiet', enabled: true },
          { id: 'w4', name: 'BadType', executable: 'badtype.exe', matchPath: 99, targetPreset: 'g_mode', exitPreset: 'quiet', enabled: true },
          { id: 'w5', name: 'BadTrav', executable: 'badtrav.exe', matchPath: 'C:\\Games\\..\\Win', targetPreset: 'g_mode', exitPreset: 'quiet', enabled: true },
        ],
        settings: DEFAULT_SETTINGS,
      });
      (globalThis as { window?: unknown }).window = {
        localStorage: { getItem: (k: string) => (k === STORAGE_KEY ? storedRaw : null) },
      };
      const loadedWebCfg = loadStoredConfig();
      fs.writeFileSync(webExportJsonPath, generateAppsJsonConfig(loadedWebCfg), 'utf8');
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }

    fs.writeFileSync(driverCsPath, driverCs, 'utf8');
    execFileSync(csc, ['/nologo', '/warnaserror+', '/reference:System.Web.Extensions.dll', `/out:${driverExePath}`, driverCsPath], { stdio: 'pipe' });
    execFileSync(driverExePath, [exePath, process.execPath, webExportJsonPath], { stdio: 'pipe' });
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
});

test('Finding 6.2: PowerShell companion parses cleanly and enforces normalized directory-boundary matching', () => {
  const psScript = generatePowerShellScript(baseConfig);
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thermswitch-ps-'));
  try {
    const psPath = path.join(scratchDir, 'ThermSwitchG15.ps1');
    fs.writeFileSync(psPath, psScript, 'utf8');

    // Parse full script AST and extract helper functions up to $ExternalConfigPath for behavioural checks
    const driver = `
$ErrorActionPreference = 'Stop'
$text = [System.IO.File]::ReadAllText('${psPath.replace(/'/g, "''")}', [System.Text.Encoding]::UTF8)
$tokens = $null; $errs = $null
$null = [System.Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errs)
if ($errs.Count -ne 0) { throw ('PS parse errors: ' + ($errs | Out-String)) }

$cut = $text.IndexOf('$ExternalConfigPath =')
if ($cut -le 0) { throw 'Could not locate function slice boundary' }
$helpers = $text.Substring(0, $cut)
. ([scriptblock]::Create($helpers))

$ruleDir = @{ Exe = 'game.exe'; MatchPath = 'C:\\Games\\Game'; RequireExactPath = $false; ExpectedPublisher = '' }
$ruleExact = @{ Exe = 'game.exe'; MatchPath = 'C:\\Games\\Game'; RequireExactPath = $true; ExpectedPublisher = '' }

if (-not (Test-RulePathMatch $ruleDir 'C:\\Games\\Game\\game.exe')) { throw 'dir exact fail' }
if (-not (Test-RulePathMatch $ruleDir 'c:/games/GAME/sub/game.exe')) { throw 'dir child fail' }
if (Test-RulePathMatch $ruleDir 'C:\\Games\\GameFake\\game.exe') { throw 'similar prefix should reject' }
if (Test-RulePathMatch $ruleDir 'D:\\Temp\\C\\Games\\Game\\game.exe') { throw 'substring should reject' }
if (Test-RulePathMatch $ruleDir 'game.exe') { throw 'unresolved path should reject' }
if (Test-RulePathMatch $ruleExact 'C:\\Games\\Game\\sub\\game.exe') { throw 'exact path should reject child' }
if (-not (Test-RulePathMatch $ruleExact 'C:\\Games\\Game\\game.exe')) { throw 'exact dir fail' }
if (-not (Test-RulePathMatch $ruleExact '\\\\?\\C:\\Games\\Game\\game.exe')) { throw 'extended prefix exact fail' }

# P1-08: Timestomped + same-size modification invalidates PowerShell publisher cache immediately
$psSignedCopy = '${path.join(scratchDir, 'ps_cache_sample.exe').replace(/'/g, "''")}'
Copy-Item -LiteralPath '${process.execPath.replace(/'/g, "''")}' -Destination $psSignedCopy -Force
$origCreate = [System.IO.File]::GetCreationTimeUtc($psSignedCopy)
$origWrite = [System.IO.File]::GetLastWriteTimeUtc($psSignedCopy)
$sig = Get-AuthenticodeSignature -FilePath $psSignedCopy
$pubName = $sig.SignerCertificate.GetNameInfo('SimpleName', $false)
if (-not (Test-RulePublisherMatch $psSignedCopy $pubName)) { throw 'PS signed binary should initially verify' }

$fs = [System.IO.File]::Open($psSignedCopy, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
try {
    $fs.Seek(1024, [System.IO.SeekOrigin]::Begin) | Out-Null
    $b = $fs.ReadByte()
    $fs.Seek(1024, [System.IO.SeekOrigin]::Begin) | Out-Null
    $fs.WriteByte([byte]($b -bxor 0xFF))
} finally {
    $fs.Dispose()
}
[System.IO.File]::SetCreationTimeUtc($psSignedCopy, $origCreate)
[System.IO.File]::SetLastWriteTimeUtc($psSignedCopy, $origWrite)
if (Test-RulePublisherMatch $psSignedCopy $pubName) { throw 'P1-08 PS cache must invalidate after timestomped in-place modification' }

# P1-11 & Phase 1A.1 (A, C, E): PowerShell config ingestion rejects malformed booleans/paths/mismatches and handles empty/missing apps arrays
$psCfgJson = '${path.join(scratchDir, 'apps.json').replace(/'/g, "''")}'
$longPsPath = 'C:\\' + ('a' * 230)
$cfgObj = @{
    apps = @(
        @{ name = 'ValidUnrestricted'; executable = 'ok1.exe'; targetPreset = 'performance'; exitPreset = 'default'; enabled = $true },
        @{ name = 'ValidScoped'; executable = 'ok2.exe'; matchPath = 'C:\\Games\\Valid'; requireExactPath = $true; targetPreset = 'g_mode'; exitPreset = 'quiet'; enabled = $true },
        @{ name = 'BadTraversal'; executable = 'bad1.exe'; matchPath = 'C:\\Games\\..\\Windows'; targetPreset = 'g_mode'; exitPreset = 'default'; enabled = $true },
        @{ name = 'BadOverlength'; executable = 'bad2.exe'; matchPath = $longPsPath; targetPreset = 'g_mode'; exitPreset = 'default'; enabled = $true },
        @{ name = 'BadExactNoPath'; executable = 'bad3.exe'; matchPath = ''; requireExactPath = $true; targetPreset = 'g_mode'; exitPreset = 'default'; enabled = $true },
        @{ name = 'BadNumericBool'; executable = 'bad4.exe'; requireExactPath = 1; targetPreset = 'g_mode'; exitPreset = 'default'; enabled = $true },
        @{ name = 'BadStringBool'; executable = 'bad5.exe'; matchPath = 'C:\\Games\\Valid'; requireExactPath = 'invalid'; targetPreset = 'g_mode'; exitPreset = 'default'; enabled = $true },
        @{ name = 'BadWhitespace'; executable = 'bad6.exe'; matchPath = '   '; targetPreset = 'g_mode'; exitPreset = 'default'; enabled = $true },
        @{ name = 'BadExeMismatch'; executable = 'bad7.exe'; matchPath = 'C:\\Games\\other.exe'; targetPreset = 'g_mode'; exitPreset = 'default'; enabled = $true }
    )
}
$cfgObj | ConvertTo-Json -Depth 4 | Set-Content -Path $psCfgJson -Encoding UTF8
$cfgEnd = $text.IndexOf('$script:CurrentPreset =')
$cfgSlice = '$ExternalConfigPath = ''' + $psCfgJson + '''' + [Environment]::NewLine + $text.Substring($text.IndexOf('if (Test-Path $ExternalConfigPath)'), $cfgEnd - $text.IndexOf('if (Test-Path $ExternalConfigPath)'))
. ([scriptblock]::Create($cfgSlice)) 3>$null
if ($WatchedApps.Count -ne 2) { throw ('P1-11 PS expected 2 valid rules, got ' + $WatchedApps.Count) }
if ($WatchedApps | Where-Object { $_.Exe -like 'bad*' }) { throw 'P1-11 PS must reject invalid rules instead of weakening them' }

# Correction C: Explicit empty apps array replaces embedded rules with 0 rules
$WatchedApps = @(@{ Exe = 'embedded.exe'; MatchPath = ''; RequireExactPath = $false; ExpectedPublisher = ''; HasInvalidRestriction = $false; Launch = 'performance'; Exit = 'default' })
'{"apps":[]}' | Set-Content -Path $psCfgJson -Encoding UTF8
. ([scriptblock]::Create($cfgSlice)) 3>$null
if ($WatchedApps.Count -ne 0) { throw ('Correction C: explicit empty apps array must clear embedded rules, got ' + $WatchedApps.Count) }

# Correction C: Missing apps property preserves embedded rules
$WatchedApps = @(@{ Exe = 'embedded.exe'; MatchPath = ''; RequireExactPath = $false; ExpectedPublisher = ''; HasInvalidRestriction = $false; Launch = 'performance'; Exit = 'default' })
'{"settings":{"idlePreset":"quiet"}}' | Set-Content -Path $psCfgJson -Encoding UTF8
. ([scriptblock]::Create($cfgSlice)) 3>$null
if ($WatchedApps.Count -ne 1 -or $WatchedApps[0].Exe -ne 'embedded.exe') { throw 'Correction C: missing apps property must preserve embedded rules' }

# Correction E: Test-RulePathMatch rejects mismatched executable/full-path
$ruleMismatch = @{ Exe = 'demo.exe'; MatchPath = 'C:\\Games\\other.exe'; RequireExactPath = $true; ExpectedPublisher = '' }
if (Test-RulePathMatch $ruleMismatch 'C:\\Games\\other.exe') { throw 'Correction E PS: mismatched full path must reject' }

# G2: PowerShell enforces 256-rule cap
$bigArr = @()
for ($i = 0; $i -lt 260; $i++) {
    $bigArr += @{ name = ('Big' + $i); executable = ('big' + $i + '.exe'); targetPreset = 'performance'; exitPreset = 'default'; enabled = $true }
}
@{ apps = $bigArr } | ConvertTo-Json -Depth 4 | Set-Content -Path $psCfgJson -Encoding UTF8
. ([scriptblock]::Create($cfgSlice)) 3>$null
if ($WatchedApps.Count -ne 256) { throw ('G2 PS expected cap at 256 rules, got ' + $WatchedApps.Count) }
`;
    const driverPath = path.join(scratchDir, 'check.ps1');
    fs.writeFileSync(driverPath, driver, 'utf8');
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', driverPath], { stdio: 'pipe' });
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
});

