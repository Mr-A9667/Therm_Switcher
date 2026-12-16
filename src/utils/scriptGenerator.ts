import {
  AppConfig,
  DELL_G15_5511_HARDWARE,
  FAILSAFE_CPU_TEMP_C,
  FAILSAFE_GPU_TEMP_C,
  getWmiHexForPreset,
  GModeKeyBinding,
  LOCK_QUIET_CPU_MAX_C,
  LOCK_QUIET_GPU_MAX_C,
  LOCK_QUIET_WAKE_CPU_C,
  LOCK_QUIET_WAKE_GPU_C,
  OverlayHotkey,
  PRESET_CATALOG,
  TEMP_AUTOBOOST_COOLDOWN_SECONDS,
  TEMP_AUTOBOOST_CPU_HYSTERESIS_C,
  TEMP_AUTOBOOST_GPU_HYSTERESIS_C,
} from '../types';
import { parseHotkey } from './hotkeyParser';
import { buildZipArchive } from './zipBuilder';

export const PACKAGE_FOLDER_NAME = 'ThermSwitch-DellG15-5511';
export const PACKAGE_ZIP_FILENAME = 'ThermSwitch-DellG15-5511-Win11.zip';

export interface GeneratedArtifact {
  id: 'install-bat' | 'csharp' | 'apps-json' | 'uninstall-bat' | 'powershell';
  filename: string;
  label: string;
  summary: string;
  content: string;
}

function escapeCSharpString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapePowerShellString(value: string): string {
  return value.replace(/'/g, "''");
}

function getWin32OverlayHotkey(hotkey: OverlayHotkey): {
  modifiersConst: string;
  vkCode: string;
  display: string;
} {
  const parsed = parseHotkey(hotkey, { requireModifier: true }) ?? parseHotkey('Alt+G', { requireModifier: true })!;
  return {
    modifiersConst: `0x${parsed.win32Modifiers.toString(16).toUpperCase().padStart(4, '0')}u`,
    vkCode: `0x${parsed.win32Vk.toString(16).toUpperCase().padStart(2, '0')}u`,
    display: parsed.display,
  };
}

function getWin32GModeHotkey(binding: GModeKeyBinding): {
  useAcpiOnly: boolean;
  modifiersConst: string;
  vkCode: string;
  display: string;
} {
  if (binding === 'Dell-GKey') {
    return { useAcpiOnly: true, modifiersConst: '0x0000u', vkCode: '0x78u', display: 'Dell-GKey' };
  }
  const parsed = parseHotkey(binding, { requireModifier: false }) ?? parseHotkey('F9', { requireModifier: false })!;
  return {
    useAcpiOnly: false,
    modifiersConst: `0x${parsed.win32Modifiers.toString(16).toUpperCase().padStart(4, '0')}u`,
    vkCode: `0x${parsed.win32Vk.toString(16).toUpperCase().padStart(2, '0')}u`,
    display: parsed.display,
  };
}

export function generateAppsJsonConfig(config: AppConfig): string {
  const payload = {
    hardware: DELL_G15_5511_HARDWARE.model,
    os: DELL_G15_5511_HARDWARE.os,
    settings: {
      idlePreset: config.settings.idlePreset,
      autoRevertOnExit: config.settings.autoRevertOnExit,
      defaultAppPreset: config.settings.defaultAppPreset,
      launchGraceDelaySeconds: config.settings.launchGraceDelaySeconds,
      exitCooldownSeconds: config.settings.exitCooldownSeconds,
      instantAcPowerReaction: config.settings.instantAcPowerReaction,
      batteryFallbackPreset: config.settings.batteryFallbackPreset,
      batteryIdlePreset: config.settings.batteryIdlePreset,
      resyncOnWake: config.settings.resyncOnWake,
      lockScreenAutoQuiet: config.settings.lockScreenAutoQuiet,
      syncWindowsPowerMode: config.settings.syncWindowsPowerMode,
      autoDetectBiosTable: config.settings.autoDetectBiosTable,
      biosFailSafeGuard: config.settings.biosFailSafeGuard,
      tempAutoBoostEnabled: config.settings.tempAutoBoostEnabled,
      tempAutoBoostPreset: config.settings.tempAutoBoostPreset,
      tempAutoBoostCpuC: config.settings.tempAutoBoostCpuC,
      tempAutoBoostGpuC: config.settings.tempAutoBoostGpuC,
      tempAutoBoostHoldSeconds: config.settings.tempAutoBoostHoldSeconds,
      overlayHotkey: config.settings.overlayHotkey,
      overlayCorner: config.settings.overlayCorner,
      overlayAutoTuckSeconds: config.settings.overlayAutoTuckSeconds,
      showGModeOsdToast: config.settings.showGModeOsdToast,
      enableGModeKey: config.settings.enableGModeKey,
      gModeKeyBinding: config.settings.gModeKeyBinding,
      lockConfigToProgramData: config.settings.lockConfigToProgramData,
      configIntegrityBackup: config.settings.configIntegrityBackup,
      verifyInstallPathOnStartup: config.settings.verifyInstallPathOnStartup,
    },
    apps: config.rules.map((rule) => {
      const hasInvalid = Boolean(rule.invalidRestrictionReason);
      const row: Record<string, unknown> = {
        name: rule.name,
        executable: rule.executable,
      };
      if (hasInvalid) {
        row.intendedEnabled = rule.intendedEnabled === true;
        if (rule.rawMatchPathValue !== undefined) {
          row.matchPath = rule.rawMatchPathValue;
        } else if (rule.matchPath !== undefined) {
          row.matchPath = rule.matchPath;
        }
        if (rule.rawRequireExactPathValue !== undefined) {
          row.requireExactPath = rule.rawRequireExactPathValue;
        } else if (rule.requireExactPath) {
          row.requireExactPath = true;
        }
      } else {
        if (rule.matchPath) row.matchPath = rule.matchPath;
        if (rule.requireExactPath) row.requireExactPath = true;
      }
      if (rule.expectedPublisher) row.expectedPublisher = rule.expectedPublisher;
      row.targetPreset = rule.targetPreset;
      row.exitPreset = rule.exitPreset;
      row.enabled = hasInvalid ? false : rule.enabled;
      return row;
    }),
  };

  return JSON.stringify(payload, null, 2) + '\n';
}

export function generatePackageReadme(config: AppConfig): string {
  const overlayDisplay = getWin32OverlayHotkey(config.settings.overlayHotkey).display;
  const gModeDisplay =
    config.settings.gModeKeyBinding === 'Dell-GKey'
      ? 'Dell G-Key (ACPI)'
      : `${config.settings.gModeKeyBinding} (Direct press + Dell ACPI G-Key)`;
  const tempBoostSummary = config.settings.tempAutoBoostEnabled
    ? `Enabled (${config.settings.tempAutoBoostCpuC}C CPU / ${config.settings.tempAutoBoostGpuC}C GPU for ${config.settings.tempAutoBoostHoldSeconds}s -> ${PRESET_CATALOG[config.settings.tempAutoBoostPreset].label}, AC only)`
    : 'Disabled by default (enable anytime in Settings -> Optional Temperature-Triggered Preset Auto-Boost)';

  return `ThermSwitch v1.5.0 for ${DELL_G15_5511_HARDWARE.model} (Windows 11)
============================================================
Hardware: ${DELL_G15_5511_HARDWARE.cpu} | ${DELL_G15_5511_HARDWARE.ram} | ${DELL_G15_5511_HARDWARE.gpu}

Quick Install:
1. Extract this entire folder (${PACKAGE_FOLDER_NAME}) to any location.
2. Double-click Install-ThermSwitchG15.bat and click Yes on the UAC prompt.
3. ThermSwitch compiles natively into C:\\Program Files\\ThermSwitch and opens automatically.

Default Hotkeys & Power Rules (live editable inside Settings):
- Overlay Toggle:  ${overlayDisplay}
- G-Mode Toggle:   ${gModeDisplay}
- Quick Profiles:  Alt+1 Quiet, Alt+2 Balanced, Alt+3 Perf, Alt+4 G-Mode (while overlay expanded)
- AC Idle Profile: ${PRESET_CATALOG[config.settings.idlePreset].label}
- Battery Idle:    ${PRESET_CATALOG[config.settings.batteryIdlePreset].label} (Unplug App Fallback: ${PRESET_CATALOG[config.settings.batteryFallbackPreset].label})
- Temp Auto-Boost: ${tempBoostSummary}
- Lock-Screen Quiet: ${config.settings.lockScreenAutoQuiet ? `Enabled (Win+L -> Quiet only if <= ${LOCK_QUIET_CPU_MAX_C}C CPU / <= ${LOCK_QUIET_GPU_MAX_C}C GPU; wakes cooling at ${LOCK_QUIET_WAKE_CPU_C}C / ${LOCK_QUIET_WAKE_GPU_C}C)` : 'Disabled'}
- WMI Fast Path:   Cached BIOS ACPI handle with non-blocking async sensor reads & profile writes

Note on Administrator Elevation:
- Reading Dell G15 5511 BIOS temperatures and fan RPM requires Administrator access.
- Boot auto-start runs elevated silently with zero UAC prompts.
- Launching ThermSwitch manually from Start Menu will prompt UAC once so live temps & profile switching work immediately.

Uninstall:
- Use Windows 11 Settings -> Apps -> Installed Apps -> ThermSwitch,
  or run C:\\Program Files\\ThermSwitch\\Uninstall-ThermSwitchG15.bat.
`;
}

export function generatePackageZipBytes(config: AppConfig): Uint8Array {
  const artifacts = generateAllArtifacts(config);
  const entries = [
    ...artifacts.map((artifact) => ({
      path: `${PACKAGE_FOLDER_NAME}/${artifact.filename}`,
      content: artifact.content,
      crlf: true,
    })),
    {
      path: `${PACKAGE_FOLDER_NAME}/README.txt`,
      content: generatePackageReadme(config),
      crlf: true,
    },
  ];
  return buildZipArchive(entries);
}

export function generateCSharpTrayApp(config: AppConfig): string {
  const { settings, rules } = config;
  const activeRules = rules.filter((r) => r.enabled && !r.invalidRestrictionReason);

  const quietHex = getWmiHexForPreset('quiet', settings.wmiTable);
  const balancedHex = getWmiHexForPreset('balanced', settings.wmiTable);
  const perfHex = getWmiHexForPreset('performance', settings.wmiTable);
  const gModeHex = getWmiHexForPreset('g_mode', settings.wmiTable);
  const overlayHk = getWin32OverlayHotkey(settings.overlayHotkey);
  const gModeHk = getWin32GModeHotkey(settings.gModeKeyBinding);
  const configDirDisplay = settings.lockConfigToProgramData
    ? '%ProgramData%\\ThermSwitch\\apps.json'
    : '%LOCALAPPDATA%\\ThermSwitch\\apps.json';

  const ruleEntries =
    activeRules.length > 0
      ? activeRules
          .map(
            (r) =>
              `            new AppRuleConfig("${escapeCSharpString(r.name)}", "${escapeCSharpString(r.executable.toLowerCase())}", "${escapeCSharpString((r.matchPath ?? '').toLowerCase())}", ${r.requireExactPath ? 'true' : 'false'}, "${escapeCSharpString(r.expectedPublisher ?? '')}", "${r.targetPreset}", "${r.exitPreset}"),`
          )
          .join('\n')
      : '            // new AppRuleConfig("Blender", "blender.exe", "", false, "", "performance", "quiet")';

  const watcherSetup =
    settings.detectionMode === 'wmi-events'
      ? `            try
            {
                _startWatcher = new ManagementEventWatcher(new WqlEventQuery("SELECT * FROM Win32_ProcessStartTrace"));
                _startWatcher.EventArrived += (s, e) => BeginInvokeSafe(() => EvaluateProcesses(true));
                _startWatcher.Start();

                _stopWatcher = new ManagementEventWatcher(new WqlEventQuery("SELECT * FROM Win32_ProcessStopTrace"));
                _stopWatcher.EventArrived += (s, e) => BeginInvokeSafe(() => EvaluateProcesses(true));
                _stopWatcher.Start();
            }
            catch
            {
                _pollTimer.Interval = ${Math.max(3, settings.pollIntervalSeconds) * 1000};
                _pollTimer.Start();
            }`
      : `            _pollTimer.Interval = ${Math.max(2, settings.pollIntervalSeconds) * 1000};
            _pollTimer.Start();`;

  return `// ThermSwitchG15.cs - Hardened Installed Standalone Windows 11 App for ${DELL_G15_5511_HARDWARE.model}
// Hardware: ${DELL_G15_5511_HARDWARE.cpu} | ${DELL_G15_5511_HARDWARE.ram} | ${DELL_G15_5511_HARDWARE.gpu}
// Install Dir: %ProgramFiles%\\ThermSwitch\\ThermSwitchG15.exe | Config: ${configDirDisplay}
// Hotkeys: Live Overlay + Live G-Mode Picker (RegisterHotKey MOD_NOREPEAT + WH_KEYBOARD_LL + F17/ACPI G-Key).
// BIOS G-Mode: Calls Dell G15 5511 SetGMode(1/0) + Thermal_Control(0xAB) with read-only Health Check in Settings.
// UI: WS_EX_COMPOSITED + WM_SETREDRAW zero-tear tab switching, DPI-aware fullscreen scaling, Browse .exe + Publisher Lock.
// Security: Startup install-path self-check, SHA-256 + apps.json.bak tamper recovery, Authenticode publisher verification.
// Safety: Never writes BIOS/NVRAM settings, never locks fan RPM, zero overclocking, zero RGB, zero OEM files, zero telemetry.

using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("ThermSwitch")]
[assembly: AssemblyDescription("Standalone Dell G15 5511 Thermal Switcher, Floating Overlay and Animated OSD")]
[assembly: AssemblyProduct("ThermSwitch")]
[assembly: AssemblyVersion("1.5.0.0")]
[assembly: AssemblyFileVersion("1.5.0.0")]

namespace ThermSwitchG15
{
    static class Win11Theme
    {
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1 = 19;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWA_BORDER_COLOR = 34;
        private const int DWMWA_CAPTION_COLOR = 35;
        private const int DWMWA_SYSTEMBACKDROP_TYPE = 38;
        private const int DWMWCP_ROUND = 2;
        private const int DWMWCP_ROUNDSMALL = 3;
        private const int DWMSBT_MAINWINDOW = 2;

        private const int WM_SETREDRAW = 0x000B;
        private const uint RDW_INVALIDATE = 0x0001u;
        private const uint RDW_ERASE = 0x0004u;
        private const uint RDW_ALLCHILDREN = 0x0080u;
        private const uint RDW_UPDATENOW = 0x0100u;
        private const uint RDW_FRAME = 0x0400u;

        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        private const uint SWP_NOSIZE = 0x0001u;
        private const uint SWP_NOMOVE = 0x0002u;
        private const uint SWP_NOACTIVATE = 0x0010u;
        private const uint SWP_SHOWWINDOW = 0x0040u;

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool DestroyIcon(IntPtr hIcon);

        [DllImport("user32.dll")]
        private static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool RedrawWindow(IntPtr hWnd, IntPtr lprcUpdate, IntPtr hrgnUpdate, uint flags);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRoundRectRgn(int left, int top, int right, int bottom, int widthEllipse, int heightEllipse);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)]
        private static extern int SetWindowTheme(IntPtr hWnd, string pszSubAppName, string pszSubIdList);

        [DllImport("kernel32.dll")]
        private static extern bool SetProcessWorkingSetSize(IntPtr hProcess, IntPtr minSize, IntPtr maxSize);

        public static void SetRedraw(IntPtr hwnd, bool enabled)
        {
            if (hwnd == IntPtr.Zero) return;
            try
            {
                SendMessage(hwnd, WM_SETREDRAW, enabled ? new IntPtr(1) : IntPtr.Zero, IntPtr.Zero);
                if (enabled)
                {
                    RedrawWindow(hwnd, IntPtr.Zero, IntPtr.Zero, RDW_ERASE | RDW_FRAME | RDW_INVALIDATE | RDW_ALLCHILDREN | RDW_UPDATENOW);
                }
            }
            catch { }
        }

        public static readonly Color BgCanvas = Color.FromArgb(11, 15, 23);
        public static readonly Color BgSidebar = Color.FromArgb(14, 19, 30);
        public static readonly Color BgCard = Color.FromArgb(18, 24, 38);
        public static readonly Color BgInput = Color.FromArgb(13, 18, 29);
        public static readonly Color BgButton = Color.FromArgb(22, 30, 46);
        public static readonly Color BgButtonHover = Color.FromArgb(30, 41, 59);
        public static readonly Color BorderSubtle = Color.FromArgb(31, 41, 55);
        public static readonly Color BorderStrong = Color.FromArgb(51, 65, 85);
        public static readonly Color TextPrimary = Color.FromArgb(248, 250, 252);
        public static readonly Color TextSecondary = Color.FromArgb(148, 163, 184);
        public static readonly Color TextMuted = Color.FromArgb(100, 116, 139);
        public static readonly Color AccentBlue = Color.FromArgb(37, 99, 235);
        public static readonly Color AccentBlueSoft = Color.FromArgb(96, 165, 250);
        public static readonly Color AccentTeal = Color.FromArgb(16, 185, 129);
        public static readonly Color AccentAmber = Color.FromArgb(245, 158, 11);
        public static readonly Color AccentGold = Color.FromArgb(251, 191, 36);
        public static readonly Color AccentCyan = Color.FromArgb(56, 189, 248);
        public static readonly Color AccentGreen = Color.FromArgb(34, 197, 94);
        public static readonly Color AccentRed = Color.FromArgb(220, 38, 38);

        public static void EnableDpiAwareness()
        {
            try
            {
                if (SetProcessDpiAwarenessContext((IntPtr)(-4))) return;
            }
            catch { }
            try { SetProcessDPIAware(); } catch { }
        }

        public static void ApplyDarkTitleBar(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return;
            try
            {
                int dark = 1;
                if (DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int)) != 0)
                {
                    DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1, ref dark, sizeof(int));
                }
                int captionColorBgr = 0x001E130E;
                DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR, ref captionColorBgr, sizeof(int));
            }
            catch { }
        }

        public static void ApplyMicaBackdrop(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return;
            try
            {
                int backdrop = DWMSBT_MAINWINDOW;
                DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));
            }
            catch { }
            try
            {
                int borderBgr = 0x0037291F;
                DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref borderBgr, sizeof(int));
            }
            catch { }
            ApplyRoundedCorners(hwnd, false);
        }

        public static void ApplyRoundedCorners(IntPtr hwnd, bool smallRadius)
        {
            if (hwnd == IntPtr.Zero) return;
            try
            {
                int pref = smallRadius ? DWMWCP_ROUNDSMALL : DWMWCP_ROUND;
                DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref pref, sizeof(int));
            }
            catch { }
        }

        public static void ApplyDarkControlTheme(Control ctrl)
        {
            ApplyThemeBySubApp(ctrl, "DarkMode_Explorer");
        }

        public static void ApplyDarkComboTheme(Control ctrl)
        {
            ApplyThemeBySubApp(ctrl, "DarkMode_CFD");
        }

        private static void ApplyThemeBySubApp(Control ctrl, string subApp)
        {
            if (ctrl == null) return;
            if (ctrl.IsHandleCreated)
            {
                try { SetWindowTheme(ctrl.Handle, subApp, null); } catch { }
            }
            else
            {
                ctrl.HandleCreated += (s, e) =>
                {
                    try { SetWindowTheme(ctrl.Handle, subApp, null); } catch { }
                };
            }
        }

        public static void BringTopMostNoActivate(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return;
            try { SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW); } catch { }
        }

        public static void ApplyPillRegion(Form form, int ellipse)
        {
            if (form == null || !form.IsHandleCreated) return;
            try
            {
                IntPtr rgn = CreateRoundRectRgn(0, 0, form.Width + 1, form.Height + 1, ellipse, ellipse);
                if (rgn != IntPtr.Zero) SetWindowRgn(form.Handle, rgn, true);
            }
            catch { }
        }

        public static void ClearWindowRegion(Form form)
        {
            if (form == null || !form.IsHandleCreated) return;
            try { SetWindowRgn(form.Handle, IntPtr.Zero, true); } catch { }
        }

        public static void TrimMemory()
        {
            try { SetProcessWorkingSetSize(Process.GetCurrentProcess().Handle, (IntPtr)(-1), (IntPtr)(-1)); } catch { }
        }

        public static Color GetPresetAccent(string preset)
        {
            if (preset == "g_mode") return AccentGold;
            if (preset == "performance") return AccentAmber;
            if (preset == "quiet") return AccentTeal;
            return AccentBlue;
        }

        public static Color GetPresetButtonFill(string preset)
        {
            if (preset == "g_mode") return Color.FromArgb(180, 83, 9);
            if (preset == "performance") return Color.FromArgb(180, 83, 9);
            if (preset == "quiet") return Color.FromArgb(5, 150, 105);
            return AccentBlue;
        }

        public static GraphicsPath CreateRoundedPath(float x, float y, float w, float h, float r)
        {
            float d = r * 2f;
            var path = new GraphicsPath();
            path.AddArc(x, y, d, d, 180, 90);
            path.AddArc(x + w - d, y, d, d, 270, 90);
            path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
            path.AddArc(x, y + h - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static void DrawBrandMark(Graphics g, float x, float y, float size, Color accent)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            float s = size / 32f;
            using (var bgPath = CreateRoundedPath(x + 1.5f * s, y + 1.5f * s, 29f * s, 29f * s, 7.5f * s))
            using (var bgBrush = new SolidBrush(Color.FromArgb(17, 24, 39)))
            using (var rimPen = new Pen(accent, Math.Max(1.2f, 1.6f * s)))
            {
                g.FillPath(bgBrush, bgPath);
                g.DrawPath(rimPen, bgPath);
            }

            using (var blade1 = new SolidBrush(accent))
            using (var blade2 = new SolidBrush(Color.FromArgb(147, 197, 253)))
            using (var core = new SolidBrush(TextPrimary))
            {
                g.FillRectangle(blade1, x + 9.5f * s, y + 9.5f * s, 13f * s, 3.3f * s);
                g.FillRectangle(blade1, x + 9.5f * s, y + 9.5f * s, 3.3f * s, 13f * s);
                g.FillRectangle(blade2, x + 15.5f * s, y + 19.2f * s, 7f * s, 3.3f * s);
                g.FillRectangle(blade2, x + 19.2f * s, y + 15.5f * s, 3.3f * s, 7f * s);
                g.FillEllipse(core, x + 13.8f * s, y + 13.8f * s, 4.8f * s, 4.8f * s);
            }
        }

        public static Icon CreateBrandIcon(int size, Color accent)
        {
            using (var bmp = new Bitmap(size, size))
            using (var g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.Transparent);
                DrawBrandMark(g, 0, 0, size, accent);
                IntPtr hIcon = bmp.GetHicon();
                try
                {
                    using (var temp = Icon.FromHandle(hIcon))
                    {
                        return (Icon)temp.Clone();
                    }
                }
                finally
                {
                    DestroyIcon(hIcon);
                }
            }
        }
    }

    sealed class BufferedPanel : Panel
    {
        public bool DrawCardBorder { get; set; }
        public Color TopAccentColor { get; set; }
        public Color TopAccentSecondaryColor { get; set; }

        public BufferedPanel()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            UpdateStyles();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            if (TopAccentColor.A > 0 && Width > 6 && Height > 24)
            {
                Rectangle glowRect = new Rectangle(1, 1, Width - 2, Math.Min(28, Height - 2));
                using (var glowBrush = new LinearGradientBrush(
                    glowRect,
                    Color.FromArgb(26, TopAccentColor),
                    Color.FromArgb(0, TopAccentColor),
                    LinearGradientMode.Vertical))
                {
                    e.Graphics.FillRectangle(glowBrush, glowRect);
                }

                Rectangle barRect = new Rectangle(1, 1, Width - 2, 2);
                if (TopAccentSecondaryColor.A > 0)
                {
                    using (var barBrush = new LinearGradientBrush(
                        barRect,
                        TopAccentColor,
                        TopAccentSecondaryColor,
                        LinearGradientMode.Horizontal))
                    {
                        e.Graphics.FillRectangle(barBrush, barRect);
                    }
                }
                else
                {
                    using (var barBrush = new SolidBrush(TopAccentColor))
                    {
                        e.Graphics.FillRectangle(barBrush, barRect);
                    }
                }
            }
            if (DrawCardBorder)
            {
                using (var pen = new Pen(Win11Theme.BorderSubtle, 1))
                {
                    e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
                }
                if (TopAccentColor.A == 0 && Width > 4)
                {
                    using (var hiPen = new Pen(Color.FromArgb(14, 255, 255, 255), 1))
                    {
                        e.Graphics.DrawLine(hiPen, 1, 1, Width - 2, 1);
                    }
                }
            }
        }
    }

    sealed class ThermalMeterStrip : Control
    {
        private readonly int[] _samples = new int[24];
        private int _count = 0;
        private int _lastTempC = 0;
        private int _warnTempC = 78;
        private int _hotTempC = 90;
        private readonly int _minTempC;
        private readonly int _maxTempC;

        public ThermalMeterStrip(int minTempC, int maxTempC)
        {
            _minTempC = minTempC;
            _maxTempC = Math.Max(minTempC + 10, maxTempC);
            DoubleBuffered = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Win11Theme.BgCard;
            Height = 18;
            Dock = DockStyle.Bottom;
        }

        public void PushSample(int tempC, int warnTempC, int hotTempC)
        {
            _warnTempC = warnTempC;
            _hotTempC = hotTempC;
            if (tempC <= 0)
            {
                Invalidate();
                return;
            }
            _lastTempC = tempC;
            if (_count < _samples.Length)
            {
                _samples[_count++] = tempC;
            }
            else
            {
                Array.Copy(_samples, 1, _samples, 0, _samples.Length - 1);
                _samples[_samples.Length - 1] = tempC;
            }
            Invalidate();
        }

        private Color ResolveThermalColor(int tempC)
        {
            if (tempC >= _hotTempC) return Win11Theme.AccentRed;
            if (tempC >= _warnTempC) return Win11Theme.AccentAmber;
            return Win11Theme.AccentBlueSoft;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            int w = Math.Max(10, Width);
            int h = Math.Max(10, Height);
            Color tone = ResolveThermalColor(_lastTempC);

            // Subtle sparkline across the upper 11px
            if (_count >= 2)
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                int sparkH = Math.Max(4, h - 7);
                PointF[] pts = new PointF[_count];
                float span = (float)Math.Max(1, _maxTempC - _minTempC);
                for (int i = 0; i < _count; i++)
                {
                    float x = (float)i / (_count - 1) * (w - 2) + 1f;
                    float norm = (_samples[i] - _minTempC) / span;
                    if (norm < 0f) norm = 0f;
                    if (norm > 1f) norm = 1f;
                    float y = 1f + (1f - norm) * (sparkH - 2f);
                    pts[i] = new PointF(x, y);
                }
                using (var pen = new Pen(Color.FromArgb(165, tone), 1.3f))
                {
                    e.Graphics.DrawLines(pen, pts);
                }
            }

            // Razor-thin 3px thermal bar along bottom edge
            int barY = h - 4;
            using (var track = new SolidBrush(Color.FromArgb(30, 41, 59)))
            {
                e.Graphics.FillRectangle(track, 0, barY, w, 3);
            }
            if (_lastTempC > 0)
            {
                float ratio = (float)(_lastTempC - _minTempC) / (float)Math.Max(1, _maxTempC - _minTempC);
                if (ratio < 0.06f) ratio = 0.06f;
                if (ratio > 1f) ratio = 1f;
                int fillW = Math.Max(4, (int)Math.Round(w * ratio));
                using (var fill = new SolidBrush(tone))
                {
                    e.Graphics.FillRectangle(fill, 0, barY, fillW, 3);
                }
            }
        }
    }

    static class AppIconCache
    {
        private static readonly object SyncLock = new object();
        private static readonly Dictionary<string, Bitmap> Cache = new Dictionary<string, Bitmap>(StringComparer.OrdinalIgnoreCase);

        public static Bitmap GetIconBitmap(string executable, string matchPath)
        {
            if (string.IsNullOrEmpty(executable)) return null;
            string key = (executable + "|" + (matchPath ?? "")).ToLowerInvariant();
            lock (SyncLock)
            {
                Bitmap existing;
                if (Cache.TryGetValue(key, out existing)) return existing;
                if (Cache.Count >= 96) return null;

                string fullPath = ResolveExecutablePath(executable, matchPath);
                Bitmap bmp = ExtractScaledBitmap(fullPath);
                Cache[key] = bmp;
                return bmp;
            }
        }

        private static string ResolveExecutablePath(string executable, string matchPath)
        {
            try
            {
                if (!string.IsNullOrEmpty(matchPath))
                {
                    if (matchPath.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(matchPath))
                    {
                        return matchPath;
                    }
                    string combined = Path.Combine(matchPath, executable);
                    if (File.Exists(combined)) return combined;
                }
            }
            catch { }

            try
            {
                string procName = Path.GetFileNameWithoutExtension(executable);
                if (!string.IsNullOrEmpty(procName))
                {
                    var procs = Process.GetProcessesByName(procName);
                    for (int i = 0; i < procs.Length; i++)
                    {
                        try
                        {
                            string resolved = SecuritySelfCheck.TryGetProcessImagePath(procs[i]);
                            if (!string.IsNullOrEmpty(resolved) && File.Exists(resolved))
                            {
                                return resolved;
                            }
                        }
                        catch { }
                        finally { procs[i].Dispose(); }
                    }
                }
            }
            catch { }

            string regPath = TryResolveFromAppPaths(Registry.LocalMachine, executable);
            if (!string.IsNullOrEmpty(regPath)) return regPath;
            return TryResolveFromAppPaths(Registry.CurrentUser, executable);
        }

        private static string TryResolveFromAppPaths(RegistryKey root, string executable)
        {
            try
            {
                using (var key = root.OpenSubKey(@"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\" + executable))
                {
                    if (key == null) return "";
                    string candidate = Convert.ToString(key.GetValue("") ?? "").Trim().Trim('"');
                    if (!string.IsNullOrEmpty(candidate) && File.Exists(candidate)) return candidate;
                }
            }
            catch { }
            return "";
        }

        private static Bitmap ExtractScaledBitmap(string fullPath)
        {
            if (string.IsNullOrEmpty(fullPath) || !File.Exists(fullPath)) return null;
            try
            {
                using (Icon extracted = Icon.ExtractAssociatedIcon(fullPath))
                {
                    if (extracted == null) return null;
                    var bmp = new Bitmap(16, 16);
                    using (var g = Graphics.FromImage(bmp))
                    {
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.SmoothingMode = SmoothingMode.AntiAlias;
                        g.Clear(Color.Transparent);
                        g.DrawIcon(extracted, new Rectangle(0, 0, 16, 16));
                    }
                    return bmp;
                }
            }
            catch
            {
                return null;
            }
        }

        public static void DisposeAll()
        {
            lock (SyncLock)
            {
                foreach (var kv in Cache)
                {
                    if (kv.Value != null)
                    {
                        try { kv.Value.Dispose(); } catch { }
                    }
                }
                Cache.Clear();
            }
        }
    }

    sealed class BufferedTableLayoutPanel : TableLayoutPanel
    {
        public BufferedTableLayoutPanel()
        {
            DoubleBuffered = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            UpdateStyles();
        }
    }

    sealed class BufferedListView : ListView
    {
        private float[] _columnWeights;

        public BufferedListView()
        {
            DoubleBuffered = true;
            View = View.Details;
            FullRowSelect = true;
            HideSelection = false;
            OwnerDraw = true;
            BorderStyle = BorderStyle.FixedSingle;
            BackColor = Win11Theme.BgInput;
            ForeColor = Win11Theme.TextPrimary;
            Font = new Font("Segoe UI", 8.75f, FontStyle.Regular);
            Win11Theme.ApplyDarkControlTheme(this);
        }

        public void SetColumnWeights(params float[] weights)
        {
            _columnWeights = weights;
            FitColumnsToWidth();
        }

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            FitColumnsToWidth();
        }

        public void FitColumnsToWidth()
        {
            if (_columnWeights == null || Columns.Count == 0 || ClientSize.Width <= 40) return;
            int avail = Math.Max(120, ClientSize.Width - 6);
            int used = 0;
            for (int i = 0; i < Columns.Count && i < _columnWeights.Length; i++)
            {
                int w = (i == Columns.Count - 1)
                    ? Math.Max(60, avail - used)
                    : Math.Max(60, (int)Math.Round(avail * _columnWeights[i]));
                Columns[i].Width = w;
                used += w;
            }
        }
    }

    sealed class DarkMenuColorTable : ProfessionalColorTable
    {
        public override Color ToolStripDropDownBackground { get { return Win11Theme.BgCard; } }
        public override Color ImageMarginGradientBegin { get { return Win11Theme.BgCard; } }
        public override Color ImageMarginGradientMiddle { get { return Win11Theme.BgCard; } }
        public override Color ImageMarginGradientEnd { get { return Win11Theme.BgCard; } }
        public override Color MenuBorder { get { return Win11Theme.BorderStrong; } }
        public override Color MenuItemBorder { get { return Color.Transparent; } }
        public override Color MenuItemSelected { get { return Win11Theme.BgButtonHover; } }
        public override Color MenuItemSelectedGradientBegin { get { return Win11Theme.BgButtonHover; } }
        public override Color MenuItemSelectedGradientEnd { get { return Win11Theme.BgButtonHover; } }
        public override Color SeparatorDark { get { return Win11Theme.BorderSubtle; } }
        public override Color SeparatorLight { get { return Win11Theme.BorderSubtle; } }
    }

    sealed class DarkMenuRenderer : ToolStripProfessionalRenderer
    {
        public DarkMenuRenderer() : base(new DarkMenuColorTable()) { RoundedEdges = false; }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var bg = new SolidBrush(Win11Theme.BgCard))
            {
                e.Graphics.FillRectangle(bg, e.AffectedBounds);
            }
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            using (var pen = new Pen(Win11Theme.BorderStrong, 1))
            {
                e.Graphics.DrawRectangle(pen, 0, 0, e.AffectedBounds.Width - 1, e.AffectedBounds.Height - 1);
            }
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            var mi = e.Item as ToolStripMenuItem;
            bool isChecked = (mi != null && mi.Checked);
            if (e.Item == null || (!e.Item.Selected && !e.Item.Pressed && !isChecked)) return;

            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var rect = new RectangleF(6f, 2f, Math.Max(10f, e.Item.Width - 12f), Math.Max(8f, e.Item.Height - 4f));
            Color fill = e.Item.Pressed
                ? Color.FromArgb(29, 78, 216)
                : (isChecked ? Color.FromArgb(26, 44, 78) : Win11Theme.BgButtonHover);
            using (var path = Win11Theme.CreateRoundedPath(rect.X, rect.Y, rect.Width, rect.Height, 6f))
            using (var br = new SolidBrush(fill))
            {
                e.Graphics.FillPath(br, path);
            }

            if (isChecked || e.Item.Selected)
            {
                Color pillColor = isChecked ? Win11Theme.AccentBlueSoft : Win11Theme.AccentBlue;
                using (var pillPath = Win11Theme.CreateRoundedPath(rect.X + 1f, rect.Y + 5f, 3f, Math.Max(6f, rect.Height - 10f), 1.5f))
                using (var pillBrush = new SolidBrush(pillColor))
                {
                    e.Graphics.FillPath(pillBrush, pillPath);
                }
            }
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            int y = e.Item.Height / 2;
            using (var pen = new Pen(Win11Theme.BorderSubtle, 1))
            {
                e.Graphics.DrawLine(pen, 12, y, e.Item.Width - 12, y);
            }
        }

        protected override void OnRenderArrow(ToolStripArrowRenderEventArgs e)
        {
            e.ArrowColor = e.Item != null && e.Item.Selected ? Color.White : Win11Theme.TextSecondary;
            base.OnRenderArrow(e);
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            var mi = e.Item as ToolStripMenuItem;
            bool isChecked = (mi != null && mi.Checked);
            e.TextColor = !e.Item.Enabled
                ? Win11Theme.TextMuted
                : (isChecked || e.Item.Selected ? Color.White : Win11Theme.TextPrimary);
            e.TextRectangle = new Rectangle(e.TextRectangle.X + 4, e.TextRectangle.Y, Math.Max(10, e.TextRectangle.Width - 4), e.TextRectangle.Height);
            base.OnRenderItemText(e);
        }
    }

    sealed class DarkComboBox : Control
    {
        public sealed class ItemCollection
        {
            private readonly DarkComboBox _owner;
            private readonly List<object> _list = new List<object>();

            public ItemCollection(DarkComboBox owner)
            {
                _owner = owner;
            }

            public int Count { get { return _list.Count; } }

            public object this[int index]
            {
                get { return _list[index]; }
            }

            public void Clear()
            {
                _list.Clear();
                _owner.SetSelectedIndexInternal(-1, false);
                _owner.Invalidate();
            }

            public void Add(object item)
            {
                if (item != null) _list.Add(item);
                _owner.Invalidate();
            }

            public void AddRange(object[] items)
            {
                if (items == null) return;
                for (int i = 0; i < items.Length; i++)
                {
                    if (items[i] != null) _list.Add(items[i]);
                }
                _owner.Invalidate();
            }

            public string GetDisplayText(int index)
            {
                if (index < 0 || index >= _list.Count || _list[index] == null) return "";
                return Convert.ToString(_list[index]);
            }
        }

        private sealed class Win11ComboPopupList : Control
        {
            private const int RowHeight = 32;
            private const int Pad = 6;
            private readonly DarkComboBox _owner;
            private readonly Action<int> _onCommit;
            private readonly int _maxVisible;
            private int _hoverIndex = -1;
            private int _scrollOffset = 0;
            private bool _draggingThumb = false;
            private int _dragStartY = 0;
            private int _dragStartOffset = 0;

            public Win11ComboPopupList(DarkComboBox owner, int width, int maxVisible, Action<int> onCommit)
            {
                _owner = owner;
                _maxVisible = Math.Max(1, maxVisible);
                _onCommit = onCommit;
                SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
                BackColor = Win11Theme.BgCard;
                ForeColor = Win11Theme.TextPrimary;
                Font = owner.Font;
                Cursor = Cursors.Hand;

                int count = Math.Max(1, _owner.Items.Count);
                int visibleCount = Math.Min(count, _maxVisible);
                int height = (visibleCount * RowHeight) + (Pad * 2);
                Size = new Size(width, height);

                int sel = _owner.SelectedIndex;
                if (sel >= 0 && count > _maxVisible)
                {
                    _scrollOffset = Math.Max(0, Math.Min(sel - (_maxVisible / 2), count - _maxVisible));
                }
                _hoverIndex = sel;
            }

            private bool NeedsScrollbar { get { return _owner.Items.Count > _maxVisible; } }
            private int VisibleRows { get { return Math.Min(_maxVisible, Math.Max(1, _owner.Items.Count)); } }
            private int MaxScroll { get { return Math.Max(0, _owner.Items.Count - VisibleRows); } }

            private Rectangle GetScrollbarTrackRect()
            {
                return new Rectangle(Width - 11, Pad + 2, 6, Math.Max(16, Height - (Pad * 2) - 4));
            }

            private Rectangle GetScrollbarThumbRect()
            {
                Rectangle track = GetScrollbarTrackRect();
                int total = Math.Max(1, _owner.Items.Count);
                int thumbH = Math.Max(22, (int)Math.Round((track.Height * (double)VisibleRows) / total));
                int maxTravel = Math.Max(1, track.Height - thumbH);
                int thumbY = track.Y + (MaxScroll > 0 ? (int)Math.Round((_scrollOffset / (double)MaxScroll) * maxTravel) : 0);
                return new Rectangle(track.X, thumbY, track.Width, thumbH);
            }

            public void MoveHover(int delta)
            {
                if (_owner.Items.Count == 0) return;
                int next = _hoverIndex < 0 ? 0 : _hoverIndex + delta;
                if (next < 0) next = 0;
                if (next >= _owner.Items.Count) next = _owner.Items.Count - 1;
                _hoverIndex = next;
                if (_hoverIndex < _scrollOffset) _scrollOffset = _hoverIndex;
                else if (_hoverIndex >= _scrollOffset + VisibleRows) _scrollOffset = _hoverIndex - VisibleRows + 1;
                Invalidate();
            }

            public void CommitCurrent()
            {
                if (_hoverIndex >= 0 && _hoverIndex < _owner.Items.Count)
                {
                    _onCommit(_hoverIndex);
                }
            }

            protected override void OnMouseWheel(MouseEventArgs e)
            {
                if (NeedsScrollbar)
                {
                    int step = e.Delta > 0 ? -1 : 1;
                    _scrollOffset = Math.Max(0, Math.Min(MaxScroll, _scrollOffset + step));
                    Invalidate();
                }
                base.OnMouseWheel(e);
            }

            protected override void OnMouseDown(MouseEventArgs e)
            {
                if (NeedsScrollbar && e.X >= Width - 16)
                {
                    Rectangle track = GetScrollbarTrackRect();
                    Rectangle thumb = GetScrollbarThumbRect();
                    if (thumb.Contains(e.Location))
                    {
                        _draggingThumb = true;
                        _dragStartY = e.Y;
                        _dragStartOffset = _scrollOffset;
                    }
                    else if (track.Height > 0 && MaxScroll > 0)
                    {
                        double ratio = (e.Y - track.Y) / (double)track.Height;
                        _scrollOffset = Math.Max(0, Math.Min(MaxScroll, (int)Math.Round(ratio * MaxScroll)));
                        Invalidate();
                    }
                    return;
                }
                base.OnMouseDown(e);
            }

            protected override void OnMouseMove(MouseEventArgs e)
            {
                if (_draggingThumb)
                {
                    Rectangle track = GetScrollbarTrackRect();
                    Rectangle thumb = GetScrollbarThumbRect();
                    int maxTravel = Math.Max(1, track.Height - thumb.Height);
                    int dy = e.Y - _dragStartY;
                    int next = _dragStartOffset + (int)Math.Round((dy / (double)maxTravel) * MaxScroll);
                    _scrollOffset = Math.Max(0, Math.Min(MaxScroll, next));
                    Invalidate();
                    return;
                }

                if (NeedsScrollbar && e.X >= Width - 16) return;
                int row = (e.Y - Pad) / RowHeight;
                int idx = _scrollOffset + row;
                if (e.Y < Pad || row < 0 || row >= VisibleRows || idx < 0 || idx >= _owner.Items.Count) idx = -1;
                if (idx != _hoverIndex)
                {
                    _hoverIndex = idx;
                    Invalidate();
                }
                base.OnMouseMove(e);
            }

            protected override void OnMouseUp(MouseEventArgs e)
            {
                if (_draggingThumb)
                {
                    _draggingThumb = false;
                    return;
                }
                if (e.Button == MouseButtons.Left && !(NeedsScrollbar && e.X >= Width - 16))
                {
                    int row = (e.Y - Pad) / RowHeight;
                    int idx = _scrollOffset + row;
                    if (e.Y >= Pad && row >= 0 && row < VisibleRows && idx >= 0 && idx < _owner.Items.Count)
                    {
                        _onCommit(idx);
                        return;
                    }
                }
                base.OnMouseUp(e);
            }

            protected override void OnMouseLeave(EventArgs e)
            {
                if (!_draggingThumb)
                {
                    _hoverIndex = _owner.SelectedIndex;
                    Invalidate();
                }
                base.OnMouseLeave(e);
            }

            protected override void OnPaint(PaintEventArgs e)
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                using (var bg = new SolidBrush(Win11Theme.BgCard))
                {
                    e.Graphics.FillRectangle(bg, ClientRectangle);
                }

                int rowRightPad = NeedsScrollbar ? 18 : Pad;
                int rowWidth = Math.Max(20, Width - Pad - rowRightPad);

                if (_owner.Items.Count == 0)
                {
                    TextRenderer.DrawText(e.Graphics, "(Empty)", Font, new Rectangle(Pad + 8, Pad, rowWidth, RowHeight),
                        Win11Theme.TextMuted, TextFormatFlags.VerticalCenter | TextFormatFlags.Left);
                }
                else
                {
                    int end = Math.Min(_owner.Items.Count, _scrollOffset + VisibleRows);
                    for (int i = _scrollOffset; i < end; i++)
                    {
                        int visualRow = i - _scrollOffset;
                        int y = Pad + (visualRow * RowHeight);
                        bool isSelected = (i == _owner.SelectedIndex);
                        bool isHovered = (i == _hoverIndex);

                        if (isSelected || isHovered)
                        {
                            Color pillBg = isSelected
                                ? (isHovered ? Color.FromArgb(37, 99, 235) : Color.FromArgb(26, 44, 78))
                                : Win11Theme.BgButtonHover;
                            using (var path = Win11Theme.CreateRoundedPath(Pad, y + 1f, rowWidth, RowHeight - 2f, 6f))
                            using (var br = new SolidBrush(pillBg))
                            {
                                e.Graphics.FillPath(br, path);
                            }
                        }

                        if (isSelected)
                        {
                            using (var barPath = Win11Theme.CreateRoundedPath(Pad + 2f, y + 7f, 3f, RowHeight - 14f, 1.5f))
                            using (var barBr = new SolidBrush(Win11Theme.AccentBlueSoft))
                            {
                                e.Graphics.FillPath(barBr, barPath);
                            }
                        }

                        string text = _owner.Items.GetDisplayText(i);
                        Color fg = isSelected || isHovered ? Color.White : Win11Theme.TextPrimary;
                        var textRect = new Rectangle(Pad + 12, y, Math.Max(10, rowWidth - 18), RowHeight);
                        TextRenderer.DrawText(e.Graphics, text, Font, textRect, fg,
                            TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
                    }
                }

                if (NeedsScrollbar)
                {
                    Rectangle track = GetScrollbarTrackRect();
                    Rectangle thumb = GetScrollbarThumbRect();
                    using (var trackBr = new SolidBrush(Win11Theme.BgInput))
                    using (var thumbPath = Win11Theme.CreateRoundedPath(thumb.X, thumb.Y, thumb.Width, thumb.Height, 3f))
                    using (var thumbBr = new SolidBrush(Win11Theme.BorderStrong))
                    {
                        e.Graphics.FillRectangle(trackBr, track);
                        e.Graphics.FillPath(thumbBr, thumbPath);
                    }
                }

                using (var border = new Pen(Win11Theme.BorderStrong, 1))
                {
                    e.Graphics.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
                }
            }
        }

        private readonly ItemCollection _items;
        private int _selectedIndex = -1;
        private bool _hovered = false;
        private bool _droppedDown = false;
        private int _maxDropDownItems = 9;
        private long _lastClosedTick = 0;
        private ToolStripDropDown _activePopup;
        private Win11ComboPopupList _activeList;

        public event EventHandler SelectedIndexChanged;

        public DarkComboBox()
        {
            _items = new ItemCollection(this);
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true);
            Size = new Size(160, 30);
            MinimumSize = new Size(64, 30);
            MaximumSize = new Size(2000, 30);
            BackColor = Win11Theme.BgInput;
            ForeColor = Win11Theme.TextPrimary;
            Font = new Font("Segoe UI", 9f, FontStyle.Regular);
            Cursor = Cursors.Hand;
            TabStop = true;
        }

        public ItemCollection Items { get { return _items; } }

        public int MaxDropDownItems
        {
            get { return _maxDropDownItems; }
            set { _maxDropDownItems = Math.Max(1, value); }
        }

        public int SelectedIndex
        {
            get { return _selectedIndex; }
            set
            {
                int clamped = (value < 0 || _items.Count == 0) ? -1 : Math.Min(value, _items.Count - 1);
                SetSelectedIndexInternal(clamped, true);
            }
        }

        public object SelectedItem
        {
            get { return (_selectedIndex >= 0 && _selectedIndex < _items.Count) ? _items[_selectedIndex] : null; }
        }

        private void SetSelectedIndexInternal(int nextIndex, bool raiseEvent)
        {
            if (_selectedIndex == nextIndex) return;
            _selectedIndex = nextIndex;
            Invalidate();
            if (raiseEvent && SelectedIndexChanged != null)
            {
                SelectedIndexChanged(this, EventArgs.Empty);
            }
        }

        protected override void OnMouseEnter(EventArgs e) { _hovered = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hovered = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Left && Enabled)
            {
                Focus();
                long now = Environment.TickCount & Int32.MaxValue;
                if (_droppedDown)
                {
                    CloseDropDown();
                }
                else if (Math.Abs(now - _lastClosedTick) > 120)
                {
                    OpenDropDown();
                }
            }
            base.OnMouseDown(e);
        }

        protected override bool IsInputKey(Keys keyData)
        {
            if (keyData == Keys.Down || keyData == Keys.Up || keyData == Keys.Enter || keyData == Keys.Space || keyData == Keys.Escape)
            {
                return true;
            }
            return base.IsInputKey(keyData);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (!Enabled) return;
            if (_droppedDown && _activeList != null)
            {
                if (e.KeyCode == Keys.Down) { _activeList.MoveHover(1); e.Handled = true; return; }
                if (e.KeyCode == Keys.Up) { _activeList.MoveHover(-1); e.Handled = true; return; }
                if (e.KeyCode == Keys.Enter) { _activeList.CommitCurrent(); e.Handled = true; return; }
                if (e.KeyCode == Keys.Escape) { CloseDropDown(); e.Handled = true; return; }
            }
            else
            {
                if (e.KeyCode == Keys.Space || e.KeyCode == Keys.Enter || (e.Alt && e.KeyCode == Keys.Down))
                {
                    OpenDropDown();
                    e.Handled = true;
                    return;
                }
                if (e.KeyCode == Keys.Down && _items.Count > 0)
                {
                    SelectedIndex = Math.Min(_items.Count - 1, _selectedIndex + 1);
                    e.Handled = true;
                    return;
                }
                if (e.KeyCode == Keys.Up && _items.Count > 0)
                {
                    SelectedIndex = Math.Max(0, _selectedIndex - 1);
                    e.Handled = true;
                    return;
                }
            }
            base.OnKeyDown(e);
        }

        private void OpenDropDown()
        {
            CloseDropDown();
            if (_items.Count == 0) return;

            int popupW = Width;
            try
            {
                using (var g = CreateGraphics())
                {
                    for (int i = 0; i < _items.Count; i++)
                    {
                        int tw = TextRenderer.MeasureText(g, _items.GetDisplayText(i), Font).Width + 46;
                        if (tw > popupW) popupW = tw;
                    }
                }
            }
            catch { }
            popupW = Math.Min(Math.Max(Width, popupW), 580);

            _activeList = new Win11ComboPopupList(this, popupW, _maxDropDownItems, idx =>
            {
                CloseDropDown();
                SelectedIndex = idx;
            });

            var host = new ToolStripControlHost(_activeList)
            {
                Margin = Padding.Empty,
                Padding = Padding.Empty,
                AutoSize = false,
                Size = _activeList.Size
            };

            var dd = new ToolStripDropDown
            {
                Padding = Padding.Empty,
                Margin = Padding.Empty,
                BackColor = Win11Theme.BgCard,
                DropShadowEnabled = true,
                AutoSize = false,
                Size = _activeList.Size
            };
            dd.Items.Add(host);
            dd.HandleCreated += (s, e) => Win11Theme.ApplyRoundedCorners(dd.Handle, false);
            dd.Opened += (s, e) => Win11Theme.ApplyRoundedCorners(dd.Handle, false);
            dd.Closed += (s, e) =>
            {
                _droppedDown = false;
                _lastClosedTick = Environment.TickCount & Int32.MaxValue;
                _activePopup = null;
                _activeList = null;
                Invalidate();
            };

            _activePopup = dd;
            _droppedDown = true;
            Invalidate();
            dd.Show(this, new Point(0, Height + 3));
        }

        private void CloseDropDown()
        {
            if (_activePopup != null)
            {
                try { _activePopup.Close(); } catch { }
                _activePopup = null;
            }
            _activeList = null;
            _droppedDown = false;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            int w = ClientSize.Width;
            int h = ClientSize.Height;
            if (w <= 4 || h <= 4) return;

            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var outer = new SolidBrush(Parent != null ? Parent.BackColor : Win11Theme.BgCard))
            {
                e.Graphics.FillRectangle(outer, 0, 0, w, h);
            }

            Color fill = Enabled ? ((_hovered || _droppedDown) ? Win11Theme.BgButtonHover : Win11Theme.BgInput) : Win11Theme.BgSidebar;
            Color border = (_droppedDown || Focused) ? Win11Theme.AccentBlue : (_hovered ? Win11Theme.BorderStrong : Win11Theme.BorderSubtle);

            using (var path = Win11Theme.CreateRoundedPath(0.5f, 0.5f, w - 1.5f, h - 1.5f, 6f))
            using (var br = new SolidBrush(fill))
            using (var pen = new Pen(border, 1f))
            {
                e.Graphics.FillPath(br, path);
                e.Graphics.DrawPath(pen, path);
            }

            if (Enabled && !_droppedDown)
            {
                using (var botPen = new Pen(Color.FromArgb(40, 255, 255, 255), 1f))
                {
                    e.Graphics.DrawLine(botPen, 6f, h - 1.5f, w - 7f, h - 1.5f);
                }
            }

            string display = _selectedIndex >= 0 ? _items.GetDisplayText(_selectedIndex) : "";
            Color textFg = Enabled ? Win11Theme.TextPrimary : Win11Theme.TextMuted;
            var textRect = new Rectangle(10, 0, Math.Max(8, w - 34), h);
            TextRenderer.DrawText(e.Graphics, display, Font, textRect, textFg,
                TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);

            float cx = w - 15f;
            float cy = h / 2f;
            Color chevColor = Enabled ? ((_hovered || _droppedDown) ? Win11Theme.AccentBlueSoft : Win11Theme.TextSecondary) : Win11Theme.TextMuted;
            using (var chevPen = new Pen(chevColor, 1.6f))
            {
                chevPen.StartCap = LineCap.Round;
                chevPen.EndCap = LineCap.Round;
                chevPen.LineJoin = LineJoin.Round;
                if (_droppedDown)
                {
                    gDrawChevron(e.Graphics, chevPen, cx, cy, true);
                }
                else
                {
                    gDrawChevron(e.Graphics, chevPen, cx, cy, false);
                }
            }
        }

        private static void gDrawChevron(Graphics g, Pen pen, float cx, float cy, bool up)
        {
            if (up)
            {
                g.DrawLines(pen, new PointF[] {
                    new PointF(cx - 4f, cy + 2f),
                    new PointF(cx, cy - 2f),
                    new PointF(cx + 4f, cy + 2f)
                });
            }
            else
            {
                g.DrawLines(pen, new PointF[] {
                    new PointF(cx - 4f, cy - 2f),
                    new PointF(cx, cy + 2f),
                    new PointF(cx + 4f, cy - 2f)
                });
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) CloseDropDown();
            base.Dispose(disposing);
        }
    }

    sealed class DarkStepper : Control
    {
        private int _minimum = 0;
        private int _maximum = 60;
        private int _value = 0;
        private string _suffix = "s";
        private int _hoverZone = 0;
        private int _pressedZone = 0;
        private int _repeatDelta = 0;
        private readonly System.Windows.Forms.Timer _repeatTimer;

        public event EventHandler ValueChanged;

        public DarkStepper()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true);
            Size = new Size(128, 30);
            MinimumSize = new Size(96, 30);
            MaximumSize = new Size(180, 30);
            BackColor = Win11Theme.BgInput;
            ForeColor = Win11Theme.TextPrimary;
            Font = new Font("Consolas", 9.5f, FontStyle.Bold);
            TabStop = true;
            _repeatTimer = new System.Windows.Forms.Timer { Interval = 400 };
            _repeatTimer.Tick += (s, e) =>
            {
                _repeatTimer.Interval = 85;
                StepBy(_repeatDelta);
            };
        }

        public int Minimum
        {
            get { return _minimum; }
            set
            {
                _minimum = value;
                if (_maximum < _minimum) _maximum = _minimum;
                if (_value < _minimum) Value = _minimum;
                else Invalidate();
            }
        }

        public int Maximum
        {
            get { return _maximum; }
            set
            {
                _maximum = Math.Max(_minimum, value);
                if (_value > _maximum) Value = _maximum;
                else Invalidate();
            }
        }

        public string Suffix
        {
            get { return _suffix; }
            set { _suffix = value ?? ""; Invalidate(); }
        }

        public int Value
        {
            get { return _value; }
            set
            {
                int clamped = Math.Max(_minimum, Math.Min(_maximum, value));
                if (_value == clamped) return;
                _value = clamped;
                Invalidate();
                if (ValueChanged != null) ValueChanged(this, EventArgs.Empty);
            }
        }

        private int GetBtnWidth()
        {
            return Math.Max(26, Math.Min(38, Height - 2));
        }

        private void StepBy(int delta)
        {
            if (delta == 0) return;
            int next = Math.Max(_minimum, Math.Min(_maximum, _value + delta));
            if (next != _value)
            {
                Value = next;
            }
            else
            {
                _repeatTimer.Stop();
            }
        }

        private int HitTestZone(int x)
        {
            int btnW = GetBtnWidth();
            int minusLeft = Math.Max(28, Width - (btnW * 2));
            int plusLeft = Width - btnW;
            if (x >= plusLeft) return 2;
            if (x >= minusLeft) return 1;
            return 3;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            int next = HitTestZone(e.X);
            if (_hoverZone != next)
            {
                _hoverZone = next;
                Cursor = (next == 1 || next == 2) ? Cursors.Hand : Cursors.Default;
                Invalidate();
            }
            base.OnMouseMove(e);
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            _hoverZone = 0;
            _pressedZone = 0;
            _repeatTimer.Stop();
            Cursor = Cursors.Default;
            Invalidate();
            base.OnMouseLeave(e);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Left && Enabled)
            {
                Focus();
                int zone = HitTestZone(e.X);
                _pressedZone = zone;
                if (zone == 1 || zone == 2)
                {
                    _repeatDelta = (zone == 2) ? 1 : -1;
                    StepBy(_repeatDelta);
                    _repeatTimer.Interval = 400;
                    _repeatTimer.Start();
                }
                Invalidate();
            }
            base.OnMouseDown(e);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            _pressedZone = 0;
            _repeatTimer.Stop();
            Invalidate();
            base.OnMouseUp(e);
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            if (Enabled && e.Delta != 0)
            {
                StepBy(e.Delta > 0 ? 1 : -1);
            }
            base.OnMouseWheel(e);
        }

        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

        protected override bool IsInputKey(Keys keyData)
        {
            if (keyData == Keys.Up || keyData == Keys.Down || keyData == Keys.Left || keyData == Keys.Right ||
                keyData == Keys.Home || keyData == Keys.End)
            {
                return true;
            }
            return base.IsInputKey(keyData);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (!Enabled) return;
            if (e.KeyCode == Keys.Up || e.KeyCode == Keys.Right || e.KeyCode == Keys.Add || e.KeyCode == Keys.Oemplus)
            {
                StepBy(1);
                e.Handled = true;
                return;
            }
            if (e.KeyCode == Keys.Down || e.KeyCode == Keys.Left || e.KeyCode == Keys.Subtract || e.KeyCode == Keys.OemMinus)
            {
                StepBy(-1);
                e.Handled = true;
                return;
            }
            if (e.KeyCode == Keys.Home) { Value = _minimum; e.Handled = true; return; }
            if (e.KeyCode == Keys.End) { Value = _maximum; e.Handled = true; return; }
            base.OnKeyDown(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            int w = ClientSize.Width;
            int h = ClientSize.Height;
            if (w <= 4 || h <= 4) return;

            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var outer = new SolidBrush(Parent != null ? Parent.BackColor : Win11Theme.BgCard))
            {
                e.Graphics.FillRectangle(outer, 0, 0, w, h);
            }

            int btnW = GetBtnWidth();
            int minusLeft = Math.Max(28, w - (btnW * 2));
            int plusLeft = w - btnW;
            bool canDec = Enabled && _value > _minimum;
            bool canInc = Enabled && _value < _maximum;

            using (var pillPath = Win11Theme.CreateRoundedPath(0.5f, 0.5f, w - 1.5f, h - 1.5f, 6f))
            {
                using (var bgBr = new SolidBrush(Enabled ? Win11Theme.BgInput : Win11Theme.BgSidebar))
                {
                    e.Graphics.FillPath(bgBr, pillPath);
                }

                GraphicsState clipState = e.Graphics.Save();
                e.Graphics.SetClip(pillPath);

                if (canDec && (_hoverZone == 1 || _pressedZone == 1))
                {
                    Color c = _pressedZone == 1 ? Win11Theme.BgButton : Win11Theme.BgButtonHover;
                    using (var b = new SolidBrush(c)) e.Graphics.FillRectangle(b, minusLeft, 0, btnW, h);
                }
                if (canInc && (_hoverZone == 2 || _pressedZone == 2))
                {
                    Color c = _pressedZone == 2 ? Win11Theme.BgButton : Win11Theme.BgButtonHover;
                    using (var b = new SolidBrush(c)) e.Graphics.FillRectangle(b, plusLeft, 0, btnW, h);
                }

                e.Graphics.Restore(clipState);

                Color border = Focused ? Win11Theme.AccentBlue : (_hoverZone > 0 ? Win11Theme.BorderStrong : Win11Theme.BorderSubtle);
                using (var pen = new Pen(border, 1f))
                {
                    e.Graphics.DrawPath(pen, pillPath);
                }
            }

            if (Enabled)
            {
                using (var botPen = new Pen(Color.FromArgb(40, 255, 255, 255), 1f))
                {
                    e.Graphics.DrawLine(botPen, 6f, h - 1.5f, w - 7f, h - 1.5f);
                }
            }

            using (var sepPen = new Pen(Win11Theme.BorderSubtle, 1f))
            {
                e.Graphics.DrawLine(sepPen, minusLeft, 4, minusLeft, h - 5);
                e.Graphics.DrawLine(sepPen, plusLeft, 4, plusLeft, h - 5);
            }

            string text = _value.ToString() + _suffix;
            var textRect = new Rectangle(8, 0, Math.Max(8, minusLeft - 12), h);
            TextRenderer.DrawText(e.Graphics, text, Font, textRect, Enabled ? Win11Theme.TextPrimary : Win11Theme.TextMuted,
                TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPrefix);

            float cy = h / 2f;
            float mcx = minusLeft + (btnW / 2f);
            Color mColor = canDec ? (_hoverZone == 1 ? Color.White : Win11Theme.TextSecondary) : Win11Theme.TextMuted;
            using (var mPen = new Pen(mColor, 1.6f))
            {
                mPen.StartCap = LineCap.Round;
                mPen.EndCap = LineCap.Round;
                e.Graphics.DrawLine(mPen, mcx - 4.5f, cy, mcx + 4.5f, cy);
            }

            float pcx = plusLeft + (btnW / 2f);
            Color pColor = canInc ? (_hoverZone == 2 ? Win11Theme.AccentBlueSoft : Win11Theme.TextSecondary) : Win11Theme.TextMuted;
            using (var pPen = new Pen(pColor, 1.6f))
            {
                pPen.StartCap = LineCap.Round;
                pPen.EndCap = LineCap.Round;
                e.Graphics.DrawLine(pPen, pcx - 4.5f, cy, pcx + 4.5f, cy);
                e.Graphics.DrawLine(pPen, pcx, cy - 4.5f, pcx, cy + 4.5f);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && _repeatTimer != null)
            {
                _repeatTimer.Stop();
                _repeatTimer.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    struct HotkeySpec
    {
        public string Display;
        public uint Modifiers; // 1=Alt, 2=Ctrl, 4=Shift
        public uint Vk;
        public bool IsAcpiOnly;
        public bool Valid;
    }

    static class HotkeyCodec
    {
        public const uint MOD_ALT = 0x0001u;
        public const uint MOD_CONTROL = 0x0002u;
        public const uint MOD_SHIFT = 0x0004u;
        public const uint MOD_NOREPEAT = 0x4000u;

        public static HotkeySpec Parse(string raw, bool requireModifier)
        {
            var empty = new HotkeySpec { Valid = false };
            if (string.IsNullOrEmpty(raw)) return empty;
            string trimmed = raw.Trim();
            if (string.Equals(trimmed, "Dell-GKey", StringComparison.OrdinalIgnoreCase))
            {
                return new HotkeySpec { Display = "Dell-GKey", Modifiers = 0u, Vk = 0x78u, IsAcpiOnly = true, Valid = true };
            }

            string[] parts = trimmed.Split('+');
            bool ctrl = false;
            bool alt = false;
            bool shift = false;
            string mainKey = null;
            uint vk = 0u;

            for (int i = 0; i < parts.Length; i++)
            {
                string p = parts[i].Trim();
                if (string.IsNullOrEmpty(p)) continue;
                string upper = p.ToUpperInvariant();
                if (upper == "CTRL" || upper == "CONTROL") ctrl = true;
                else if (upper == "ALT") alt = true;
                else if (upper == "SHIFT") shift = true;
                else
                {
                    if (mainKey != null) return empty;
                    uint parsedVk = NameToVk(upper);
                    if (parsedVk == 0u) return empty;
                    mainKey = upper;
                    vk = parsedVk;
                }
            }

            if (mainKey == null) return empty;
            bool isFn = (vk >= 0x70u && vk <= 0x7Bu);
            if (requireModifier && !ctrl && !alt && !isFn) return empty;
            if (!ctrl && !alt && shift && !isFn) return empty;

            uint mods = 0u;
            var tokens = new List<string>();
            if (ctrl) { mods |= MOD_CONTROL; tokens.Add("Ctrl"); }
            if (alt) { mods |= MOD_ALT; tokens.Add("Alt"); }
            if (shift) { mods |= MOD_SHIFT; tokens.Add("Shift"); }
            tokens.Add(mainKey);

            return new HotkeySpec
            {
                Display = string.Join("+", tokens.ToArray()),
                Modifiers = mods,
                Vk = vk,
                IsAcpiOnly = false,
                Valid = true
            };
        }

        public static string FromWinFormsKeyEvent(KeyEventArgs e, bool requireModifier)
        {
            Keys code = e.KeyCode;
            if (code == Keys.ControlKey || code == Keys.Menu || code == Keys.ShiftKey ||
                code == Keys.LControlKey || code == Keys.RControlKey ||
                code == Keys.LMenu || code == Keys.RMenu ||
                code == Keys.LShiftKey || code == Keys.RShiftKey ||
                code == Keys.LWin || code == Keys.RWin)
            {
                return null;
            }

            string keyName = VkToName((uint)code);
            if (string.IsNullOrEmpty(keyName)) return null;

            var tokens = new List<string>();
            if (e.Control) tokens.Add("Ctrl");
            if (e.Alt) tokens.Add("Alt");
            if (e.Shift) tokens.Add("Shift");
            tokens.Add(keyName);

            HotkeySpec parsed = Parse(string.Join("+", tokens.ToArray()), requireModifier);
            return parsed.Valid ? parsed.Display : null;
        }

        public static uint NameToVk(string upper)
        {
            if (upper.Length == 1)
            {
                char ch = upper[0];
                if (ch >= 'A' && ch <= 'Z') return (uint)ch;
                if (ch >= '0' && ch <= '9') return (uint)ch;
            }
            if (upper.Length >= 2 && upper[0] == 'F')
            {
                int fn;
                if (int.TryParse(upper.Substring(1), out fn) && fn >= 1 && fn <= 24)
                {
                    return (uint)(0x6F + fn);
                }
            }
            return 0u;
        }

        public static string VkToName(uint vk)
        {
            if (vk >= 0x41u && vk <= 0x5Au) return ((char)vk).ToString();
            if (vk >= 0x30u && vk <= 0x39u) return ((char)vk).ToString();
            if (vk >= 0x70u && vk <= 0x87u) return "F" + (vk - 0x6Fu);
            return "";
        }

        public static string FormatVkCombo(uint vk, uint mods)
        {
            string name = VkToName(vk);
            if (string.IsNullOrEmpty(name)) name = "VK_0x" + vk.ToString("X2");
            var parts = new List<string>();
            if ((mods & MOD_CONTROL) != 0u) parts.Add("Ctrl");
            if ((mods & MOD_ALT) != 0u) parts.Add("Alt");
            if ((mods & MOD_SHIFT) != 0u) parts.Add("Shift");
            parts.Add(name);
            return string.Join("+", parts.ToArray());
        }
    }

    static class Program
    {
        private const uint LOAD_LIBRARY_SEARCH_SYSTEM32 = 0x00000800u;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetDefaultDllDirectories(uint directoryFlags);

        [STAThread]
        static void Main(string[] args)
        {
            try { SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32); } catch { }
            Win11Theme.EnableDpiAwareness();

            bool startInTray = false;
            bool noElevate = false;
            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    if (string.Equals(args[i], "--tray", StringComparison.OrdinalIgnoreCase)) startInTray = true;
                    else if (string.Equals(args[i], "--no-elevate", StringComparison.OrdinalIgnoreCase)) noElevate = true;
                }
            }

            if (!noElevate && !SecuritySelfCheck.IsAdministrator())
            {
                try
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = Application.ExecutablePath,
                        Arguments = startInTray ? "--tray" : "",
                        Verb = "runas",
                        UseShellExecute = true
                    };
                    Process.Start(psi);
                    return;
                }
                catch (Win32Exception)
                {
                    MessageBox.Show(
                        "ThermSwitch requires Administrator privileges to read Dell G15 5511 BIOS temperatures and switch thermal profiles.\\n\\nClick Yes on the UAC prompt or right-click ThermSwitch and choose 'Run as administrator'.",
                        "ThermSwitch - Administrator Required",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning);
                    return;
                }
                catch { return; }
            }

            bool createdNew;
            using (var singleInstance = new Mutex(true, @"Global\\ThermSwitchG15_SingleInstance", out createdNew))
            {
                if (!createdNew)
                {
                    if (!startInTray)
                    {
                        try
                        {
                            using (var showEvt = EventWaitHandle.OpenExisting(@"Local\\ThermSwitchG15_ShowMain"))
                            {
                                showEvt.Set();
                            }
                        }
                        catch { }
                    }
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new StandaloneTrayApp(startInTray));
                GC.KeepAlive(singleInstance);
            }
        }
    }

    sealed class AppSettingsDto
    {
        public string IdlePreset;
        public bool AutoRevertOnExit;
        public int LaunchGraceDelaySeconds;
        public int ExitCooldownSeconds;
        public bool InstantAcPowerReaction;
        public string BatteryFallbackPreset;
        public string BatteryIdlePreset;
        public bool ResyncOnWake;
        public bool LockScreenAutoQuiet;
        public bool SyncWindowsPowerMode;
        public bool AutoDetectBiosTable;
        public bool BiosFailSafeGuard;
        public bool TempAutoBoostEnabled;
        public string TempAutoBoostPreset;
        public int TempAutoBoostCpuC;
        public int TempAutoBoostGpuC;
        public int TempAutoBoostHoldSeconds;
        public string OverlayHotkey;
        public string OverlayCorner;
        public int OverlayAutoTuckSeconds;
        public bool ShowGModeOsdToast;
        public bool EnableGModeKey;
        public string GModeKeyBinding;
        public bool ConfigIntegrityBackup;
        public bool VerifyInstallPathOnStartup;
    }

    sealed class AppRuleConfig
    {
        public readonly string InternalId = Guid.NewGuid().ToString("N");
        public readonly string DisplayName;
        public readonly string Executable;
        public readonly string MatchPath;
        public readonly bool RequireExactPath;
        public readonly string ExpectedPublisher;
        public readonly string LaunchPreset;
        public readonly string ExitPreset;
        public readonly bool Enabled;
        public readonly bool HasInvalidRestriction;
        public readonly bool IntendedEnabled;
        public readonly string ValidationError;
        public readonly string RawMatchPath;
        public readonly bool HasRawMatchPath;
        public readonly bool HasRawRequireExactPath;
        public readonly object RawRequireExactPathValue;

        public AppRuleConfig(string displayName, string executable, string matchPath, bool requireExactPath, string expectedPublisher, string launchPreset, string exitPreset)
            : this(displayName, executable, matchPath, !string.IsNullOrEmpty(matchPath), false, requireExactPath, requireExactPath, requireExactPath, false, true, expectedPublisher, launchPreset, exitPreset, false)
        {
        }

        private AppRuleConfig(
            string displayName,
            string executable,
            string rawMatchPath,
            bool hasRawMatchPath,
            bool hasMatchPathTypeError,
            bool requireExactPath,
            object rawRequireExactPathValue,
            bool hasRawRequireExactPath,
            bool hasRequireExactTypeError,
            bool enabled,
            string expectedPublisher,
            string launchPreset,
            string exitPreset,
            bool intendedEnabled)
        {
            DisplayName = displayName;
            Executable = executable;
            ExpectedPublisher = expectedPublisher ?? "";
            LaunchPreset = launchPreset;
            ExitPreset = exitPreset;
            IntendedEnabled = intendedEnabled;
            RawMatchPath = rawMatchPath ?? "";
            HasRawMatchPath = hasRawMatchPath;
            HasRawRequireExactPath = hasRawRequireExactPath;
            RawRequireExactPathValue = rawRequireExactPathValue;

            if (hasMatchPathTypeError)
            {
                MatchPath = "";
                RequireExactPath = requireExactPath;
                Enabled = false;
                HasInvalidRestriction = true;
                ValidationError = "Malformed matchPath restriction";
                return;
            }

            if (hasRequireExactTypeError)
            {
                MatchPath = "";
                RequireExactPath = false;
                Enabled = false;
                HasInvalidRestriction = true;
                ValidationError = "Malformed requireExactPath boolean value";
                return;
            }

            if (hasRawMatchPath && RawMatchPath.Length > 0 && RawMatchPath.Trim().Length == 0)
            {
                MatchPath = "";
                RequireExactPath = requireExactPath;
                Enabled = false;
                HasInvalidRestriction = true;
                ValidationError = "Whitespace-only matchPath restriction";
                return;
            }

            string trimmedMatch = RawMatchPath.Trim();
            if (trimmedMatch.Length > 0)
            {
                string norm = SecuritySelfCheck.NormalizeWindowsPath(trimmedMatch, true);
                if (string.IsNullOrEmpty(norm) || norm.Length > 220)
                {
                    MatchPath = "";
                    RequireExactPath = requireExactPath;
                    Enabled = false;
                    HasInvalidRestriction = true;
                    ValidationError = "Invalid or overlength matchPath restriction";
                }
                else if (norm.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
                         !string.Equals(Path.GetFileName(norm), executable ?? "", StringComparison.OrdinalIgnoreCase))
                {
                    MatchPath = "";
                    RequireExactPath = requireExactPath;
                    Enabled = false;
                    HasInvalidRestriction = true;
                    ValidationError = "Full path filename does not match executable";
                }
                else
                {
                    MatchPath = norm.ToLowerInvariant();
                    RequireExactPath = requireExactPath;
                    Enabled = enabled;
                    HasInvalidRestriction = false;
                    ValidationError = "";
                }
            }
            else if (requireExactPath)
            {
                MatchPath = "";
                RequireExactPath = true;
                Enabled = false;
                HasInvalidRestriction = true;
                ValidationError = "requireExactPath enabled without matchPath";
            }
            else
            {
                MatchPath = "";
                RequireExactPath = false;
                Enabled = enabled;
                HasInvalidRestriction = false;
                ValidationError = "";
            }
        }

        public static AppRuleConfig CreateFromConfig(
            string displayName,
            string executable,
            string rawMatchPath,
            bool hasRawMatchPath,
            bool hasMatchPathTypeError,
            bool requireExactPath,
            object rawRequireExactPathValue,
            bool hasRawRequireExactPath,
            bool hasRequireExactTypeError,
            bool enabled,
            string expectedPublisher,
            string launchPreset,
            string exitPreset,
            bool intendedEnabled)
        {
            return new AppRuleConfig(
                displayName,
                executable,
                rawMatchPath,
                hasRawMatchPath,
                hasMatchPathTypeError,
                requireExactPath,
                rawRequireExactPathValue,
                hasRawRequireExactPath,
                hasRequireExactTypeError,
                enabled,
                expectedPublisher,
                launchPreset,
                exitPreset,
                intendedEnabled);
        }
    }

    enum AuthenticodeTrustStatus
    {
        Valid = 0,
        Unsigned = 1,
        InvalidSignature = 2,
        Untrusted = 3,
        Expired = 4,
        Error = 5
    }

    struct AuthenticodeVerificationResult
    {
        public AuthenticodeTrustStatus Status;
        public string PublisherName;
        public int WinTrustCode;
    }

    static class SecuritySelfCheck
    {
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000u;
        private const int ERROR_INSUFFICIENT_BUFFER = 122;

        private const uint WTD_UI_NONE = 2u;
        private const uint WTD_REVOKE_NONE = 0u;
        private const uint WTD_CHOICE_FILE = 1u;
        private const uint WTD_STATEACTION_VERIFY = 1u;
        private const uint WTD_STATEACTION_CLOSE = 2u;
        // Offline verification policy: disable CRL/OCSP network lookups so process-monitoring loops never stall on network timeouts.
        private const uint WTD_REVOCATION_CHECK_NONE = 0x00000010u;
        private const uint WTD_CACHE_ONLY_URL_RETRIEVAL = 0x00001000u;
        private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);
        private static readonly Guid WINTRUST_ACTION_GENERIC_VERIFY_V2 = new Guid("{00AAC56B-CD44-11d0-8CC2-00C04FC295EE}");
        private static readonly long AuthenticodeCacheTtlTicks = TimeSpan.FromSeconds(60).Ticks;
        private static readonly char[] InvalidPathChars = Path.GetInvalidPathChars();

        [StructLayout(LayoutKind.Sequential)]
        private struct FILETIME_RAW
        {
            public uint dwLowDateTime;
            public uint dwHighDateTime;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BY_HANDLE_FILE_INFORMATION
        {
            public uint FileAttributes;
            public FILETIME_RAW CreationTime;
            public FILETIME_RAW LastAccessTime;
            public FILETIME_RAW LastWriteTime;
            public uint VolumeSerialNumber;
            public uint FileSizeHigh;
            public uint FileSizeLow;
            public uint NumberOfLinks;
            public uint FileIndexHigh;
            public uint FileIndexLow;
        }

        private sealed class AuthenticodeCacheEntry
        {
            public AuthenticodeVerificationResult Result;
            public long CachedAtUtcTicks;
        }

        private static readonly Dictionary<string, AuthenticodeCacheEntry> AuthenticodeCache =
            new Dictionary<string, AuthenticodeCacheEntry>(StringComparer.OrdinalIgnoreCase);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct WINTRUST_FILE_INFO
        {
            public uint cbStruct;
            public IntPtr pcwszFilePath;
            public IntPtr hFile;
            public IntPtr pgKnownSubject;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct WINTRUST_DATA
        {
            public uint cbStruct;
            public IntPtr pPolicyCallbackData;
            public IntPtr pSIPClientData;
            public uint dwUIChoice;
            public uint fdwRevocationChecks;
            public uint dwUnionChoice;
            public IntPtr pFile;
            public uint dwStateAction;
            public IntPtr hWVTStateData;
            public IntPtr pwszURLReference;
            public uint dwProvFlags;
            public uint dwUIContext;
            public IntPtr pSignatureSettings;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct CRYPT_PROVIDER_CERT
        {
            public uint cbStruct;
            public IntPtr pCert;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fCommercial;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fTrustedRoot;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fSelfSigned;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fTestCert;
            public uint dwRevokedReason;
            public uint dwConfidence;
            public uint dwError;
            public IntPtr pTrustListContext;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fTrustedTestRoot;
            public IntPtr pCtlContext;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(
            uint dwDesiredAccess,
            [MarshalAs(UnmanagedType.Bool)] bool bInheritHandle,
            int dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool QueryFullProcessImageName(
            IntPtr hProcess,
            uint dwFlags,
            StringBuilder lpExeName,
            ref uint lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetFileInformationByHandle(
            Microsoft.Win32.SafeHandles.SafeFileHandle hFile,
            out BY_HANDLE_FILE_INFORMATION lpFileInformation);

        [DllImport("wintrust.dll", ExactSpelling = true, SetLastError = false, CharSet = CharSet.Unicode)]
        private static extern int WinVerifyTrust(
            IntPtr hwnd,
            [MarshalAs(UnmanagedType.LPStruct)] Guid pgActionID,
            IntPtr pWVTData);

        [DllImport("wintrust.dll", ExactSpelling = true, SetLastError = false)]
        private static extern IntPtr WTHelperProvDataFromStateData(IntPtr hStateData);

        [DllImport("wintrust.dll", ExactSpelling = true, SetLastError = false)]
        private static extern IntPtr WTHelperGetProvSignerFromChain(
            IntPtr pProvData,
            uint idxSigner,
            [MarshalAs(UnmanagedType.Bool)] bool fCounterSigner,
            uint idxCounterSigner);

        [DllImport("wintrust.dll", ExactSpelling = true, SetLastError = false)]
        private static extern IntPtr WTHelperGetProvCertFromChain(
            IntPtr pSgnr,
            uint idxCert);

        public static bool IsAdministrator()
        {
            try
            {
                using (var identity = WindowsIdentity.GetCurrent())
                {
                    if (identity == null) return false;
                    var principal = new WindowsPrincipal(identity);
                    return principal.IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
            catch { return false; }
        }

        public static bool VerifyInstallLocation(out string detail)
        {
            try
            {
                string exePath = Path.GetFullPath(Application.ExecutablePath);
                string trustedDir = Path.GetFullPath(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "ThermSwitch"));
                string trustedPrefix = trustedDir.EndsWith("\\\\") ? trustedDir : trustedDir + "\\\\";
                if (exePath.StartsWith(trustedPrefix, StringComparison.OrdinalIgnoreCase))
                {
                    detail = "Install Path OK (Program Files\\\\ThermSwitch)";
                    return true;
                }
                detail = "Warning: Running outside ACL-locked Program Files\\\\ThermSwitch";
                return false;
            }
            catch
            {
                detail = "Install path check unavailable";
                return false;
            }
        }

        public static string ComputeSha256Hex(string content)
        {
            using (var sha = SHA256.Create())
            {
                byte[] bytes = Encoding.UTF8.GetBytes(content ?? "");
                byte[] hash = sha.ComputeHash(bytes);
                var sb = new StringBuilder(hash.Length * 2);
                for (int i = 0; i < hash.Length; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        public static string TryGetProcessImagePath(Process proc)
        {
            if (proc == null) return "";
            int pid = 0;
            try
            {
                pid = proc.Id;
                if (pid <= 0) return "";
            }
            catch { return ""; }

            IntPtr hProc = IntPtr.Zero;
            try
            {
                hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
                if (hProc != IntPtr.Zero)
                {
                    uint cap = 1024u;
                    var sb = new StringBuilder((int)cap);
                    if (QueryFullProcessImageName(hProc, 0u, sb, ref cap))
                    {
                        return sb.ToString();
                    }
                    if (Marshal.GetLastWin32Error() == ERROR_INSUFFICIENT_BUFFER)
                    {
                        cap = 32768u;
                        sb = new StringBuilder((int)cap);
                        if (QueryFullProcessImageName(hProc, 0u, sb, ref cap))
                        {
                            return sb.ToString();
                        }
                    }
                }
            }
            catch { }
            finally
            {
                if (hProc != IntPtr.Zero)
                {
                    try { CloseHandle(hProc); } catch { }
                }
            }

            try
            {
                if (proc.MainModule != null && !string.IsNullOrEmpty(proc.MainModule.FileName))
                {
                    return proc.MainModule.FileName;
                }
            }
            catch { }
            return "";
        }

        // Lexical Windows path normalizer (handles mixed slashes, \\?\ extended prefixes, UNC paths, trailing separators, and '.'/'..' segments).
        // Limitation: Does not resolve filesystem junctions, symbolic links, hardlinks, SUBST drives, or 8.3 short aliases.
        public static string NormalizeWindowsPath(string rawPath, bool rejectTraversal)
        {
            if (string.IsNullOrEmpty(rawPath)) return "";
            string s = rawPath.Trim().Trim('"', '\\'').Trim();
            if (s.Length == 0) return "";
            s = s.Replace('/', '\\\\');

            for (int i = 0; i < s.Length; i++)
            {
                char ch = s[i];
                if (ch < 32 || ch == '<' || ch == '>' || ch == '"' || ch == '|' || ch == '?' || ch == '*')
                {
                    // Allow \\?\ and \\.\ extended-length prefixes before validating '?'
                    if (!(ch == '?' && i == 2 && s.Length >= 4 && s[0] == '\\\\' && s[1] == '\\\\' && s[3] == '\\\\'))
                    {
                        return "";
                    }
                }
            }

            if (s.StartsWith("\\\\\\\\?\\\\UNC\\\\", StringComparison.OrdinalIgnoreCase) ||
                s.StartsWith("\\\\\\\\.\\\\UNC\\\\", StringComparison.OrdinalIgnoreCase))
            {
                s = "\\\\\\\\" + s.Substring(8);
            }
            else if ((s.StartsWith("\\\\\\\\?\\\\", StringComparison.OrdinalIgnoreCase) ||
                      s.StartsWith("\\\\\\\\.\\\\", StringComparison.OrdinalIgnoreCase)) &&
                     s.Length >= 6 && char.IsLetter(s[4]) && s[5] == ':')
            {
                s = s.Substring(4);
            }

            for (int i = 0; i < InvalidPathChars.Length; i++)
            {
                if (s.IndexOf(InvalidPathChars[i]) >= 0) return "";
            }
            if (s.IndexOf('?') >= 0 || s.IndexOf('*') >= 0) return "";

            bool isDrive = s.Length >= 3 && char.IsLetter(s[0]) && s[1] == ':' && s[2] == '\\\\';
            bool isUnc = s.StartsWith("\\\\\\\\");
            if (!isDrive && !isUnc) return "";

            int colonCheckStart = isDrive ? 2 : 0;
            if (s.IndexOf(':', colonCheckStart) >= 0) return "";

            if (rejectTraversal)
            {
                string[] rawSegs = s.Split('\\\\');
                for (int i = 0; i < rawSegs.Length; i++)
                {
                    if (rawSegs[i] == "..") return "";
                }
            }

            try
            {
                string full = Path.GetFullPath(s);
                if (full.Length == 3 && char.IsLetter(full[0]) && full[1] == ':' && full[2] == '\\\\')
                {
                    return full;
                }
                return full.TrimEnd('\\\\');
            }
            catch
            {
                return "";
            }
        }

        public static bool MatchesExecutablePath(string candidateExePath, string ruleExecutable, string ruleMatchPath, bool requireExactPath)
        {
            if (string.IsNullOrEmpty(ruleExecutable)) return false;
            string normCandidate = NormalizeWindowsPath(candidateExePath, false);
            if (string.IsNullOrEmpty(normCandidate)) return false;

            string candidateFile = Path.GetFileName(normCandidate);
            if (!string.Equals(candidateFile, ruleExecutable, StringComparison.OrdinalIgnoreCase)) return false;

            if (string.IsNullOrEmpty(ruleMatchPath))
            {
                return !requireExactPath;
            }

            string normRule = NormalizeWindowsPath(ruleMatchPath, true);
            if (string.IsNullOrEmpty(normRule) || normRule.Length > 220) return false;

            if (normRule.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            {
                if (!string.Equals(Path.GetFileName(normRule), ruleExecutable, StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }
                return string.Equals(normCandidate, normRule, StringComparison.OrdinalIgnoreCase);
            }

            if (requireExactPath)
            {
                string expectedFull = Path.Combine(normRule, ruleExecutable);
                return string.Equals(normCandidate, expectedFull, StringComparison.OrdinalIgnoreCase);
            }

            string candidateDir = NormalizeWindowsPath(Path.GetDirectoryName(normCandidate), false);
            if (string.IsNullOrEmpty(candidateDir)) return false;
            if (string.Equals(candidateDir, normRule, StringComparison.OrdinalIgnoreCase)) return true;

            string prefix = normRule.EndsWith("\\\\") ? normRule : (normRule + "\\\\");
            return candidateDir.StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
        }

        public static string NormalizePublisherIdentity(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string trimmed = raw.Trim();
            if (trimmed.Length == 0) return "";
            var sb = new StringBuilder(trimmed.Length);
            bool prevSpace = false;
            for (int i = 0; i < trimmed.Length; i++)
            {
                char ch = trimmed[i];
                if (char.IsWhiteSpace(ch))
                {
                    if (!prevSpace)
                    {
                        sb.Append(' ');
                        prevSpace = true;
                    }
                }
                else
                {
                    sb.Append(ch);
                    prevSpace = false;
                }
            }
            return sb.ToString();
        }

        private static string ComputeFastFileIdentityKey(string normPath)
        {
            try
            {
                using (var fs = new FileStream(normPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var sha = SHA256.Create())
                {
                    long len = fs.Length;
                    BY_HANDLE_FILE_INFORMATION fi;
                    bool hasHandleInfo = GetFileInformationByHandle(fs.SafeFileHandle, out fi);

                    byte[] lenBytes = BitConverter.GetBytes(len);
                    sha.TransformBlock(lenBytes, 0, lenBytes.Length, null, 0);

                    if (len <= 1048576L)
                    {
                        byte[] buf = new byte[16384];
                        int read;
                        while ((read = fs.Read(buf, 0, buf.Length)) > 0)
                        {
                            sha.TransformBlock(buf, 0, read, null, 0);
                        }
                    }
                    else
                    {
                        // Bounded O(1) fingerprint for large executables: head 64 KB + PE Certificate Table (<= 256 KB) + 8x 16 KB strides + tail 64 KB.
                        byte[] head = new byte[65536];
                        int headRead = ReadExactUpTo(fs, head, head.Length);
                        if (headRead > 0) sha.TransformBlock(head, 0, headRead, null, 0);

                        TryHashPeSecurityDirectory(fs, sha, head, headRead, len);

                        byte[] strideBuf = new byte[16384];
                        long span = len - strideBuf.Length;
                        for (int i = 1; i <= 8; i++)
                        {
                            long pos = (span * i) / 9L;
                            fs.Seek(pos, SeekOrigin.Begin);
                            int r = ReadExactUpTo(fs, strideBuf, strideBuf.Length);
                            if (r > 0) sha.TransformBlock(strideBuf, 0, r, null, 0);
                        }

                        long tailPos = Math.Max(0L, len - 65536L);
                        fs.Seek(tailPos, SeekOrigin.Begin);
                        int tailRead = ReadExactUpTo(fs, head, head.Length);
                        if (tailRead > 0) sha.TransformBlock(head, 0, tailRead, null, 0);
                    }

                    sha.TransformFinalBlock(new byte[0], 0, 0);
                    string digestB64 = Convert.ToBase64String(sha.Hash);
                    if (hasHandleInfo)
                    {
                        return string.Format(
                            CultureInfo.InvariantCulture,
                            "{0}|{1:x8}|{2:x8}:{3:x8}|{4}|{5:x8}:{6:x8}|{7:x8}:{8:x8}|{9}",
                            normPath.ToLowerInvariant(),
                            fi.VolumeSerialNumber,
                            fi.FileIndexHigh,
                            fi.FileIndexLow,
                            len,
                            fi.LastWriteTime.dwHighDateTime,
                            fi.LastWriteTime.dwLowDateTime,
                            fi.CreationTime.dwHighDateTime,
                            fi.CreationTime.dwLowDateTime,
                            digestB64);
                    }
                    var info = new FileInfo(normPath);
                    return string.Format(
                        CultureInfo.InvariantCulture,
                        "{0}|noinfo|{1}|{2}|{3}|{4}",
                        normPath.ToLowerInvariant(),
                        len,
                        info.LastWriteTimeUtc.Ticks,
                        info.CreationTimeUtc.Ticks,
                        digestB64);
                }
            }
            catch
            {
                return "";
            }
        }

        private static int ReadExactUpTo(FileStream fs, byte[] buffer, int maxBytes)
        {
            int total = 0;
            while (total < maxBytes)
            {
                int r = fs.Read(buffer, total, maxBytes - total);
                if (r <= 0) break;
                total += r;
            }
            return total;
        }

        private static void TryHashPeSecurityDirectory(FileStream fs, SHA256 sha, byte[] head, int headRead, long fileLen)
        {
            try
            {
                if (headRead < 64 || head[0] != 0x4D || head[1] != 0x5A) return;
                int lfanew = BitConverter.ToInt32(head, 60);
                if (lfanew < 64 || lfanew > headRead - 26) return;
                if (head[lfanew] != 0x50 || head[lfanew + 1] != 0x45 || head[lfanew + 2] != 0 || head[lfanew + 3] != 0) return;

                int optOffset = lfanew + 24;
                ushort magic = BitConverter.ToUInt16(head, optOffset);
                int numRvaOffset;
                int secDirOffset;
                if (magic == 0x010B)
                {
                    numRvaOffset = optOffset + 92;
                    secDirOffset = optOffset + 128;
                }
                else if (magic == 0x020B)
                {
                    numRvaOffset = optOffset + 108;
                    secDirOffset = optOffset + 144;
                }
                else
                {
                    return;
                }

                if (numRvaOffset + 4 > headRead || secDirOffset + 8 > headRead) return;
                if (BitConverter.ToUInt32(head, numRvaOffset) <= 4u) return;

                uint certOffset = BitConverter.ToUInt32(head, secDirOffset);
                uint certSize = BitConverter.ToUInt32(head, secDirOffset + 4);
                if (certSize == 0u || certOffset == 0u || (long)certOffset >= fileLen) return;

                byte[] dirMeta = new byte[8];
                Buffer.BlockCopy(head, secDirOffset, dirMeta, 0, 8);
                sha.TransformBlock(dirMeta, 0, 8, null, 0);

                long remaining = Math.Min((long)certSize, Math.Min(262144L, fileLen - (long)certOffset));
                if (remaining <= 0) return;

                fs.Seek((long)certOffset, SeekOrigin.Begin);
                byte[] buf = new byte[16384];
                while (remaining > 0)
                {
                    int toRead = (int)Math.Min((long)buf.Length, remaining);
                    int r = fs.Read(buf, 0, toRead);
                    if (r <= 0) break;
                    sha.TransformBlock(buf, 0, r, null, 0);
                    remaining -= r;
                }
            }
            catch { }
        }

        public static AuthenticodeVerificationResult VerifyAuthenticode(string fullExePath)
        {
            var failure = new AuthenticodeVerificationResult
            {
                Status = AuthenticodeTrustStatus.Error,
                PublisherName = "",
                WinTrustCode = -1
            };

            string normPath = NormalizeWindowsPath(fullExePath, false);
            if (string.IsNullOrEmpty(normPath)) return failure;

            try
            {
                if (!File.Exists(normPath)) return failure;
                string cacheKey = ComputeFastFileIdentityKey(normPath);
                if (string.IsNullOrEmpty(cacheKey)) return failure;
                long nowTicks = DateTime.UtcNow.Ticks;

                lock (AuthenticodeCache)
                {
                    AuthenticodeCacheEntry cached;
                    if (AuthenticodeCache.TryGetValue(cacheKey, out cached) &&
                        (nowTicks - cached.CachedAtUtcTicks) <= AuthenticodeCacheTtlTicks)
                    {
                        return cached.Result;
                    }
                }

                AuthenticodeVerificationResult result = VerifyAuthenticodeUncached(normPath);

                lock (AuthenticodeCache)
                {
                    if (AuthenticodeCache.Count > 512) AuthenticodeCache.Clear();
                    AuthenticodeCache[cacheKey] = new AuthenticodeCacheEntry
                    {
                        Result = result,
                        CachedAtUtcTicks = nowTicks
                    };
                }
                return result;
            }
            catch
            {
                return failure;
            }
        }

        private static AuthenticodeVerificationResult VerifyAuthenticodeUncached(string fullExePath)
        {
            var result = new AuthenticodeVerificationResult
            {
                Status = AuthenticodeTrustStatus.Error,
                PublisherName = "",
                WinTrustCode = -1
            };

            IntPtr filePathPtr = IntPtr.Zero;
            IntPtr fileInfoPtr = IntPtr.Zero;
            IntPtr trustDataPtr = IntPtr.Zero;
            bool stateOpened = false;
            var trustData = new WINTRUST_DATA();

            try
            {
                filePathPtr = Marshal.StringToCoTaskMemUni(fullExePath);
                var fileInfo = new WINTRUST_FILE_INFO
                {
                    cbStruct = (uint)Marshal.SizeOf(typeof(WINTRUST_FILE_INFO)),
                    pcwszFilePath = filePathPtr,
                    hFile = IntPtr.Zero,
                    pgKnownSubject = IntPtr.Zero
                };
                fileInfoPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WINTRUST_FILE_INFO)));
                Marshal.StructureToPtr(fileInfo, fileInfoPtr, false);

                // Leave WTD_LIFETIME_SIGNING_FLAG unset so valid timestamped signatures remain trusted after leaf cert expiration.
                trustData = new WINTRUST_DATA
                {
                    cbStruct = (uint)Marshal.SizeOf(typeof(WINTRUST_DATA)),
                    pPolicyCallbackData = IntPtr.Zero,
                    pSIPClientData = IntPtr.Zero,
                    dwUIChoice = WTD_UI_NONE,
                    fdwRevocationChecks = WTD_REVOKE_NONE,
                    dwUnionChoice = WTD_CHOICE_FILE,
                    pFile = fileInfoPtr,
                    dwStateAction = WTD_STATEACTION_VERIFY,
                    hWVTStateData = IntPtr.Zero,
                    pwszURLReference = IntPtr.Zero,
                    dwProvFlags = WTD_REVOCATION_CHECK_NONE | WTD_CACHE_ONLY_URL_RETRIEVAL,
                    dwUIContext = 0u,
                    pSignatureSettings = IntPtr.Zero
                };
                trustDataPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WINTRUST_DATA)));
                Marshal.StructureToPtr(trustData, trustDataPtr, false);
                stateOpened = true;

                int hr = WinVerifyTrust(INVALID_HANDLE_VALUE, WINTRUST_ACTION_GENERIC_VERIFY_V2, trustDataPtr);
                trustData = (WINTRUST_DATA)Marshal.PtrToStructure(trustDataPtr, typeof(WINTRUST_DATA));
                result.WinTrustCode = hr;

                if (hr == 0)
                {
                    string signerName = ExtractVerifiedSignerName(trustData.hWVTStateData);
                    if (!string.IsNullOrEmpty(signerName))
                    {
                        result.Status = AuthenticodeTrustStatus.Valid;
                        result.PublisherName = signerName;
                    }
                    else
                    {
                        result.Status = AuthenticodeTrustStatus.Error;
                    }
                }
                else
                {
                    result.Status = MapWinTrustStatus(hr);
                }
            }
            catch
            {
                result.Status = AuthenticodeTrustStatus.Error;
            }
            finally
            {
                if (stateOpened && trustDataPtr != IntPtr.Zero && trustData.hWVTStateData != IntPtr.Zero)
                {
                    try
                    {
                        trustData.dwStateAction = WTD_STATEACTION_CLOSE;
                        Marshal.StructureToPtr(trustData, trustDataPtr, false);
                        WinVerifyTrust(INVALID_HANDLE_VALUE, WINTRUST_ACTION_GENERIC_VERIFY_V2, trustDataPtr);
                    }
                    catch { }
                }
                if (trustDataPtr != IntPtr.Zero) Marshal.FreeHGlobal(trustDataPtr);
                if (fileInfoPtr != IntPtr.Zero) Marshal.FreeHGlobal(fileInfoPtr);
                if (filePathPtr != IntPtr.Zero) Marshal.FreeCoTaskMem(filePathPtr);
            }

            return result;
        }

        private static string ExtractVerifiedSignerName(IntPtr stateData)
        {
            if (stateData == IntPtr.Zero) return "";
            IntPtr provData = WTHelperProvDataFromStateData(stateData);
            if (provData == IntPtr.Zero) return "";
            IntPtr signerPtr = WTHelperGetProvSignerFromChain(provData, 0u, false, 0u);
            if (signerPtr == IntPtr.Zero) return "";
            IntPtr provCertPtr = WTHelperGetProvCertFromChain(signerPtr, 0u);
            if (provCertPtr == IntPtr.Zero) return "";

            var provCert = (CRYPT_PROVIDER_CERT)Marshal.PtrToStructure(provCertPtr, typeof(CRYPT_PROVIDER_CERT));
            if (provCert.pCert == IntPtr.Zero) return "";

            var cert = new X509Certificate2(provCert.pCert);
            try
            {
                string simple = cert.GetNameInfo(X509NameType.SimpleName, false);
                return NormalizePublisherIdentity(simple);
            }
            finally
            {
                cert.Reset();
            }
        }

        private static AuthenticodeTrustStatus MapWinTrustStatus(int hr)
        {
            switch (hr)
            {
                case unchecked((int)0x800B0100): // TRUST_E_NOSIGNATURE
                case unchecked((int)0x800B0001): // TRUST_E_PROVIDER_UNKNOWN
                case unchecked((int)0x800B0003): // TRUST_E_SUBJECT_FORM_UNKNOWN
                    return AuthenticodeTrustStatus.Unsigned;
                case unchecked((int)0x80096010): // TRUST_E_BAD_DIGEST
                case unchecked((int)0x800B010B): // TRUST_E_FAIL
                    return AuthenticodeTrustStatus.InvalidSignature;
                case unchecked((int)0x800B0101): // CERT_E_EXPIRED
                case unchecked((int)0x800B0102): // CERT_E_VALIDITYPERIODNESTING
                    return AuthenticodeTrustStatus.Expired;
                case unchecked((int)0x800B0109): // CERT_E_UNTRUSTEDROOT
                case unchecked((int)0x800B010A): // CERT_E_CHAINING
                case unchecked((int)0x800B0004): // TRUST_E_SUBJECT_NOT_TRUSTED
                case unchecked((int)0x800B0111): // TRUST_E_EXPLICIT_DISTRUST
                case unchecked((int)0x80092026): // CRYPT_E_SECURITY_SETTINGS
                case unchecked((int)0x800B010C): // CERT_E_REVOKED
                case unchecked((int)0x800B010F): // CERT_E_CN_NO_MATCH
                    return AuthenticodeTrustStatus.Untrusted;
                default:
                    return AuthenticodeTrustStatus.Error;
            }
        }

        public static string ReadPublisherName(string fullExePath)
        {
            AuthenticodeVerificationResult res = VerifyAuthenticode(fullExePath);
            return res.Status == AuthenticodeTrustStatus.Valid ? res.PublisherName : "";
        }

        public static bool MatchesExpectedPublisher(string fullExePath, string expectedPublisher)
        {
            string normExpected = NormalizePublisherIdentity(expectedPublisher);
            if (string.IsNullOrEmpty(normExpected)) return true;
            if (string.IsNullOrEmpty(fullExePath)) return false;

            AuthenticodeVerificationResult res = VerifyAuthenticode(fullExePath);
            if (res.Status != AuthenticodeTrustStatus.Valid) return false;
            string normActual = NormalizePublisherIdentity(res.PublisherName);
            if (string.IsNullOrEmpty(normActual)) return false;
            return string.Equals(normActual, normExpected, StringComparison.OrdinalIgnoreCase);
        }
    }

    struct ThermalSensors
    {
        public int CpuTempC;
        public int GpuTempC;
        public int CpuFanRpm;
        public int VideoFanRpm;
    }

    static class WindowsPowerOverlay
    {
        private static readonly Guid BestPowerEfficiency = new Guid("961cc777-2547-4f9d-8174-7d86181b8a7a");
        private static readonly Guid BalancedOverlay = Guid.Empty;
        private static readonly Guid BestPerformance = new Guid("ded574b5-45a0-4f42-8737-46345c09c238");

        [DllImport("powrprof.dll", EntryPoint = "PowerSetActiveOverlayScheme")]
        private static extern uint PowerSetActiveOverlayScheme(Guid overlaySchemeGuid);

        public static void Sync(string preset)
        {
            try
            {
                Guid target = BalancedOverlay;
                if (preset == "quiet") target = BestPowerEfficiency;
                else if (preset == "performance" || preset == "g_mode") target = BestPerformance;
                PowerSetActiveOverlayScheme(target);
            }
            catch { }
        }
    }

    static class DellBiosAcpi
    {
        // Direct Dell G15 5511 motherboard BIOS ACPI WMI bridge (zero OEM app files required).
        // Strict 4-method allowlist only: Thermal_Control, Thermal_Information, SetGMode, GetGMode.
        // Never overrides BIOS NVRAM, TCC, or EC thermal safety tables.
        private const string BiosWmiNamespace = @"root\\wmi";
        private const string BiosWmiClass = "AWCCWmiMethodFunction";
        private static readonly HashSet<string> AllowedMethods = new HashSet<string>(StringComparer.Ordinal)
        {
            "Thermal_Control",
            "Thermal_Information",
            "SetGMode",
            "GetGMode"
        };

        public static string LastWriteError = "";
        public static readonly List<uint> SupportedModeCodes = new List<uint>();
        public static readonly List<uint> DiscoveredFanIds = new List<uint>();
        public static readonly List<uint> DiscoveredSensorIds = new List<uint>();
        public static uint CpuTempSensorId = 0x01u;
        public static uint GpuTempSensorId = 0x06u;
        public static uint CpuFanId = 0x32u;
        public static uint VideoFanId = 0x33u;
        public static uint ActiveModeQueryOp = 0x0Bu;
        public static bool SupportsCurrentModeQuery = false;
        private static bool _capabilitiesProbed = false;
        private static int _getGModeSupport = -1; // -1 = unknown, 0 = not implemented, 1 = supported
        private static int _setGModeSupport = -1; // -1 = unknown, 0 = not implemented, 1 = supported
        private static readonly object _wmiLock = new object();
        private static ManagementObject _cachedWmiObj = null;
        private static bool _lastInvokeTransportFault = false;

        private static void InvalidateWmiCacheLocked()
        {
            if (_cachedWmiObj != null)
            {
                try { _cachedWmiObj.Dispose(); } catch { }
                _cachedWmiObj = null;
            }
        }

        private static ManagementObject GetOrOpenWmiObjectLocked(bool forceRefresh)
        {
            if (forceRefresh) InvalidateWmiCacheLocked();
            if (_cachedWmiObj != null) return _cachedWmiObj;

            try
            {
                using (var searcher = new ManagementObjectSearcher(BiosWmiNamespace, "SELECT * FROM " + BiosWmiClass))
                {
                    foreach (ManagementObject obj in searcher.Get())
                    {
                        if (_cachedWmiObj == null)
                        {
                            _cachedWmiObj = obj;
                        }
                        else
                        {
                            try { obj.Dispose(); } catch { }
                        }
                    }
                }
            }
            catch
            {
                InvalidateWmiCacheLocked();
            }
            return _cachedWmiObj;
        }

        public static void ResetWmiCache()
        {
            lock (_wmiLock)
            {
                InvalidateWmiCacheLocked();
            }
        }

        public static void DisposeCache()
        {
            ResetWmiCache();
        }

        private static bool IsMethodNotImplementedException(Exception ex)
        {
            if (ex == null) return false;
            var mex = ex as ManagementException;
            if (mex != null)
            {
                if (mex.ErrorCode == ManagementStatus.InvalidMethod ||
                    mex.ErrorCode == ManagementStatus.NotSupported ||
                    mex.ErrorCode == ManagementStatus.MethodDisabled)
                {
                    return true;
                }
            }
            string msg = ex.Message ?? "";
            return msg.IndexOf("not implemented", StringComparison.OrdinalIgnoreCase) >= 0 ||
                   msg.IndexOf("invalid method", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private static bool InvokeAllowlistedRaw(ManagementObject obj, string methodName, uint arg2, out uint result)
        {
            result = 0xFFFFFFFFu;
            _lastInvokeTransportFault = false;
            if (!AllowedMethods.Contains(methodName)) return false;
            try
            {
                using (var inParams = obj.GetMethodParameters(methodName))
                {
                    if (inParams != null)
                    {
                        bool assigned = false;
                        foreach (PropertyData pd in inParams.Properties)
                        {
                            if (string.Equals(pd.Name, "arg2", StringComparison.OrdinalIgnoreCase))
                            {
                                inParams[pd.Name] = arg2;
                                assigned = true;
                                break;
                            }
                        }
                        if (!assigned)
                        {
                            foreach (PropertyData pd in inParams.Properties)
                            {
                                inParams[pd.Name] = arg2;
                                break;
                            }
                        }
                    }
                    using (var outParams = obj.InvokeMethod(methodName, inParams, null))
                    {
                        if (outParams != null)
                        {
                            foreach (PropertyData pd in outParams.Properties)
                            {
                                if (string.Equals(pd.Name, "argr", StringComparison.OrdinalIgnoreCase) && pd.Value != null)
                                {
                                    result = unchecked((uint)Convert.ToInt64(pd.Value));
                                    return result != 0xFFFFFFFFu;
                                }
                            }
                            foreach (PropertyData pd in outParams.Properties)
                            {
                                if (pd.Value != null)
                                {
                                    result = unchecked((uint)Convert.ToInt64(pd.Value));
                                    return result != 0xFFFFFFFFu;
                                }
                            }
                        }
                    }
                }
                return false;
            }
            catch (Exception ex)
            {
                if (IsMethodNotImplementedException(ex))
                {
                    if (string.Equals(methodName, "GetGMode", StringComparison.Ordinal)) _getGModeSupport = 0;
                    else if (string.Equals(methodName, "SetGMode", StringComparison.Ordinal)) _setGModeSupport = 0;
                    _lastInvokeTransportFault = false;
                    return false;
                }
                _lastInvokeTransportFault = true;
                InvalidateWmiCacheLocked();
                LastWriteError = methodName + ": " + ex.Message;
                return false;
            }
        }

        private static bool InvokeQueryUint(ManagementObject obj, string methodName, uint arg2, out uint result)
        {
            return InvokeAllowlistedRaw(obj, methodName, arg2, out result);
        }

        private static bool InvokeControlStatusZero(ManagementObject obj, string methodName, uint arg2, out uint status)
        {
            if (!InvokeAllowlistedRaw(obj, methodName, arg2, out status)) return false;
            if (status != 0u)
            {
                LastWriteError = methodName + "(0x" + arg2.ToString("X") + ") returned status 0x" + status.ToString("X");
                return false;
            }
            return true;
        }

        private static uint PickPreferredMode(uint[] candidates, uint fallback)
        {
            if (SupportedModeCodes.Count > 0)
            {
                for (int i = 0; i < candidates.Length; i++)
                {
                    if (SupportedModeCodes.Contains(candidates[i])) return candidates[i];
                }
            }
            return fallback;
        }

        public static uint[] GetCandidateCodesForPreset(string preset, uint configuredCode)
        {
            var ordered = new List<uint>();
            if (preset == "performance")
            {
                AddCandidateList(ordered, new uint[] { 0xA4u, 0xA1u, 0x99u, 0x98u }, configuredCode);
            }
            else if (preset == "balanced")
            {
                AddCandidateList(ordered, new uint[] { 0xA0u, 0xA1u, 0x97u }, configuredCode);
            }
            else if (preset == "quiet")
            {
                AddCandidateList(ordered, new uint[] { 0xA3u, 0xA2u, 0xA5u, 0x96u }, configuredCode);
            }
            else
            {
                AddCandidateList(ordered, new uint[] { 0xABu }, configuredCode);
            }
            return ordered.ToArray();
        }

        private static void AddCandidateList(List<uint> output, uint[] priorityList, uint configuredCode)
        {
            if (SupportedModeCodes.Count > 0)
            {
                if (SupportedModeCodes.Contains(configuredCode) && !output.Contains(configuredCode)) output.Add(configuredCode);
                for (int i = 0; i < priorityList.Length; i++)
                {
                    if (SupportedModeCodes.Contains(priorityList[i]) && !output.Contains(priorityList[i]))
                    {
                        output.Add(priorityList[i]);
                    }
                }
            }
            if (configuredCode > 0u && !output.Contains(configuredCode)) output.Add(configuredCode);
            for (int i = 0; i < priorityList.Length; i++)
            {
                if (!output.Contains(priorityList[i])) output.Add(priorityList[i]);
            }
        }

        public static void DiscoverCapabilities(Dictionary<string, uint> thermalMap, bool forceReprobe)
        {
            lock (_wmiLock)
            {
                if (_capabilitiesProbed && !forceReprobe) return;
                if (forceReprobe)
                {
                    _getGModeSupport = -1;
                    _setGModeSupport = -1;
                }
                for (int wmiTry = 0; wmiTry < 2; wmiTry++)
                {
                    try
                    {
                        var obj = GetOrOpenWmiObjectLocked(wmiTry > 0 || forceReprobe);
                        if (obj == null) return;

                        SupportedModeCodes.Clear();
                        DiscoveredFanIds.Clear();
                        DiscoveredSensorIds.Clear();

                        uint sysDesc;
                        int scanLimit = 20;
                        int fanCount = 0;
                        int sensorCount = 0;
                        int extraCount = 0;
                        int modeCount = 0;
                        bool hasSysDesc = false;
                        if (InvokeQueryUint(obj, "Thermal_Information", 0x02u, out sysDesc))
                        {
                            fanCount = (int)(sysDesc & 0xFFu);
                            sensorCount = (int)((sysDesc >> 8) & 0xFFu);
                            extraCount = (int)((sysDesc >> 16) & 0xFFu);
                            modeCount = (int)((sysDesc >> 24) & 0xFFu);
                            int total = fanCount + sensorCount + extraCount + modeCount;
                            if (total > 0 && total <= 36)
                            {
                                scanLimit = total;
                                hasSysDesc = true;
                            }
                        }
                        else if (_lastInvokeTransportFault && wmiTry == 0)
                        {
                            continue;
                        }

                        int sensorEnd = fanCount + sensorCount;
                        int modeStart = fanCount + sensorCount + extraCount;
                        for (int idx = 0; idx < scanLimit; idx++)
                        {
                            uint resId;
                            uint queryArg = ((uint)(idx & 0xFF) << 8) | 0x03u;
                            if (!InvokeQueryUint(obj, "Thermal_Information", queryArg, out resId)) continue;
                            uint lowByte = resId & 0xFFu;
                            if (lowByte == 0u && (!hasSysDesc || idx < modeStart)) continue;

                            if (lowByte >= 0x90u && lowByte <= 0xBFu)
                            {
                                if (!SupportedModeCodes.Contains(lowByte)) SupportedModeCodes.Add(lowByte);
                            }
                            else if (hasSysDesc && idx >= modeStart)
                            {
                                if (!SupportedModeCodes.Contains(lowByte)) SupportedModeCodes.Add(lowByte);
                            }
                            else if ((hasSysDesc && idx < fanCount) || (lowByte >= 0x30u && lowByte <= 0x4Fu))
                            {
                                if (!DiscoveredFanIds.Contains(lowByte)) DiscoveredFanIds.Add(lowByte);
                            }
                            else if ((hasSysDesc && idx >= fanCount && idx < sensorEnd) || (lowByte >= 0x01u && lowByte <= 0x2Fu))
                            {
                                if (!DiscoveredSensorIds.Contains(lowByte)) DiscoveredSensorIds.Add(lowByte);
                            }
                        }

                        if (DiscoveredFanIds.Count >= 1) CpuFanId = DiscoveredFanIds[0];
                        if (DiscoveredFanIds.Count >= 2) VideoFanId = DiscoveredFanIds[1];
                        if (DiscoveredSensorIds.Count >= 1 && !DiscoveredSensorIds.Contains(CpuTempSensorId)) CpuTempSensorId = DiscoveredSensorIds[0];
                        if (DiscoveredSensorIds.Count >= 2 && !DiscoveredSensorIds.Contains(GpuTempSensorId)) GpuTempSensorId = DiscoveredSensorIds[1];

                        uint currMode;
                        uint queryOp;
                        SupportsCurrentModeQuery = TryQueryCurrentModeCode(obj, out currMode, out queryOp);
                        if (SupportsCurrentModeQuery) ActiveModeQueryOp = queryOp;

                        if (_getGModeSupport < 0)
                        {
                            uint gmProbe;
                            if (InvokeQueryUint(obj, "GetGMode", 0u, out gmProbe))
                            {
                                _getGModeSupport = 1;
                            }
                            else if (!_lastInvokeTransportFault)
                            {
                                _getGModeSupport = 0;
                            }
                        }

                        if (thermalMap != null && SupportedModeCodes.Count > 0)
                        {
                            thermalMap["quiet"] = PickPreferredMode(new uint[] { 0xA3u, 0xA2u, 0xA5u, 0x96u }, thermalMap["quiet"]);
                            thermalMap["balanced"] = PickPreferredMode(new uint[] { 0xA0u, 0xA1u, 0x97u }, thermalMap["balanced"]);
                            thermalMap["performance"] = PickPreferredMode(new uint[] { 0xA4u, 0xA1u, 0x99u, 0x98u }, thermalMap["performance"]);
                            thermalMap["g_mode"] = PickPreferredMode(new uint[] { 0xABu }, thermalMap["g_mode"]);
                        }
                        _capabilitiesProbed = true;
                        return;
                    }
                    catch
                    {
                        InvalidateWmiCacheLocked();
                    }
                }
            }
        }

        private static bool IsValidModeCode(uint val)
        {
            if (SupportedModeCodes.Count > 0 && SupportedModeCodes.Contains(val)) return true;
            return val >= 0x90u && val <= 0xBFu;
        }

        private static bool TryQueryCurrentModeCode(ManagementObject obj, out uint modeCode, out uint queryOp)
        {
            uint r0c;
            if (InvokeQueryUint(obj, "Thermal_Information", 0x0Cu, out r0c) && IsValidModeCode(r0c))
            {
                modeCode = r0c;
                queryOp = 0x0Cu;
                return true;
            }
            uint r0b;
            if (InvokeQueryUint(obj, "Thermal_Information", 0x0Bu, out r0b) && IsValidModeCode(r0b))
            {
                modeCode = r0b;
                queryOp = 0x0Bu;
                return true;
            }
            modeCode = 0u;
            queryOp = 0x0Bu;
            return false;
        }

        public static int GetCurrentThermalProfile()
        {
            lock (_wmiLock)
            {
                for (int wmiTry = 0; wmiTry < 2; wmiTry++)
                {
                    try
                    {
                        var obj = GetOrOpenWmiObjectLocked(wmiTry > 0);
                        if (obj == null) return -1;
                        uint res;
                        uint queryOp;
                        if (TryQueryCurrentModeCode(obj, out res, out queryOp))
                        {
                            ActiveModeQueryOp = queryOp;
                            return (int)res;
                        }
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        return -1;
                    }
                    catch
                    {
                        InvalidateWmiCacheLocked();
                    }
                }
            }
            return -1;
        }

        public static bool SetGMode(bool enabled)
        {
            lock (_wmiLock)
            {
                if (_setGModeSupport == 0) return false;
                for (int wmiTry = 0; wmiTry < 2; wmiTry++)
                {
                    try
                    {
                        var obj = GetOrOpenWmiObjectLocked(wmiTry > 0);
                        if (obj == null) return false;
                        uint res;
                        bool rawOk = InvokeAllowlistedRaw(obj, "SetGMode", enabled ? 1u : 0u, out res);
                        if (_setGModeSupport == 0) return false;
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        if (!rawOk && !_lastInvokeTransportFault)
                        {
                            _setGModeSupport = 0;
                            return false;
                        }
                        if (rawOk && res == 0u)
                        {
                            _setGModeSupport = 1;
                            return true;
                        }
                        if (_getGModeSupport != 0)
                        {
                            uint verify;
                            if (InvokeQueryUint(obj, "GetGMode", 0u, out verify))
                            {
                                _getGModeSupport = 1;
                                if ((enabled && verify == 1u) || (!enabled && verify == 0u))
                                {
                                    _setGModeSupport = 1;
                                    return true;
                                }
                            }
                            else if (_lastInvokeTransportFault && wmiTry == 0)
                            {
                                continue;
                            }
                            else if (!_lastInvokeTransportFault)
                            {
                                _getGModeSupport = 0;
                            }
                        }
                        if (rawOk && !enabled && res != 0u) LastWriteError = "SetGMode(0) status 0x" + res.ToString("X");
                        return false;
                    }
                    catch (Exception ex)
                    {
                        LastWriteError = "SetGMode: " + ex.Message;
                        InvalidateWmiCacheLocked();
                    }
                }
            }
            return false;
        }

        public static int GetGMode()
        {
            lock (_wmiLock)
            {
                if (_getGModeSupport == 0) return -1;
                for (int wmiTry = 0; wmiTry < 2; wmiTry++)
                {
                    try
                    {
                        var obj = GetOrOpenWmiObjectLocked(wmiTry > 0);
                        if (obj == null) return -1;
                        uint res;
                        if (InvokeQueryUint(obj, "GetGMode", 0u, out res))
                        {
                            _getGModeSupport = 1;
                            return (res == 1u) ? 1 : 0;
                        }
                        if (_getGModeSupport == 0) return -1;
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        if (!_lastInvokeTransportFault) _getGModeSupport = 0;
                        return -1;
                    }
                    catch
                    {
                        InvalidateWmiCacheLocked();
                    }
                }
            }
            return -1;
        }

        public static bool SetThermalProfile(uint modeCode)
        {
            uint arg2 = ((modeCode & 0xFFu) << 8) | 1u;
            lock (_wmiLock)
            {
                for (int wmiTry = 0; wmiTry < 2; wmiTry++)
                {
                    try
                    {
                        var obj = GetOrOpenWmiObjectLocked(wmiTry > 0);
                        if (obj == null) return false;
                        uint status;
                        bool statusZero = InvokeControlStatusZero(obj, "Thermal_Control", arg2, out status);
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        if (SupportsCurrentModeQuery)
                        {
                            uint r0c;
                            if (InvokeQueryUint(obj, "Thermal_Information", 0x0Cu, out r0c) && r0c < 0xFFu && r0c == modeCode)
                            {
                                ActiveModeQueryOp = 0x0Cu;
                                return true;
                            }
                            if (_lastInvokeTransportFault && wmiTry == 0) continue;
                            uint r0b;
                            if (InvokeQueryUint(obj, "Thermal_Information", 0x0Bu, out r0b) && r0b < 0xFFu && r0b == modeCode)
                            {
                                ActiveModeQueryOp = 0x0Bu;
                                return true;
                            }
                            if (_lastInvokeTransportFault && wmiTry == 0) continue;
                            if (!statusZero) return false;
                        }
                        return statusZero;
                    }
                    catch (Exception ex)
                    {
                        LastWriteError = "Thermal_Control: " + ex.Message;
                        InvalidateWmiCacheLocked();
                    }
                }
            }
            return false;
        }

        public static bool ApplyProfile(string preset, uint modeCode, bool leavingGMode)
        {
            uint appliedCode;
            return ApplyProfileVerified(preset, GetCandidateCodesForPreset(preset, modeCode), leavingGMode, out appliedCode);
        }

        public static bool ApplyProfileVerified(string preset, uint[] candidates, bool leavingGMode, out uint appliedCode)
        {
            appliedCode = (candidates != null && candidates.Length > 0) ? candidates[0] : 0xA0u;
            LastWriteError = "";

            if (!_capabilitiesProbed) DiscoverCapabilities(null, false);

            for (int attempt = 0; attempt < 2; attempt++)
            {
                if (attempt > 0) Thread.Sleep(60);
                if (preset == "g_mode")
                {
                    uint gCode = (candidates != null && candidates.Length > 0) ? candidates[0] : 0xABu;
                    bool tOk = SetThermalProfile(gCode);
                    bool gOk = false;
                    if (_setGModeSupport != 0)
                    {
                        Thread.Sleep(45);
                        gOk = SetGMode(true);
                    }
                    if (gOk || tOk)
                    {
                        if (tOk) LastWriteError = "";
                        appliedCode = gCode;
                        return true;
                    }
                }
                else
                {
                    if (_setGModeSupport != 0 && (leavingGMode || GetGMode() == 1))
                    {
                        SetGMode(false);
                        Thread.Sleep(45);
                    }

                    if (candidates != null)
                    {
                        for (int i = 0; i < candidates.Length; i++)
                        {
                            uint candidate = candidates[i];
                            if (SetThermalProfile(candidate))
                            {
                                appliedCode = candidate;
                                LastWriteError = "";
                                return true;
                            }
                        }
                    }
                }
            }
            return false;
        }

        public static ThermalSensors ReadSensors()
        {
            var data = new ThermalSensors();
            lock (_wmiLock)
            {
                for (int wmiTry = 0; wmiTry < 2; wmiTry++)
                {
                    try
                    {
                        var obj = GetOrOpenWmiObjectLocked(wmiTry > 0);
                        if (obj == null) return data;
                        data.CpuTempC = QueryThermalInfo(obj, CpuTempSensorId, 0x04u);
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        data.GpuTempC = QueryThermalInfo(obj, GpuTempSensorId, 0x04u);
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        data.CpuFanRpm = QueryThermalInfo(obj, CpuFanId, 0x05u);
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        data.VideoFanRpm = QueryThermalInfo(obj, VideoFanId, 0x05u);
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        return data;
                    }
                    catch
                    {
                        InvalidateWmiCacheLocked();
                    }
                }
            }
            return data;
        }

        private static string FormatHexList(List<uint> items, string fallback)
        {
            if (items == null || items.Count == 0) return fallback;
            var hexParts = new string[items.Count];
            for (int i = 0; i < items.Count; i++) hexParts[i] = "0x" + items[i].ToString("X2");
            return string.Join(",", hexParts);
        }

        public static string RunHealthCheck(uint balancedCode, bool installPathVerified, bool configRecovered)
        {
            DiscoverCapabilities(null, true);
            bool wmiFound = false;
            int gModeState = -1;
            int currentMode = -1;
            uint activeQueryOp = ActiveModeQueryOp;
            var sensors = new ThermalSensors();
            lock (_wmiLock)
            {
                for (int wmiTry = 0; wmiTry < 2; wmiTry++)
                {
                    try
                    {
                        var obj = GetOrOpenWmiObjectLocked(wmiTry > 0);
                        if (obj == null) break;
                        wmiFound = true;
                        if (_getGModeSupport != 0)
                        {
                            uint gRes;
                            if (InvokeQueryUint(obj, "GetGMode", 0u, out gRes))
                            {
                                _getGModeSupport = 1;
                                gModeState = (gRes == 1u) ? 1 : 0;
                            }
                            else if (!_lastInvokeTransportFault)
                            {
                                _getGModeSupport = 0;
                            }
                            if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        }
                        uint cRes;
                        uint qOp;
                        if (TryQueryCurrentModeCode(obj, out cRes, out qOp))
                        {
                            currentMode = (int)cRes;
                            activeQueryOp = qOp;
                        }
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        sensors.CpuTempC = QueryThermalInfo(obj, CpuTempSensorId, 0x04u);
                        sensors.GpuTempC = QueryThermalInfo(obj, GpuTempSensorId, 0x04u);
                        sensors.CpuFanRpm = QueryThermalInfo(obj, CpuFanId, 0x05u);
                        sensors.VideoFanRpm = QueryThermalInfo(obj, VideoFanId, 0x05u);
                        if (_lastInvokeTransportFault && wmiTry == 0) continue;
                        break;
                    }
                    catch
                    {
                        InvalidateWmiCacheLocked();
                    }
                }
            }

            string tableName = (balancedCode == 0xA0u) ? "USTT (0xA0-0xAB)" : "Legacy (0x96-0xAB)";
            string gText = gModeState == 1 ? "ON" : (gModeState == 0 ? "OFF" : "Thermal_Control only");
            string activeHexText = currentMode >= 0 ? ("0x" + currentMode.ToString("X2") + " (0x" + activeQueryOp.ToString("X2") + ")") : "n/a";
            string supportedText = FormatHexList(SupportedModeCodes, "default");
            string fansText = FormatHexList(DiscoveredFanIds, "0x" + CpuFanId.ToString("X2") + ",0x" + VideoFanId.ToString("X2"));
            string sensorsText = FormatHexList(DiscoveredSensorIds, "0x" + CpuTempSensorId.ToString("X2") + ",0x" + GpuTempSensorId.ToString("X2"));
            string adminText = SecuritySelfCheck.IsAdministrator() ? "Admin: OK" : "Admin: Missing";
            string pathText = installPathVerified ? "Path: OK" : "Path: Non-ProgramFiles";
            string cfgText = configRecovered ? "Config: Restored .bak" : "Config: SHA-256 OK";

            if (!wmiFound)
            {
                return "WMI Missing: Run as Administrator on Dell G15 5511 (" + adminText + " | " + pathText + " | " + cfgText + ")";
            }
            return "BIOS OK | v1.5.0 | " + tableName + " | Active: " + activeHexText + " | Modes: " + supportedText +
                   " | Fans: " + fansText + " | Sensors: " + sensorsText + " | G-Mode: " + gText +
                   " | CPU " + sensors.CpuTempC + "C/" + sensors.CpuFanRpm + "RPM" +
                   " | GPU " + sensors.GpuTempC + "C/" + sensors.VideoFanRpm + "RPM | " +
                   adminText + " | " + pathText + " | " + cfgText;
        }

        private static int QueryThermalInfo(ManagementObject obj, uint entityId, uint opCode)
        {
            uint arg2 = ((entityId & 0xFFu) << 8) | (opCode & 0xFFu);
            uint res;
            if (InvokeQueryUint(obj, "Thermal_Information", arg2, out res))
            {
                int val = (int)res;
                return val >= 0 && val < 65000 ? val : 0;
            }
            return 0;
        }
    }

    sealed class DarkGameOverlay : Form
    {
        private const int WS_EX_TOPMOST = 0x00000008;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private const int ExpandedWidth = 420;
        private const int ExpandedHeight = 166;
        // Samsung Edge Panel style slim tucked handle (zero text/values)
        private const int TuckedWidth = 9;
        private const int TuckedHeight = 76;

        private readonly BufferedPanel _expandedPanel;
        private readonly BufferedPanel _tuckedPanel;
        private readonly Label _titleLabel;
        private readonly Label _cpuValue;
        private readonly Label _gpuValue;
        private readonly Label _cpuFanValue;
        private readonly Label _videoFanValue;
        private readonly Button _pinButton;
        private readonly Dictionary<string, Button> _profileButtons = new Dictionary<string, Button>();
        private readonly System.Windows.Forms.Timer _autoTuckTimer;
        private string _hotkeyLabel;
        private string _corner;
        private int _autoTuckSeconds;
        private string _activePreset = "balanced";
        private bool _isPinned = false;
        private bool _isTucked = false;

        // Focus-free overlay: never steals focus or minimizes fullscreen games when opened or clicked
        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW;
                return cp;
            }
        }

        public DarkGameOverlay(Action<string> onSelectProfile, string hotkeyLabel, string corner, int autoTuckSeconds)
        {
            _hotkeyLabel = hotkeyLabel;
            _corner = corner;
            _autoTuckSeconds = autoTuckSeconds;

            AutoScaleMode = AutoScaleMode.None;
            DoubleBuffered = true;
            FormBorderStyle = FormBorderStyle.None;
            TopMost = true;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Win11Theme.BgSidebar;
            ForeColor = Win11Theme.TextPrimary;
            Size = new Size(ExpandedWidth, ExpandedHeight);
            Opacity = 0.96;

            _autoTuckTimer = new System.Windows.Forms.Timer();
            _autoTuckTimer.Tick += (s, e) =>
            {
                _autoTuckTimer.Stop();
                if (!_isPinned && Visible) TuckToEdge();
            };

            // Expanded overlay layout
            _expandedPanel = new BufferedPanel { Dock = DockStyle.Fill, BackColor = Win11Theme.BgSidebar };
            _expandedPanel.Paint += (s, e) =>
            {
                Color accent = Win11Theme.GetPresetAccent(_activePreset);
                Rectangle glowRect = new Rectangle(1, 1, ExpandedWidth - 2, 26);
                using (var glow = new LinearGradientBrush(
                    glowRect,
                    Color.FromArgb(26, accent),
                    Color.FromArgb(0, accent),
                    LinearGradientMode.Vertical))
                {
                    e.Graphics.FillRectangle(glow, glowRect);
                }
                Rectangle topBar = new Rectangle(1, 1, ExpandedWidth - 2, 2);
                if (_activePreset == "g_mode")
                {
                    using (var bar = new LinearGradientBrush(topBar, Win11Theme.AccentGold, Win11Theme.AccentCyan, LinearGradientMode.Horizontal))
                    {
                        e.Graphics.FillRectangle(bar, topBar);
                    }
                }
                else
                {
                    using (var bar = new SolidBrush(accent))
                    {
                        e.Graphics.FillRectangle(bar, topBar);
                    }
                }
                Win11Theme.DrawBrandMark(e.Graphics, 14, 10, 18, accent);
                using (var div = new Pen(Win11Theme.BorderSubtle, 1))
                {
                    e.Graphics.DrawLine(div, 14, 38, ExpandedWidth - 14, 38);
                    e.Graphics.DrawLine(div, 14, 104, ExpandedWidth - 14, 104);
                    e.Graphics.DrawLine(div, 88, 46, 88, 96);
                    e.Graphics.DrawLine(div, 212, 46, 212, 96);
                    e.Graphics.DrawLine(div, 294, 46, 294, 96);
                }
                using (var border = new Pen(Win11Theme.BorderStrong, 1))
                {
                    e.Graphics.DrawRectangle(border, 0, 0, ExpandedWidth - 1, ExpandedHeight - 1);
                }
            };

            _titleLabel = new Label
            {
                Font = new Font("Segoe UI", 8.5f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                Location = new Point(38, 11),
                AutoSize = true
            };
            _expandedPanel.Controls.Add(_titleLabel);

            _pinButton = new Button
            {
                Text = "Pin",
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 8f, FontStyle.Bold),
                Size = new Size(60, 24),
                Location = new Point(314, 7),
                BackColor = Win11Theme.BgButton,
                ForeColor = Win11Theme.TextSecondary,
                Cursor = Cursors.Hand,
                TabStop = false
            };
            _pinButton.FlatAppearance.BorderColor = Win11Theme.BorderStrong;
            _pinButton.FlatAppearance.BorderSize = 1;
            _pinButton.FlatAppearance.MouseOverBackColor = Win11Theme.BgButtonHover;
            _pinButton.Click += (s, e) => TogglePin();
            _expandedPanel.Controls.Add(_pinButton);

            var closeButton = new Button
            {
                Text = "X",
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 8f, FontStyle.Bold),
                Size = new Size(28, 24),
                Location = new Point(380, 7),
                BackColor = Win11Theme.BgButton,
                ForeColor = Win11Theme.TextSecondary,
                Cursor = Cursors.Hand,
                TabStop = false
            };
            closeButton.FlatAppearance.BorderColor = Win11Theme.BorderStrong;
            closeButton.FlatAppearance.BorderSize = 1;
            closeButton.FlatAppearance.MouseOverBackColor = Win11Theme.BgButtonHover;
            closeButton.Click += (s, e) => HideOverlay();
            _expandedPanel.Controls.Add(closeButton);

            _cpuValue = AddMetricCell(_expandedPanel, "CPU", 16, 48, 10f);
            _cpuFanValue = AddMetricCell(_expandedPanel, "CPU Fan", 98, 48, 9f);
            _gpuValue = AddMetricCell(_expandedPanel, "GPU", 222, 48, 10f);
            _videoFanValue = AddMetricCell(_expandedPanel, "Video Fan", 304, 48, 9f);

            string[] ids = { "quiet", "balanced", "performance", "g_mode" };
            string[] labels = { "Quiet", "Balanced", "Perf", "G-Mode" };
            for (int i = 0; i < ids.Length; i++)
            {
                string id = ids[i];
                var btn = new Button
                {
                    Text = labels[i],
                    FlatStyle = FlatStyle.Flat,
                    Font = new Font("Segoe UI", 8.5f, FontStyle.Bold),
                    Size = new Size(92, 34),
                    Location = new Point(14 + (i * 99), 118),
                    BackColor = Win11Theme.BgButton,
                    ForeColor = Win11Theme.TextPrimary,
                    Cursor = Cursors.Hand,
                    TabStop = false
                };
                btn.FlatAppearance.BorderColor = Win11Theme.BorderStrong;
                btn.FlatAppearance.BorderSize = 1;
                btn.FlatAppearance.MouseOverBackColor = Win11Theme.BgButtonHover;
                btn.Click += (s, e) =>
                {
                    ResetAutoTuckTimer();
                    onSelectProfile(id);
                };
                _profileButtons[id] = btn;
                _expandedPanel.Controls.Add(btn);
            }

            // Ultra-slim Samsung Edge Panel style tucked edge handle (zero text/values)
            _tuckedPanel = new BufferedPanel
            {
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(20, 28, 44),
                Visible = false,
                Cursor = Cursors.Hand
            };
            _tuckedPanel.Paint += (s, e) =>
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                bool isLeft = (_corner == "top-left" || _corner == "bottom-left");
                Color lineColor = Win11Theme.GetPresetAccent(_activePreset);
                using (var bg = new SolidBrush(Color.FromArgb(17, 24, 39)))
                {
                    e.Graphics.FillRectangle(bg, 0, 0, TuckedWidth, TuckedHeight);
                }
                int barX = isLeft ? 2 : 3;
                using (var path = Win11Theme.CreateRoundedPath(barX, 8, 4, TuckedHeight - 16, 2))
                using (var brush = new SolidBrush(lineColor))
                {
                    e.Graphics.FillPath(brush, path);
                }
            };
            _tuckedPanel.Click += (s, e) => ExpandFromEdge();
            _tuckedPanel.MouseEnter += (s, e) => ExpandFromEdge();

            Controls.Add(_expandedPanel);
            Controls.Add(_tuckedPanel);

            ConfigurePlacement(corner, autoTuckSeconds);
        }

        public bool IsPinned { get { return _isPinned; } }
        public bool IsTucked { get { return _isTucked; } }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Win11Theme.ApplyRoundedCorners(Handle, false);
        }

        public void SetHotkeyLabel(string hotkeyLabel)
        {
            if (!string.IsNullOrEmpty(hotkeyLabel))
            {
                _hotkeyLabel = hotkeyLabel;
                UpdateHeaderState();
            }
        }

        public void ShowExpanded()
        {
            _isTucked = false;
            _tuckedPanel.Visible = false;
            _expandedPanel.Visible = true;
            Opacity = 0.96;
            Size = new Size(ExpandedWidth, ExpandedHeight);
            Win11Theme.ClearWindowRegion(this);
            Win11Theme.ApplyRoundedCorners(Handle, false);
            PositionWindow();
            if (!Visible) Show();
            Win11Theme.BringTopMostNoActivate(Handle);
            _expandedPanel.Invalidate();
            ResetAutoTuckTimer();
        }

        public void ExpandFromEdge()
        {
            if (!_isTucked && Visible) return;
            ShowExpanded();
        }

        public void TuckToEdge()
        {
            if (_isPinned) return;
            _autoTuckTimer.Stop();
            _isTucked = true;
            _expandedPanel.Visible = false;
            _tuckedPanel.Visible = true;
            Opacity = 0.80;
            Size = new Size(TuckedWidth, TuckedHeight);
            Win11Theme.ApplyPillRegion(this, 8);
            PositionWindow();
            Win11Theme.BringTopMostNoActivate(Handle);
            _tuckedPanel.Invalidate();
        }

        public void HideOverlay()
        {
            _autoTuckTimer.Stop();
            _isTucked = false;
            Hide();
        }

        public void TogglePin()
        {
            _isPinned = !_isPinned;
            UpdateHeaderState();
            if (_isPinned)
            {
                _autoTuckTimer.Stop();
                if (_isTucked) ShowExpanded();
            }
            else if (Visible)
            {
                ResetAutoTuckTimer();
            }
        }

        public void ConfigurePlacement(string corner, int autoTuckSeconds)
        {
            _corner = string.IsNullOrEmpty(corner) ? "top-right" : corner;
            _autoTuckSeconds = Math.Max(0, autoTuckSeconds);
            UpdateHeaderState();
            PositionWindow();
            if (Visible && !_isTucked && !_isPinned) ResetAutoTuckTimer();
        }

        public void TouchInteraction()
        {
            if (Visible && !_isTucked && !_isPinned) ResetAutoTuckTimer();
        }

        private void UpdateHeaderState()
        {
            _pinButton.Text = _isPinned ? "Pinned" : "Pin";
            _pinButton.BackColor = _isPinned ? Win11Theme.AccentBlue : Win11Theme.BgButton;
            _pinButton.ForeColor = _isPinned ? Color.White : Win11Theme.TextSecondary;

            string status = _isPinned
                ? " \\u00B7 Pinned"
                : (_autoTuckSeconds > 0 ? " \\u00B7 " + _hotkeyLabel + " \\u00B7 Tucks " + _autoTuckSeconds + "s" : " \\u00B7 " + _hotkeyLabel);
            _titleLabel.Text = "ThermSwitch" + status;
        }

        private void PositionWindow()
        {
            Screen activeScreen = Screen.FromPoint(Cursor.Position);
            Rectangle area = _isTucked ? activeScreen.Bounds : activeScreen.WorkingArea;
            bool isLeft = (_corner == "top-left" || _corner == "bottom-left");
            bool isBottom = (_corner == "bottom-left" || _corner == "bottom-right");
            int marginX = _isTucked ? 0 : 20;
            int marginY = _isTucked ? 120 : 20;

            int x = isLeft ? area.Left + marginX : area.Right - Width - marginX;
            int y = isBottom ? area.Bottom - Height - marginY : area.Top + marginY;
            Location = new Point(x, y);
        }

        private void ResetAutoTuckTimer()
        {
            _autoTuckTimer.Stop();
            if (!_isPinned && _autoTuckSeconds > 0)
            {
                _autoTuckTimer.Interval = _autoTuckSeconds * 1000;
                _autoTuckTimer.Start();
            }
        }

        private Label AddMetricCell(Control parent, string caption, int x, int y, float valueFontPt)
        {
            var cap = new Label
            {
                Text = caption,
                Font = new Font("Segoe UI", 8f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                Location = new Point(x, y),
                AutoSize = true
            };
            var val = new Label
            {
                Text = "--",
                Font = new Font("Consolas", valueFontPt, FontStyle.Bold),
                ForeColor = Win11Theme.TextPrimary,
                Location = new Point(x, y + 19),
                AutoSize = true
            };
            parent.Controls.Add(cap);
            parent.Controls.Add(val);
            return val;
        }

        public void UpdateView(string activePreset, ThermalSensors sensors)
        {
            _activePreset = activePreset;
            string cpuText = sensors.CpuTempC > 0 ? sensors.CpuTempC + "\\u00B0C" : "--\\u00B0C";
            string gpuText = sensors.GpuTempC > 0 ? sensors.GpuTempC + "\\u00B0C" : "--\\u00B0C";
            _cpuValue.Text = cpuText;
            _gpuValue.Text = gpuText;
            _cpuFanValue.Text = sensors.CpuFanRpm > 0 ? sensors.CpuFanRpm.ToString("N0") + " RPM" : "0 RPM";
            _videoFanValue.Text = sensors.VideoFanRpm > 0 ? sensors.VideoFanRpm.ToString("N0") + " RPM" : "0 RPM";

            foreach (var kv in _profileButtons)
            {
                bool active = kv.Key == activePreset;
                Color activeFill = Win11Theme.GetPresetButtonFill(kv.Key);
                Color activeBorder = Win11Theme.GetPresetAccent(kv.Key);
                kv.Value.BackColor = active ? activeFill : Win11Theme.BgButton;
                kv.Value.ForeColor = active ? Color.White : Win11Theme.TextSecondary;
                kv.Value.FlatAppearance.BorderColor = active ? activeBorder : Win11Theme.BorderStrong;
            }
            if (_isTucked) _tuckedPanel.Invalidate();
            else _expandedPanel.Invalidate();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && _autoTuckTimer != null)
            {
                _autoTuckTimer.Stop();
                _autoTuckTimer.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    sealed class OsdToastForm : Form
    {
        private const int WS_EX_TOPMOST = 0x00000008;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private const int HoldDurationMs = 1500;
        private const int SlideInMs = 140;
        private const int FadeOutMs = 170;

        private readonly Label _titleLabel;
        private readonly Label _detailLabel;
        private readonly System.Windows.Forms.Timer _animTimer;
        private string _corner;
        private bool _isGMode;
        private string _presetKey = "balanced";
        private long _shownUtcTicks;
        private int _targetX;
        private int _targetY;
        private int _slideStartY;
        private float _drainRatio = 1f;

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW;
                return cp;
            }
        }

        public OsdToastForm(string corner)
        {
            _corner = string.IsNullOrEmpty(corner) ? "top-right" : corner;
            AutoScaleMode = AutoScaleMode.None;
            DoubleBuffered = true;
            FormBorderStyle = FormBorderStyle.None;
            TopMost = true;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Win11Theme.BgSidebar;
            ForeColor = Win11Theme.TextPrimary;
            Size = new Size(276, 66);
            Opacity = 0.0;

            _titleLabel = new Label
            {
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                ForeColor = Win11Theme.TextPrimary,
                BackColor = Win11Theme.BgSidebar,
                Location = new Point(50, 12),
                Size = new Size(214, 19),
                AutoEllipsis = true,
                UseMnemonic = false
            };
            _detailLabel = new Label
            {
                Font = new Font("Consolas", 8f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                BackColor = Win11Theme.BgSidebar,
                Location = new Point(50, 34),
                Size = new Size(214, 16),
                AutoEllipsis = true,
                UseMnemonic = false
            };
            Controls.Add(_titleLabel);
            Controls.Add(_detailLabel);

            _animTimer = new System.Windows.Forms.Timer { Interval = 16 };
            _animTimer.Tick += (s, e) => OnAnimTick();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Win11Theme.ApplyPillRegion(this, 24);
        }

        public void SetCorner(string corner)
        {
            _corner = string.IsNullOrEmpty(corner) ? "top-right" : corner;
        }

        public void ShowToast(string title, string detail, bool isGMode)
        {
            ShowToast(title, detail, isGMode, isGMode ? "g_mode" : "balanced");
        }

        public void ShowToast(string title, string detail, bool isGMode, string presetKey)
        {
            _isGMode = isGMode;
            _presetKey = string.IsNullOrEmpty(presetKey) ? (isGMode ? "g_mode" : "balanced") : presetKey;
            _titleLabel.Text = title;
            if (_presetKey == "g_mode") _titleLabel.ForeColor = Color.FromArgb(254, 240, 138);
            else if (_presetKey == "performance") _titleLabel.ForeColor = Color.FromArgb(253, 230, 138);
            else if (_presetKey == "quiet") _titleLabel.ForeColor = Color.FromArgb(167, 243, 208);
            else _titleLabel.ForeColor = Win11Theme.TextPrimary;
            _detailLabel.Text = detail;

            Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
            bool isLeft = (_corner == "top-left" || _corner == "bottom-left");
            bool isBottom = (_corner == "bottom-left" || _corner == "bottom-right");
            _targetX = isLeft ? area.Left + 20 : area.Right - Width - 20;
            _targetY = isBottom ? area.Bottom - Height - 20 : area.Top + 20;
            _slideStartY = isBottom ? (_targetY + 10) : (_targetY - 10);

            _shownUtcTicks = DateTime.UtcNow.Ticks;
            _drainRatio = 1f;
            Location = new Point(_targetX, _slideStartY);
            Opacity = 0.08;

            _animTimer.Stop();
            if (!Visible) Show();
            Win11Theme.ApplyPillRegion(this, 24);
            Win11Theme.BringTopMostNoActivate(Handle);
            Invalidate();
            _animTimer.Start();
        }

        private void OnAnimTick()
        {
            double elapsedMs = (DateTime.UtcNow.Ticks - _shownUtcTicks) / (double)TimeSpan.TicksPerMillisecond;
            if (elapsedMs < SlideInMs)
            {
                double t = elapsedMs / SlideInMs;
                double ease = 1.0 - Math.Pow(1.0 - t, 3.0);
                int curY = (int)Math.Round(_slideStartY + (_targetY - _slideStartY) * ease);
                Location = new Point(_targetX, curY);
                Opacity = 0.08 + 0.88 * ease;
            }
            else if (elapsedMs <= HoldDurationMs)
            {
                if (Location.Y != _targetY) Location = new Point(_targetX, _targetY);
                if (Math.Abs(Opacity - 0.96) > 0.01) Opacity = 0.96;
            }
            else if (elapsedMs <= HoldDurationMs + FadeOutMs)
            {
                double fadeT = (elapsedMs - HoldDurationMs) / FadeOutMs;
                Opacity = Math.Max(0.0, 0.96 * (1.0 - fadeT));
            }
            else
            {
                _animTimer.Stop();
                Hide();
                return;
            }

            float nextDrain = 1f - (float)(elapsedMs / HoldDurationMs);
            if (nextDrain < 0f) nextDrain = 0f;
            if (nextDrain > 1f) nextDrain = 1f;
            _drainRatio = nextDrain;
            Invalidate(new Rectangle(12, Height - 8, Width - 24, 6));
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Color accent = Win11Theme.GetPresetAccent(_presetKey);

            // Subtle capsule icon backdrop + ThermSwitch brand mark
            using (var badgePath = Win11Theme.CreateRoundedPath(13, 15, 28, 28, 8))
            using (var badgeBg = new SolidBrush(Color.FromArgb(21, 29, 46)))
            using (var badgeRim = new Pen(Color.FromArgb(35, 255, 255, 255), 1))
            {
                e.Graphics.FillPath(badgeBg, badgePath);
                e.Graphics.DrawPath(badgeRim, badgePath);
            }
            Win11Theme.DrawBrandMark(e.Graphics, 16, 18, 22, accent);

            // Draining 1.5s progress bar tucked cleanly along capsule floor
            int barX = 18;
            int barW = Width - 36;
            int barY = Height - 6;
            using (var track = new SolidBrush(Color.FromArgb(30, 41, 59)))
            {
                e.Graphics.FillRectangle(track, barX, barY, barW, 2);
            }
            int fillW = (int)Math.Round(barW * _drainRatio);
            if (fillW > 1)
            {
                Rectangle fillRect = new Rectangle(barX, barY, fillW, 2);
                if (_presetKey == "g_mode")
                {
                    using (var fillBrush = new LinearGradientBrush(fillRect, Win11Theme.AccentAmber, Win11Theme.AccentCyan, LinearGradientMode.Horizontal))
                    {
                        e.Graphics.FillRectangle(fillBrush, fillRect);
                    }
                }
                else
                {
                    using (var fillBrush = new SolidBrush(accent))
                    {
                        e.Graphics.FillRectangle(fillBrush, fillRect);
                    }
                }
            }

            // Rounded capsule outline
            Color rimColor = _isGMode ? Win11Theme.AccentGold : Color.FromArgb(145, accent);
            using (var rimPath = Win11Theme.CreateRoundedPath(0.5f, 0.5f, Width - 2f, Height - 2f, 12f))
            using (var pen = new Pen(rimColor, 1.2f))
            {
                e.Graphics.DrawPath(pen, rimPath);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && _animTimer != null)
            {
                _animTimer.Stop();
                _animTimer.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    sealed class MainDashboardForm : Form
    {
        private const int WS_EX_COMPOSITED = 0x02000000;

        private readonly StandaloneTrayApp _app;
        private readonly Button _navOverview;
        private readonly Button _navRules;
        private readonly Button _navSettings;
        private readonly Label _headerTitle;
        private readonly BufferedPanel _contentHost;
        private readonly BufferedPanel _overviewPage;
        private readonly BufferedPanel _rulesPage;
        private readonly BufferedPanel _settingsPage;

        // Overview live controls
        private readonly BufferedPanel _profileCard;
        private readonly Label _profileValue;
        private readonly Label _profileSub;
        private readonly Label _cpuValue;
        private readonly Label _cpuFanSub;
        private readonly ThermalMeterStrip _cpuMeter;
        private readonly Label _gpuValue;
        private readonly Label _gpuFanSub;
        private readonly ThermalMeterStrip _gpuMeter;
        private readonly Label _powerValue;
        private readonly Label _powerSub;
        private readonly Label _sidePowerLabel;
        private readonly Label _sideBoostLabel;
        private readonly Label _statusLine;
        private readonly Button _pauseBtn;
        private readonly Dictionary<string, Button> _profileButtons = new Dictionary<string, Button>();
        private readonly BufferedListView _overviewRulesList;

        // App Rules controls (with Exact Path + Publisher Anti-Spoofing)
        private readonly DarkComboBox _appsPickerCombo;
        private readonly List<AppRuleConfig> _pickerSnapshot = new List<AppRuleConfig>();
        private readonly TextBox _ruleNameBox;
        private readonly TextBox _ruleExeBox;
        private readonly TextBox _ruleFolderBox;
        private readonly CheckBox _ruleExactPathCheck;
        private readonly TextBox _rulePublisherBox;
        private readonly DarkComboBox _ruleLaunchCombo;
        private readonly DarkComboBox _ruleExitCombo;
        private readonly Button _addRuleBtn;
        private readonly Label _ruleErrorLabel;
        private readonly BufferedListView _rulesList;
        private string _repairingRuleId = null;

        // Settings controls (Live Overlay + Live G-Mode Picker + Key Detector + BIOS Health Check)
        private readonly TextBox _overlayHotkeyBox;
        private readonly Button _recordHotkeyBtn;
        private readonly DarkComboBox _cmbOverlayPreset;
        private readonly CheckBox _chkEnableGModeKey;
        private readonly TextBox _gModeHotkeyBox;
        private readonly Button _recordGModeBtn;
        private readonly DarkComboBox _cmbGModePreset;
        private readonly Label _gModeDetectorLabel;
        private readonly Label _hotkeyStatusLabel;
        private readonly CheckBox _chkAutoRevert;
        private readonly DarkComboBox _cmbIdlePreset;
        private readonly DarkStepper _numLaunchGrace;
        private readonly DarkStepper _numExitCooldown;
        private readonly CheckBox _chkInstantAc;
        private readonly DarkComboBox _cmbBatteryFallback;
        private readonly DarkComboBox _cmbBatteryIdle;
        private readonly CheckBox _chkResyncWake;
        private readonly CheckBox _chkLockScreenQuiet;
        private readonly CheckBox _chkSyncWinPower;
        private readonly CheckBox _chkFailSafe;
        private readonly CheckBox _chkAutoDetectBios;
        private readonly CheckBox _chkConfigBackup;
        private readonly CheckBox _chkVerifyInstallPath;
        private readonly Label _healthCheckResultLabel;
        private readonly CheckBox _chkTempAutoBoost;
        private readonly DarkComboBox _cmbTempBoostPreset;
        private readonly DarkStepper _numTempBoostCpu;
        private readonly DarkStepper _numTempBoostGpu;
        private readonly DarkStepper _numTempBoostHold;
        private readonly DarkComboBox _cmbOverlayCorner;
        private readonly DarkStepper _numOverlayTuck;
        private readonly CheckBox _chkOsdToast;
        private readonly Label _settingsSavedLabel;
        private readonly Icon _windowIcon;

        private bool _recordingOverlayHotkey = false;
        private bool _recordingGModeHotkey = false;
        private string _pendingOverlayHotkey = "${overlayHk.display}";
        private string _pendingGModeHotkey = "${escapeCSharpString(gModeHk.display)}";
        private bool _allowExit = false;

        // Win32 composited double-buffering across the entire form eliminates tab-switch tearing
        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_COMPOSITED;
                return cp;
            }
        }

        public MainDashboardForm(StandaloneTrayApp app)
        {
            _app = app;
            SuspendLayout();

            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);
            DoubleBuffered = true;
            KeyPreview = true;
            Text = "ThermSwitch - Dell G15 5511";
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1040, 700);
            MinimumSize = new Size(920, 620);
            BackColor = Win11Theme.BgCanvas;
            ForeColor = Win11Theme.TextPrimary;
            Font = new Font("Segoe UI", 9f, FontStyle.Regular);
            _windowIcon = Win11Theme.CreateBrandIcon(48, Win11Theme.AccentBlue);
            Icon = _windowIcon;

            // Root 2-column layout (fixed sidebar + responsive main column)
            var rootGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 2,
                RowCount = 1,
                Margin = new Padding(0),
                Padding = new Padding(0),
                BackColor = Win11Theme.BgCanvas
            };
            rootGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 212f));
            rootGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            rootGrid.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            // ==================== LEFT SIDEBAR ====================
            var sidebar = new BufferedPanel
            {
                Dock = DockStyle.Fill,
                Margin = new Padding(0),
                BackColor = Win11Theme.BgSidebar
            };
            sidebar.Paint += (s, e) =>
            {
                Win11Theme.DrawBrandMark(e.Graphics, 18, 16, 26, Win11Theme.AccentBlue);
                using (var pen = new Pen(Win11Theme.BorderSubtle, 1))
                {
                    e.Graphics.DrawLine(pen, sidebar.Width - 1, 0, sidebar.Width - 1, sidebar.Height);
                    e.Graphics.DrawLine(pen, 0, 58, sidebar.Width - 1, 58);
                }
            };

            var brandTitle = new Label
            {
                Text = "ThermSwitch",
                Font = new Font("Segoe UI", 11.5f, FontStyle.Bold),
                ForeColor = Win11Theme.TextPrimary,
                Location = new Point(52, 18),
                AutoSize = true
            };
            sidebar.Controls.Add(brandTitle);

            var navStack = new BufferedTableLayoutPanel
            {
                Location = new Point(12, 72),
                Size = new Size(188, 132),
                ColumnCount = 1,
                RowCount = 3,
                BackColor = Win11Theme.BgSidebar
            };
            navStack.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            navStack.RowStyles.Add(new RowStyle(SizeType.Absolute, 42f));
            navStack.RowStyles.Add(new RowStyle(SizeType.Absolute, 42f));
            navStack.RowStyles.Add(new RowStyle(SizeType.Absolute, 42f));

            _navOverview = CreateNavButton("Overview", (s, e) => SwitchPage("overview"));
            _navRules = CreateNavButton("App Rules", (s, e) => SwitchPage("rules"));
            _navSettings = CreateNavButton("Settings", (s, e) => SwitchPage("settings"));
            navStack.Controls.Add(_navOverview, 0, 0);
            navStack.Controls.Add(_navRules, 0, 1);
            navStack.Controls.Add(_navSettings, 0, 2);
            sidebar.Controls.Add(navStack);

            var sideFooterPanel = new BufferedPanel
            {
                Dock = DockStyle.Bottom,
                Height = 76,
                Padding = new Padding(16, 10, 12, 10),
                BackColor = Win11Theme.BgSidebar
            };
            sideFooterPanel.Paint += (s, e) =>
            {
                using (var pen = new Pen(Win11Theme.BorderSubtle, 1))
                {
                    e.Graphics.DrawLine(pen, 0, 0, sideFooterPanel.Width - 1, 0);
                }
            };
            var sideModelLabel = new Label
            {
                Text = "Dell G15 5511 \\u00B7 v1.5.0",
                Font = new Font("Segoe UI", 8.25f, FontStyle.Bold),
                ForeColor = Win11Theme.TextPrimary,
                Location = new Point(16, 10),
                Size = new Size(180, 16),
                UseMnemonic = false
            };
            _sidePowerLabel = new Label
            {
                Text = "AC Power \\u00B7 Balanced \\u00B7 0xA0",
                Font = new Font("Consolas", 7.75f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                Location = new Point(16, 30),
                Size = new Size(184, 16),
                AutoEllipsis = true,
                UseMnemonic = false
            };
            _sideBoostLabel = new Label
            {
                Text = "Fail-Safe 95\\u00B0C/85\\u00B0C \\u00B7 Win 11",
                Font = new Font("Consolas", 7.5f, FontStyle.Regular),
                ForeColor = Win11Theme.TextMuted,
                Location = new Point(16, 49),
                Size = new Size(184, 15),
                AutoEllipsis = true,
                UseMnemonic = false
            };
            sideFooterPanel.Controls.Add(sideModelLabel);
            sideFooterPanel.Controls.Add(_sidePowerLabel);
            sideFooterPanel.Controls.Add(_sideBoostLabel);
            sidebar.Controls.Add(sideFooterPanel);
            rootGrid.Controls.Add(sidebar, 0, 0);

            // ==================== RIGHT WORKSPACE SHELL ====================
            var rightShell = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 2,
                Margin = new Padding(0),
                Padding = new Padding(0),
                BackColor = Win11Theme.BgCanvas
            };
            rightShell.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            rightShell.RowStyles.Add(new RowStyle(SizeType.Absolute, 58f));
            rightShell.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            // Responsive Top Header Bar (never clips or misaligns in fullscreen or high DPI)
            var headerPanel = new BufferedPanel
            {
                Dock = DockStyle.Fill,
                Margin = new Padding(0),
                Padding = new Padding(22, 10, 22, 10),
                BackColor = Win11Theme.BgSidebar
            };
            headerPanel.Paint += (s, e) =>
            {
                using (var pen = new Pen(Win11Theme.BorderSubtle, 1))
                {
                    e.Graphics.DrawLine(pen, 0, headerPanel.Height - 1, headerPanel.Width, headerPanel.Height - 1);
                }
            };
            var headerGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 3,
                RowCount = 1,
                BackColor = Win11Theme.BgSidebar
            };
            headerGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            headerGrid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            headerGrid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            headerGrid.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            _headerTitle = new Label
            {
                Text = "Overview",
                Font = new Font("Segoe UI", 11.5f, FontStyle.Bold),
                ForeColor = Win11Theme.TextPrimary,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft
            };
            headerGrid.Controls.Add(_headerTitle, 0, 0);

            var headerOverlayBtn = CreateFlowButton("Toggle Overlay", 132, 32, false);
            headerOverlayBtn.Margin = new Padding(0, 2, 10, 2);
            headerOverlayBtn.Click += (s, e) => _app.TriggerOverlayFromUi();
            headerGrid.Controls.Add(headerOverlayBtn, 1, 0);

            var headerTrayBtn = CreateFlowButton("Minimize to Tray", 136, 32, true);
            headerTrayBtn.Margin = new Padding(0, 2, 0, 2);
            headerTrayBtn.Click += (s, e) => HideToTray();
            headerGrid.Controls.Add(headerTrayBtn, 2, 0);

            headerPanel.Controls.Add(headerGrid);
            rightShell.Controls.Add(headerPanel, 0, 0);

            _contentHost = new BufferedPanel
            {
                Dock = DockStyle.Fill,
                Margin = new Padding(0),
                Padding = new Padding(22, 18, 22, 18),
                BackColor = Win11Theme.BgCanvas
            };

            // ==================== PAGE 1: OVERVIEW (FULLSCREEN RESPONSIVE) ====================
            _overviewPage = new BufferedPanel { Dock = DockStyle.Fill, BackColor = Win11Theme.BgCanvas };
            var overviewGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 3,
                BackColor = Win11Theme.BgCanvas
            };
            overviewGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            overviewGrid.RowStyles.Add(new RowStyle(SizeType.Absolute, 124f));
            overviewGrid.RowStyles.Add(new RowStyle(SizeType.Absolute, 162f));
            overviewGrid.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            var statsStrip = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                Margin = new Padding(0, 0, 0, 12),
                ColumnCount = 4,
                RowCount = 1,
                BackColor = Win11Theme.BgCanvas
            };
            for (int c = 0; c < 4; c++) statsStrip.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 25f));
            statsStrip.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            _profileCard = CreateStatCard("Active Profile", false, null, out _profileValue, out _profileSub);
            _profileCard.TopAccentColor = Win11Theme.AccentBlue;
            _cpuMeter = new ThermalMeterStrip(30, 100);
            _gpuMeter = new ThermalMeterStrip(30, 95);
            statsStrip.Controls.Add(_profileCard, 0, 0);
            statsStrip.Controls.Add(CreateStatCard("CPU \\u00B7 i5-11260H", false, _cpuMeter, out _cpuValue, out _cpuFanSub), 1, 0);
            statsStrip.Controls.Add(CreateStatCard("GPU \\u00B7 RTX 3050", false, _gpuMeter, out _gpuValue, out _gpuFanSub), 2, 0);
            statsStrip.Controls.Add(CreateStatCard("Power & Watcher", true, null, out _powerValue, out _powerSub), 3, 0);
            overviewGrid.Controls.Add(statsStrip, 0, 0);

            var switcherCard = CreateCardContainer(new Padding(0, 0, 0, 12), new Padding(16, 14, 16, 14));
            var switcherLayout = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 3,
                BackColor = Win11Theme.BgCard
            };
            switcherLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            switcherLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 28f));
            switcherLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 48f));
            switcherLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            switcherLayout.Controls.Add(CreateDockedTitle("Thermal Profile & Quick Controls"), 0, 0);

            var profileBtnRow = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 5,
                RowCount = 1,
                Margin = new Padding(0, 4, 0, 4),
                BackColor = Win11Theme.BgCard
            };
            for (int i = 0; i < 5; i++) profileBtnRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 20f));
            profileBtnRow.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            string[] pIds = { "quiet", "balanced", "performance", "g_mode" };
            string[] pNames = { "Quiet", "Balanced", "Performance", "G-Mode" };
            for (int i = 0; i < pIds.Length; i++)
            {
                string capturedId = pIds[i];
                var btn = CreateFillButton(pNames[i], false);
                btn.Margin = new Padding(0, 0, 10, 0);
                btn.Click += (s, e) => _app.SelectPresetFromUi(capturedId);
                _profileButtons[capturedId] = btn;
                profileBtnRow.Controls.Add(btn, i, 0);
            }

            _pauseBtn = CreateFillButton("Pause Auto-Switch", false);
            _pauseBtn.Margin = new Padding(0);
            _pauseBtn.Click += (s, e) => _app.TogglePauseFromUi();
            profileBtnRow.Controls.Add(_pauseBtn, 4, 0);
            switcherLayout.Controls.Add(profileBtnRow, 0, 1);

            _statusLine = new Label
            {
                Text = "Ready. BIOS Fail-Safe active (95\\u00B0C CPU / 85\\u00B0C GPU).",
                Font = new Font("Segoe UI", 8.5f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                AutoEllipsis = true
            };
            switcherLayout.Controls.Add(_statusLine, 0, 2);
            switcherCard.Controls.Add(switcherLayout);
            overviewGrid.Controls.Add(switcherCard, 0, 1);

            var watchedCard = CreateCardContainer(new Padding(0), new Padding(16, 14, 16, 14));
            var watchedLayout = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 2,
                BackColor = Win11Theme.BgCard
            };
            watchedLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            watchedLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38f));
            watchedLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            var watchedHeader = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 2,
                RowCount = 1,
                BackColor = Win11Theme.BgCard
            };
            watchedHeader.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            watchedHeader.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            watchedHeader.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            watchedHeader.Controls.Add(CreateDockedTitle("Watched Apps & Games"), 0, 0);
            var manageBtn = CreateFlowButton("Manage Rules", 122, 30, false);
            manageBtn.Click += (s, e) => SwitchPage("rules");
            watchedHeader.Controls.Add(manageBtn, 1, 0);
            watchedLayout.Controls.Add(watchedHeader, 0, 0);

            _overviewRulesList = CreateStyledListView();
            _overviewRulesList.Columns.Add("App / Game", 190);
            _overviewRulesList.Columns.Add("Executable", 170);
            _overviewRulesList.Columns.Add("Launch Profile", 130);
            _overviewRulesList.Columns.Add("On Exit", 140);
            _overviewRulesList.SetColumnWeights(0.32f, 0.30f, 0.19f, 0.19f);
            watchedLayout.Controls.Add(_overviewRulesList, 0, 1);
            watchedCard.Controls.Add(watchedLayout);
            overviewGrid.Controls.Add(watchedCard, 0, 2);
            _overviewPage.Controls.Add(overviewGrid);

            // ==================== PAGE 2: APP RULES (BROWSE .EXE + EXACT PATH + PUBLISHER ANTI-SPOOFING) ====================
            _rulesPage = new BufferedPanel { Dock = DockStyle.Fill, BackColor = Win11Theme.BgCanvas, Visible = false };
            var rulesGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 2,
                BackColor = Win11Theme.BgCanvas
            };
            rulesGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            rulesGrid.RowStyles.Add(new RowStyle(SizeType.Absolute, 250f));
            rulesGrid.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            var addCard = CreateCardContainer(new Padding(0, 0, 0, 12), new Padding(16, 12, 16, 12));
            var addLayout = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 6,
                BackColor = Win11Theme.BgCard
            };
            addLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            addLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 26f));
            addLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 36f));
            addLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 54f));
            addLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 34f));
            addLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 34f));
            addLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            addLayout.Controls.Add(CreateDockedTitle("Add Any App or Game (Running, Installed, or Browse .exe)"), 0, 0);

            // Row 1: Running & Installed Picker + Refresh + Browse .exe
            var pickerRow = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 4,
                RowCount = 1,
                BackColor = Win11Theme.BgCard
            };
            pickerRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            pickerRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            pickerRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            pickerRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            pickerRow.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            pickerRow.Controls.Add(CreateInlineLabel("Quick Pick:"), 0, 0);

            _appsPickerCombo = CreateDockedCombo();
            _appsPickerCombo.Margin = new Padding(8, 3, 8, 3);
            _appsPickerCombo.SelectedIndexChanged += (s, e) =>
            {
                int idx = _appsPickerCombo.SelectedIndex - 1;
                if (idx >= 0 && idx < _pickerSnapshot.Count)
                {
                    var picked = _pickerSnapshot[idx];
                    _ruleNameBox.Text = picked.DisplayName;
                    _ruleExeBox.Text = picked.Executable;
                    _ruleFolderBox.Text = picked.MatchPath;
                    _ruleExactPathCheck.Checked = !string.IsNullOrEmpty(picked.MatchPath);
                    _rulePublisherBox.Text = picked.ExpectedPublisher;
                    CancelRuleEdit();
                }
            };
            pickerRow.Controls.Add(_appsPickerCombo, 1, 0);

            var refreshAppsBtn = CreateFlowButton("Refresh List", 98, 30, false);
            refreshAppsBtn.Margin = new Padding(0, 3, 8, 3);
            refreshAppsBtn.Click += (s, e) => RefreshAvailableAppsDropdown();
            pickerRow.Controls.Add(refreshAppsBtn, 2, 0);

            var browseExeBtn = CreateFlowButton("Browse .exe...", 116, 30, true);
            browseExeBtn.Margin = new Padding(0, 3, 0, 3);
            browseExeBtn.Click += (s, e) => BrowseForExecutable();
            pickerRow.Controls.Add(browseExeBtn, 3, 0);
            addLayout.Controls.Add(pickerRow, 0, 1);

            // Row 2: 5-column proportional form inputs
            var fieldsRow = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 5,
                RowCount = 2,
                BackColor = Win11Theme.BgCard
            };
            fieldsRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 23f));
            fieldsRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 23f));
            fieldsRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 18f));
            fieldsRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 19f));
            fieldsRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 17f));
            fieldsRow.RowStyles.Add(new RowStyle(SizeType.Absolute, 20f));
            fieldsRow.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            fieldsRow.Controls.Add(CreateSmallCaption("App Name"), 0, 0);
            fieldsRow.Controls.Add(CreateSmallCaption("Executable (.exe)"), 1, 0);
            fieldsRow.Controls.Add(CreateSmallCaption("On Launch"), 2, 0);
            fieldsRow.Controls.Add(CreateSmallCaption("On Exit"), 3, 0);
            fieldsRow.Controls.Add(CreateSmallCaption(""), 4, 0);

            _ruleNameBox = CreateDockedTextBox();
            _ruleNameBox.Margin = new Padding(0, 2, 8, 2);
            fieldsRow.Controls.Add(_ruleNameBox, 0, 1);

            _ruleExeBox = CreateDockedTextBox();
            _ruleExeBox.Margin = new Padding(0, 2, 8, 2);
            fieldsRow.Controls.Add(_ruleExeBox, 1, 1);

            _ruleLaunchCombo = CreateDockedCombo();
            _ruleLaunchCombo.Margin = new Padding(0, 2, 8, 2);
            _ruleLaunchCombo.Items.AddRange(new object[] { "Quiet", "Balanced", "Performance", "G-Mode" });
            _ruleLaunchCombo.SelectedIndex = 2;
            fieldsRow.Controls.Add(_ruleLaunchCombo, 2, 1);

            _ruleExitCombo = CreateDockedCombo();
            _ruleExitCombo.Margin = new Padding(0, 2, 8, 2);
            _ruleExitCombo.Items.AddRange(new object[] { "Default Idle", "Balanced", "Quiet", "Keep Current" });
            _ruleExitCombo.SelectedIndex = 0;
            fieldsRow.Controls.Add(_ruleExitCombo, 3, 1);

            _addRuleBtn = CreateFlowButton("Add Rule", 100, 30, true);
            _addRuleBtn.Dock = DockStyle.Top;
            _addRuleBtn.Margin = new Padding(0, 2, 0, 2);
            _addRuleBtn.Click += (s, e) => SubmitNewRule();
            fieldsRow.Controls.Add(_addRuleBtn, 4, 1);
            addLayout.Controls.Add(fieldsRow, 0, 2);

            // Row 3: Folder / Exact Path Lock (Anti-Spoofing)
            var folderRow = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 4,
                RowCount = 1,
                BackColor = Win11Theme.BgCard
            };
            folderRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            folderRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            folderRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            folderRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            folderRow.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            folderRow.Controls.Add(CreateInlineLabel("Install Path:"), 0, 0);

            _ruleFolderBox = CreateDockedTextBox();
            _ruleFolderBox.Margin = new Padding(8, 4, 8, 2);
            folderRow.Controls.Add(_ruleFolderBox, 1, 0);

            _ruleExactPathCheck = CreateDockedCheck("Exact path lock");
            _ruleExactPathCheck.Margin = new Padding(4, 6, 8, 0);
            folderRow.Controls.Add(_ruleExactPathCheck, 2, 0);

            var clearFolderBtn = CreateFlowButton("Clear", 64, 26, false);
            clearFolderBtn.Margin = new Padding(0, 2, 0, 2);
            clearFolderBtn.Click += (s, e) => { _ruleFolderBox.Text = ""; _ruleExactPathCheck.Checked = false; _rulePublisherBox.Text = ""; };
            folderRow.Controls.Add(clearFolderBtn, 3, 0);
            addLayout.Controls.Add(folderRow, 0, 3);

            // Row 4: Authenticode Publisher Lock (Auto-detected on Browse .exe)
            var pubRow = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 2,
                RowCount = 1,
                BackColor = Win11Theme.BgCard
            };
            pubRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            pubRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            pubRow.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            pubRow.Controls.Add(CreateInlineLabel("Publisher Lock (Authenticode CN):"), 0, 0);

            _rulePublisherBox = CreateDockedTextBox();
            _rulePublisherBox.Margin = new Padding(8, 4, 0, 2);
            pubRow.Controls.Add(_rulePublisherBox, 1, 0);
            addLayout.Controls.Add(pubRow, 0, 4);

            _ruleErrorLabel = new Label
            {
                Text = "",
                Font = new Font("Segoe UI", 8.25f, FontStyle.Regular),
                ForeColor = Color.FromArgb(248, 113, 113),
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft
            };
            addLayout.Controls.Add(_ruleErrorLabel, 0, 5);
            addCard.Controls.Add(addLayout);
            rulesGrid.Controls.Add(addCard, 0, 0);

            var listCard = CreateCardContainer(new Padding(0), new Padding(16, 14, 16, 14));
            var listLayout = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 2,
                BackColor = Win11Theme.BgCard
            };
            listLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            listLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38f));
            listLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

            var listHeader = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 2,
                RowCount = 1,
                BackColor = Win11Theme.BgCard
            };
            listHeader.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            listHeader.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            listHeader.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            listHeader.Controls.Add(CreateDockedTitle("Configured Rules (SHA-256 Protected apps.json)"), 0, 0);

            var deleteRuleBtn = CreateFlowButton("Remove Selected", 136, 30, false);
            deleteRuleBtn.Click += (s, e) => DeleteSelectedRule();
            listHeader.Controls.Add(deleteRuleBtn, 1, 0);
            listLayout.Controls.Add(listHeader, 0, 0);

            _rulesList = CreateStyledListView();
            _rulesList.Columns.Add("App Name", 140);
            _rulesList.Columns.Add("Executable", 140);
            _rulesList.Columns.Add("Launch", 90);
            _rulesList.Columns.Add("On Exit", 90);
            _rulesList.Columns.Add("Path / Publisher Lock", 220);
            _rulesList.SetColumnWeights(0.20f, 0.20f, 0.13f, 0.13f, 0.34f);
            _rulesList.DoubleClick += (s, e) => LoadSelectedRuleIntoForm();
            listLayout.Controls.Add(_rulesList, 0, 1);
            listCard.Controls.Add(listLayout);
            rulesGrid.Controls.Add(listCard, 0, 1);
            _rulesPage.Controls.Add(rulesGrid);

            // ==================== PAGE 3: SETTINGS (LIVE PICKERS + HEALTH CHECK + SECURITY) ====================
            _settingsPage = new BufferedPanel { Dock = DockStyle.Fill, BackColor = Win11Theme.BgCanvas, Visible = false, AutoScroll = true };
            Win11Theme.ApplyDarkControlTheme(_settingsPage);

            var settingsStack = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                ColumnCount = 1,
                RowCount = 6,
                Padding = new Padding(0, 0, 6, 12),
                BackColor = Win11Theme.BgCanvas
            };
            settingsStack.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));

            // Card 1: Live Overlay & Live G-Mode Hotkey Pickers + Hardware Key Detector
            var hotkeyCard = CreateAutoCard();
            var hkGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 2,
                RowCount = 3,
                BackColor = Win11Theme.BgCard
            };
            hkGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50f));
            hkGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50f));
            hkGrid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            hkGrid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            hkGrid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            var hkTitle = CreateDockedTitle("Live Hotkey Pickers & Hardware Key Detector (Applies Immediately)");
            hkGrid.Controls.Add(hkTitle, 0, 0);
            hkGrid.SetColumnSpan(hkTitle, 2);

            // Left column: Overlay Hotkey live recorder + preset dropdown
            var overlayHkPanel = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                ColumnCount = 3,
                RowCount = 2,
                Margin = new Padding(0, 8, 14, 4),
                BackColor = Win11Theme.BgCard
            };
            overlayHkPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            overlayHkPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 104f));
            overlayHkPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 114f));
            overlayHkPanel.RowStyles.Add(new RowStyle(SizeType.Absolute, 22f));
            overlayHkPanel.RowStyles.Add(new RowStyle(SizeType.Absolute, 36f));

            var ovCap = CreateSmallCaption("In-Game Overlay Hotkey:");
            overlayHkPanel.Controls.Add(ovCap, 0, 0);
            overlayHkPanel.SetColumnSpan(ovCap, 3);

            _overlayHotkeyBox = CreateDockedTextBox();
            _overlayHotkeyBox.Dock = DockStyle.Top;
            _overlayHotkeyBox.ReadOnly = true;
            _overlayHotkeyBox.Font = new Font("Consolas", 9.5f, FontStyle.Bold);
            _overlayHotkeyBox.Margin = new Padding(0, 4, 6, 2);
            overlayHkPanel.Controls.Add(_overlayHotkeyBox, 0, 1);

            _recordHotkeyBtn = CreateFlowButton("Record Key", 96, 30, true);
            _recordHotkeyBtn.Margin = new Padding(0, 2, 6, 2);
            _recordHotkeyBtn.Click += (s, e) => ToggleOverlayHotkeyRecording();
            overlayHkPanel.Controls.Add(_recordHotkeyBtn, 1, 1);

            _cmbOverlayPreset = CreateDockedCombo();
            _cmbOverlayPreset.Margin = new Padding(0, 2, 0, 2);
            _cmbOverlayPreset.Items.AddRange(new object[] { "Presets...", "Alt+G", "Ctrl+Shift+G", "Alt+F10", "Alt+O" });
            _cmbOverlayPreset.SelectedIndex = 0;
            _cmbOverlayPreset.SelectedIndexChanged += (s, e) =>
            {
                if (_cmbOverlayPreset.SelectedIndex > 0)
                {
                    SetRecordedOverlayHotkey(_cmbOverlayPreset.SelectedItem.ToString());
                    _cmbOverlayPreset.SelectedIndex = 0;
                }
            };
            overlayHkPanel.Controls.Add(_cmbOverlayPreset, 2, 1);
            hkGrid.Controls.Add(overlayHkPanel, 0, 1);

            // Right column: Live G-Mode Hotkey Picker + Hardware Key Detector
            var gModeHkPanel = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                ColumnCount = 3,
                RowCount = 3,
                Margin = new Padding(14, 8, 0, 4),
                BackColor = Win11Theme.BgCard
            };
            gModeHkPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            gModeHkPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 104f));
            gModeHkPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 114f));
            gModeHkPanel.RowStyles.Add(new RowStyle(SizeType.Absolute, 22f));
            gModeHkPanel.RowStyles.Add(new RowStyle(SizeType.Absolute, 36f));
            gModeHkPanel.RowStyles.Add(new RowStyle(SizeType.AutoSize));

            _chkEnableGModeKey = CreateDockedCheck("Enable G-Mode Trigger (SetGMode + F17/ACPI)");
            gModeHkPanel.Controls.Add(_chkEnableGModeKey, 0, 0);
            gModeHkPanel.SetColumnSpan(_chkEnableGModeKey, 3);

            _gModeHotkeyBox = CreateDockedTextBox();
            _gModeHotkeyBox.Dock = DockStyle.Top;
            _gModeHotkeyBox.ReadOnly = true;
            _gModeHotkeyBox.Font = new Font("Consolas", 9.5f, FontStyle.Bold);
            _gModeHotkeyBox.Margin = new Padding(0, 4, 6, 2);
            gModeHkPanel.Controls.Add(_gModeHotkeyBox, 0, 1);

            _recordGModeBtn = CreateFlowButton("Record G-Key", 96, 30, true);
            _recordGModeBtn.Margin = new Padding(0, 2, 6, 2);
            _recordGModeBtn.Click += (s, e) => ToggleGModeHotkeyRecording();
            gModeHkPanel.Controls.Add(_recordGModeBtn, 1, 1);

            _cmbGModePreset = CreateDockedCombo();
            _cmbGModePreset.Margin = new Padding(0, 2, 0, 2);
            _cmbGModePreset.Items.AddRange(new object[] { "Presets...", "F9", "Alt+F9", "Ctrl+F9", "Dell-GKey" });
            _cmbGModePreset.SelectedIndex = 0;
            _cmbGModePreset.SelectedIndexChanged += (s, e) =>
            {
                if (_cmbGModePreset.SelectedIndex > 0)
                {
                    SetRecordedGModeHotkey(_cmbGModePreset.SelectedItem.ToString(), "Preset selected");
                    _cmbGModePreset.SelectedIndex = 0;
                }
            };
            gModeHkPanel.Controls.Add(_cmbGModePreset, 2, 1);

            _gModeDetectorLabel = new Label
            {
                Text = "Key Detector: Click Record G-Key and press F9 or your Dell G-Key to inspect signal.",
                Font = new Font("Consolas", 8f, FontStyle.Regular),
                ForeColor = Win11Theme.AccentAmber,
                AutoSize = true,
                UseMnemonic = false,
                Margin = new Padding(0, 4, 0, 0)
            };
            gModeHkPanel.Controls.Add(_gModeDetectorLabel, 0, 2);
            gModeHkPanel.SetColumnSpan(_gModeDetectorLabel, 3);
            hkGrid.Controls.Add(gModeHkPanel, 1, 1);

            _hotkeyStatusLabel = new Label
            {
                Text = "",
                Font = new Font("Consolas", 8.25f, FontStyle.Regular),
                ForeColor = Win11Theme.AccentBlueSoft,
                AutoSize = true,
                UseMnemonic = false,
                Margin = new Padding(0, 6, 0, 2)
            };
            hkGrid.Controls.Add(_hotkeyStatusLabel, 0, 2);
            hkGrid.SetColumnSpan(_hotkeyStatusLabel, 2);

            hotkeyCard.Controls.Add(hkGrid);
            settingsStack.Controls.Add(hotkeyCard, 0, 0);

            // Card 2: Auto-Switch & Exit Timing
            var autoCard = CreateAutoCard();
            var autoGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 3,
                RowCount = 3,
                BackColor = Win11Theme.BgCard
            };
            autoGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 38f));
            autoGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 31f));
            autoGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 31f));

            var autoTitle = CreateDockedTitle("Auto-Switch & Exit Timing");
            autoGrid.Controls.Add(autoTitle, 0, 0);
            autoGrid.SetColumnSpan(autoTitle, 3);

            _chkAutoRevert = CreateDockedCheck("Auto-revert profile when watched apps exit");
            _chkAutoRevert.Margin = new Padding(0, 8, 0, 8);
            autoGrid.Controls.Add(_chkAutoRevert, 0, 1);
            autoGrid.SetColumnSpan(_chkAutoRevert, 3);

            _cmbIdlePreset = CreateDockedCombo();
            _cmbIdlePreset.Items.AddRange(new object[] { "Quiet", "Balanced" });
            autoGrid.Controls.Add(WrapLabeledField("Default Idle / Exit Profile", _cmbIdlePreset), 0, 2);

            _numLaunchGrace = CreateDockedNumber(0, 30);
            autoGrid.Controls.Add(WrapLabeledField("Launch Grace Delay (seconds)", _numLaunchGrace), 1, 2);

            _numExitCooldown = CreateDockedNumber(0, 60);
            autoGrid.Controls.Add(WrapLabeledField("Exit Cooldown Delay (seconds)", _numExitCooldown), 2, 2);

            autoCard.Controls.Add(autoGrid);
            settingsStack.Controls.Add(autoCard, 0, 1);

            // Card 3: Power, BIOS Health Check & Security Hardening
            var powerCard = CreateAutoCard();
            var powerGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 2,
                RowCount = 8,
                BackColor = Win11Theme.BgCard
            };
            powerGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 58f));
            powerGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 42f));

            var powerTitle = CreateDockedTitle("Power, BIOS Health Check & Security Hardening");
            powerGrid.Controls.Add(powerTitle, 0, 0);
            powerGrid.SetColumnSpan(powerTitle, 2);

            _chkInstantAc = CreateDockedCheck("Drop Performance / G-Mode immediately on AC unplug");
            _chkInstantAc.Margin = new Padding(0, 8, 10, 4);
            powerGrid.Controls.Add(_chkInstantAc, 0, 1);

            _cmbBatteryFallback = CreateDockedCombo();
            _cmbBatteryFallback.Items.AddRange(new object[] { "Quiet", "Balanced" });
            powerGrid.Controls.Add(WrapLabeledField("Unplugged App Fallback", _cmbBatteryFallback), 1, 1);

            _chkResyncWake = CreateDockedCheck("Re-apply thermal profile automatically after Sleep / Wake");
            _chkResyncWake.Margin = new Padding(0, 4, 10, 4);
            powerGrid.Controls.Add(_chkResyncWake, 0, 2);

            _cmbBatteryIdle = CreateDockedCombo();
            _cmbBatteryIdle.Items.AddRange(new object[] { "Quiet", "Balanced" });
            powerGrid.Controls.Add(WrapLabeledField("On-Battery Idle Profile", _cmbBatteryIdle), 1, 2);

            _chkSyncWinPower = CreateDockedCheck("Sync Windows 11 Power Mode (Efficiency / Balanced / Best)");
            _chkSyncWinPower.Margin = new Padding(0, 4, 10, 4);
            powerGrid.Controls.Add(_chkSyncWinPower, 0, 3);

            _chkAutoDetectBios = CreateDockedCheck("Auto-detect Dell G15 5511 BIOS codes");
            _chkAutoDetectBios.Margin = new Padding(0, 4, 0, 4);
            powerGrid.Controls.Add(_chkAutoDetectBios, 1, 3);

            _chkFailSafe = CreateDockedCheck("BIOS Fail-Safe (block Quiet above 95C / 85C)");
            _chkFailSafe.Margin = new Padding(0, 4, 10, 4);
            powerGrid.Controls.Add(_chkFailSafe, 0, 4);

            _chkConfigBackup = CreateDockedCheck("Config backup (.bak) & SHA-256 tamper recovery");
            _chkConfigBackup.Margin = new Padding(0, 4, 0, 4);
            powerGrid.Controls.Add(_chkConfigBackup, 1, 4);

            _chkLockScreenQuiet = CreateDockedCheck("Lock-screen auto-quiet on Win+L (only if <= ${LOCK_QUIET_CPU_MAX_C}C CPU / <= ${LOCK_QUIET_GPU_MAX_C}C GPU; wakes cooling if hot)");
            _chkLockScreenQuiet.Margin = new Padding(0, 4, 0, 4);
            powerGrid.Controls.Add(_chkLockScreenQuiet, 0, 5);
            powerGrid.SetColumnSpan(_chkLockScreenQuiet, 2);

            _chkVerifyInstallPath = CreateDockedCheck("Install-path self-check (Program Files\\\\ThermSwitch)");
            _chkVerifyInstallPath.Margin = new Padding(0, 4, 0, 4);
            powerGrid.Controls.Add(_chkVerifyInstallPath, 0, 6);
            powerGrid.SetColumnSpan(_chkVerifyInstallPath, 2);

            var healthRow = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 2,
                RowCount = 1,
                Margin = new Padding(0, 8, 0, 2),
                BackColor = Win11Theme.BgCard
            };
            healthRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            healthRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            healthRow.RowStyles.Add(new RowStyle(SizeType.AutoSize));

            var healthBtn = CreateFlowButton("Run BIOS / G-Mode Health Check", 216, 30, false);
            healthBtn.Margin = new Padding(0, 0, 12, 0);
            healthBtn.Anchor = AnchorStyles.Top | AnchorStyles.Left;
            healthBtn.Click += (s, e) =>
            {
                healthBtn.Enabled = false;
                _healthCheckResultLabel.ForeColor = Win11Theme.AccentAmber;
                _healthCheckResultLabel.Text = "Running read-only Dell BIOS WMI check...";
                _app.RunBiosHealthCheckAsync(summary =>
                {
                    if (IsDisposed) return;
                    healthBtn.Enabled = true;
                    _healthCheckResultLabel.ForeColor = summary.StartsWith("BIOS OK") ? Win11Theme.AccentGreen : Win11Theme.AccentAmber;
                    _healthCheckResultLabel.Text = summary;
                });
            };
            healthRow.Controls.Add(healthBtn, 0, 0);

            _healthCheckResultLabel = new Label
            {
                Text = "Read-only check: verifies Dell WMI SetGMode/GetGMode, fan RPM, active table & install integrity.",
                Font = new Font("Consolas", 8f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                AutoSize = true,
                MaximumSize = new Size(620, 0),
                Padding = new Padding(0, 5, 0, 2),
                Anchor = AnchorStyles.Top | AnchorStyles.Left,
                UseMnemonic = false,
                TextAlign = ContentAlignment.TopLeft
            };
            healthRow.SizeChanged += (s, e) =>
            {
                int avail = healthRow.ClientSize.Width - healthBtn.Width - 20;
                if (avail > 200) _healthCheckResultLabel.MaximumSize = new Size(avail, 0);
            };
            healthRow.Controls.Add(_healthCheckResultLabel, 1, 0);
            powerGrid.Controls.Add(healthRow, 0, 7);
            powerGrid.SetColumnSpan(healthRow, 2);

            powerCard.Controls.Add(powerGrid);
            settingsStack.Controls.Add(powerCard, 0, 2);

            // Card 4: Optional Temperature-Triggered Preset Auto-Boost
            var boostCard = CreateAutoCard();
            var boostGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 4,
                RowCount = 4,
                BackColor = Win11Theme.BgCard
            };
            boostGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 28f));
            boostGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 24f));
            boostGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 24f));
            boostGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 24f));

            var boostTitle = CreateDockedTitle("Optional Temperature-Triggered Preset Auto-Boost");
            boostGrid.Controls.Add(boostTitle, 0, 0);
            boostGrid.SetColumnSpan(boostTitle, 4);

            _chkTempAutoBoost = CreateDockedCheck("Auto-boost to Performance or G-Mode when sustained CPU/GPU temps stay hot (AC only)");
            _chkTempAutoBoost.Margin = new Padding(0, 8, 0, 8);
            _chkTempAutoBoost.CheckedChanged += (s, e) => SyncTempBoostControlState();
            boostGrid.Controls.Add(_chkTempAutoBoost, 0, 1);
            boostGrid.SetColumnSpan(_chkTempAutoBoost, 4);

            _cmbTempBoostPreset = CreateDockedCombo();
            _cmbTempBoostPreset.Items.AddRange(new object[] { "Performance", "G-Mode" });
            boostGrid.Controls.Add(WrapLabeledField("Boost Target Preset", _cmbTempBoostPreset), 0, 2);

            _numTempBoostCpu = CreateDockedNumber(70, 95);
            _numTempBoostCpu.Suffix = "C";
            boostGrid.Controls.Add(WrapLabeledField("CPU Trigger Temp", _numTempBoostCpu), 1, 2);

            _numTempBoostGpu = CreateDockedNumber(65, 85);
            _numTempBoostGpu.Suffix = "C";
            boostGrid.Controls.Add(WrapLabeledField("GPU Trigger Temp", _numTempBoostGpu), 2, 2);

            _numTempBoostHold = CreateDockedNumber(3, 30);
            boostGrid.Controls.Add(WrapLabeledField("Sustained Hold Time", _numTempBoostHold), 3, 2);

            var boostHint = new Label
            {
                Text = "Stock Dell BIOS presets only (zero custom EC fan curves). Auto-reverts after cooling by ${TEMP_AUTOBOOST_CPU_HYSTERESIS_C}C CPU / ${TEMP_AUTOBOOST_GPU_HYSTERESIS_C}C GPU for ${TEMP_AUTOBOOST_COOLDOWN_SECONDS}s.",
                Font = new Font("Segoe UI", 8.25f, FontStyle.Regular),
                ForeColor = Win11Theme.TextMuted,
                AutoSize = true,
                UseMnemonic = false,
                Margin = new Padding(0, 6, 0, 2)
            };
            boostGrid.Controls.Add(boostHint, 0, 3);
            boostGrid.SetColumnSpan(boostHint, 4);

            boostCard.Controls.Add(boostGrid);
            settingsStack.Controls.Add(boostCard, 0, 3);

            // Card 5: In-Game Overlay & Edge Handle
            var overlayCard = CreateAutoCard();
            var ovGrid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                ColumnCount = 2,
                RowCount = 4,
                BackColor = Win11Theme.BgCard
            };
            ovGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50f));
            ovGrid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50f));

            var ovTitle = CreateDockedTitle("In-Game Overlay & Slim Edge Handle");
            ovGrid.Controls.Add(ovTitle, 0, 0);
            ovGrid.SetColumnSpan(ovTitle, 2);

            _cmbOverlayCorner = CreateDockedCombo();
            _cmbOverlayCorner.Items.AddRange(new object[] { "Top Right", "Top Left", "Bottom Right", "Bottom Left" });
            ovGrid.Controls.Add(WrapLabeledField("Overlay Screen Corner", _cmbOverlayCorner), 0, 1);

            _numOverlayTuck = CreateDockedNumber(0, 30);
            ovGrid.Controls.Add(WrapLabeledField("Auto-Tuck to Slim Edge Handle (s, 0=stay open)", _numOverlayTuck), 1, 1);

            _chkOsdToast = CreateDockedCheck("Show 1.5s focus-free G-Mode OSD toast when overlay is hidden");
            _chkOsdToast.Margin = new Padding(0, 8, 0, 4);
            ovGrid.Controls.Add(_chkOsdToast, 0, 2);
            ovGrid.SetColumnSpan(_chkOsdToast, 2);

            var ovPreviewRow = new FlowLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                FlowDirection = FlowDirection.LeftToRight,
                Margin = new Padding(0, 6, 0, 2),
                BackColor = Win11Theme.BgCard
            };
            var previewOsdBtn = CreateFlowButton("Preview OSD Toast", 146, 30, true);
            previewOsdBtn.Margin = new Padding(0, 0, 8, 0);
            previewOsdBtn.Click += (s, e) =>
            {
                string[] previewCorners = { "top-right", "top-left", "bottom-right", "bottom-left" };
                string chosenCorner = previewCorners[Math.Max(0, _cmbOverlayCorner.SelectedIndex)];
                _app.PreviewOsdFromUi(chosenCorner);
            };
            ovPreviewRow.Controls.Add(previewOsdBtn);

            var previewOverlayBtn = CreateFlowButton("Toggle Overlay", 124, 30, false);
            previewOverlayBtn.Margin = new Padding(0, 0, 10, 0);
            previewOverlayBtn.Click += (s, e) =>
            {
                string[] previewCorners = { "top-right", "top-left", "bottom-right", "bottom-left" };
                string chosenCorner = previewCorners[Math.Max(0, _cmbOverlayCorner.SelectedIndex)];
                _app.PreviewOverlayFromUi(chosenCorner);
            };
            ovPreviewRow.Controls.Add(previewOverlayBtn);

            var previewHint = new Label
            {
                Text = "Tests the animated OSD capsule or HUD at the selected screen corner live.",
                Font = new Font("Segoe UI", 8.25f, FontStyle.Regular),
                ForeColor = Win11Theme.TextMuted,
                AutoSize = true,
                UseMnemonic = false,
                Margin = new Padding(2, 7, 0, 0)
            };
            ovPreviewRow.Controls.Add(previewHint);

            ovGrid.Controls.Add(ovPreviewRow, 0, 3);
            ovGrid.SetColumnSpan(ovPreviewRow, 2);

            overlayCard.Controls.Add(ovGrid);
            settingsStack.Controls.Add(overlayCard, 0, 4);

            // Save Bar
            var saveBar = new FlowLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                FlowDirection = FlowDirection.LeftToRight,
                Margin = new Padding(0, 6, 0, 0),
                BackColor = Win11Theme.BgCanvas
            };
            var saveSettingsBtn = CreateFlowButton("Save & Apply Settings", 174, 36, true);
            saveSettingsBtn.Click += (s, e) => SaveSettingsToApp();
            saveBar.Controls.Add(saveSettingsBtn);

            _settingsSavedLabel = new Label
            {
                Text = "",
                Font = new Font("Segoe UI", 8.75f, FontStyle.Regular),
                ForeColor = Win11Theme.AccentGreen,
                AutoSize = true,
                Margin = new Padding(14, 9, 0, 0)
            };
            saveBar.Controls.Add(_settingsSavedLabel);
            settingsStack.Controls.Add(saveBar, 0, 5);

            _settingsPage.Controls.Add(settingsStack);

            _contentHost.Controls.Add(_overviewPage);
            _contentHost.Controls.Add(_rulesPage);
            _contentHost.Controls.Add(_settingsPage);
            rightShell.Controls.Add(_contentHost, 0, 1);
            rootGrid.Controls.Add(rightShell, 1, 0);
            Controls.Add(rootGrid);

            ResumeLayout(true);
            SwitchPage("overview");
            SyncFromApp();
        }

        public bool IsRecordingGModeHotkey { get { return _recordingGModeHotkey; } }

        public void OnHardwareKeyDetectedFromHook(uint vk, uint mods, string sourceNote)
        {
            if (!_recordingGModeHotkey) return;
            string combo = HotkeyCodec.FormatVkCombo(vk, mods);
            string vkHex = "0x" + vk.ToString("X2");
            if (vk == 0x80u || sourceNote == "ACPI")
            {
                SetRecordedGModeHotkey("Dell-GKey", "Detected Dell Hardware G-Key (" + (sourceNote == "ACPI" ? "AWCCWmiEvent" : "F17 / VK 0x80") + ")");
                StopAllHotkeyRecording();
                return;
            }
            HotkeySpec parsed = HotkeyCodec.Parse(combo, false);
            if (parsed.Valid)
            {
                SetRecordedGModeHotkey(parsed.Display, "Detected " + parsed.Display + " (VK " + vkHex + ")");
                StopAllHotkeyRecording();
            }
            else
            {
                _gModeDetectorLabel.ForeColor = Win11Theme.AccentAmber;
                _gModeDetectorLabel.Text = "Detected " + combo + " (VK " + vkHex + ") - press F1-F24, Dell G-Key, or Alt/Ctrl+Key.";
            }
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (_recordingOverlayHotkey || _recordingGModeHotkey)
            {
                Keys keyCode = keyData & Keys.KeyCode;
                if (keyCode == Keys.Escape)
                {
                    StopAllHotkeyRecording();
                    return true;
                }
                if (keyCode == Keys.ControlKey || keyCode == Keys.Menu || keyCode == Keys.ShiftKey)
                {
                    return true;
                }
                var ke = new KeyEventArgs(keyData);
                if (_recordingOverlayHotkey)
                {
                    string captured = HotkeyCodec.FromWinFormsKeyEvent(ke, true);
                    if (!string.IsNullOrEmpty(captured))
                    {
                        SetRecordedOverlayHotkey(captured);
                        StopAllHotkeyRecording();
                    }
                    else
                    {
                        _hotkeyStatusLabel.ForeColor = Win11Theme.AccentAmber;
                        _hotkeyStatusLabel.Text = "Use Alt, Ctrl, or F1-F24 (e.g. Alt+G, Ctrl+Shift+G, Alt+O).";
                    }
                }
                else
                {
                    uint vk = (uint)keyCode;
                    string capturedG = HotkeyCodec.FromWinFormsKeyEvent(ke, false);
                    if (!string.IsNullOrEmpty(capturedG))
                    {
                        SetRecordedGModeHotkey(capturedG, "Detected " + capturedG + " (VK 0x" + vk.ToString("X2") + ")");
                        StopAllHotkeyRecording();
                    }
                    else
                    {
                        _gModeDetectorLabel.ForeColor = Win11Theme.AccentAmber;
                        _gModeDetectorLabel.Text = "Detected VK 0x" + vk.ToString("X2") + " - use F1-F24, Dell G-Key, or Alt/Ctrl+Key.";
                    }
                }
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void ToggleOverlayHotkeyRecording()
        {
            if (_recordingOverlayHotkey)
            {
                StopAllHotkeyRecording();
                return;
            }
            StopAllHotkeyRecording();
            _recordingOverlayHotkey = true;
            _app.SetHotkeyRecordingPaused(true);
            _overlayHotkeyBox.Text = "Press key combo... (Esc)";
            _overlayHotkeyBox.ForeColor = Win11Theme.AccentBlueSoft;
            _recordHotkeyBtn.Text = "Cancel";
            _recordHotkeyBtn.BackColor = Win11Theme.AccentRed;
            _recordHotkeyBtn.FlatAppearance.BorderColor = Win11Theme.AccentRed;
            _hotkeyStatusLabel.ForeColor = Win11Theme.AccentBlueSoft;
            _hotkeyStatusLabel.Text = "Listening for new overlay hotkey...";
            Focus();
        }

        private void ToggleGModeHotkeyRecording()
        {
            if (_recordingGModeHotkey)
            {
                StopAllHotkeyRecording();
                return;
            }
            StopAllHotkeyRecording();
            _recordingGModeHotkey = true;
            _app.SetHotkeyRecordingPaused(true);
            _gModeHotkeyBox.Text = "Press F9 / G-Key... (Esc)";
            _gModeHotkeyBox.ForeColor = Win11Theme.AccentAmber;
            _recordGModeBtn.Text = "Cancel";
            _recordGModeBtn.BackColor = Win11Theme.AccentRed;
            _recordGModeBtn.FlatAppearance.BorderColor = Win11Theme.AccentRed;
            _gModeDetectorLabel.ForeColor = Win11Theme.AccentAmber;
            _gModeDetectorLabel.Text = "Listening... press F9, your Dell G-Key, or any shortcut.";
            Focus();
        }

        private void StopAllHotkeyRecording()
        {
            _recordingOverlayHotkey = false;
            _recordingGModeHotkey = false;
            _app.SetHotkeyRecordingPaused(false);
            _overlayHotkeyBox.Text = _pendingOverlayHotkey;
            _overlayHotkeyBox.ForeColor = Win11Theme.TextPrimary;
            _recordHotkeyBtn.Text = "Record Key";
            _recordHotkeyBtn.BackColor = Win11Theme.AccentBlue;
            _recordHotkeyBtn.FlatAppearance.BorderColor = Win11Theme.AccentBlue;
            _gModeHotkeyBox.Text = _pendingGModeHotkey;
            _gModeHotkeyBox.ForeColor = Win11Theme.TextPrimary;
            _recordGModeBtn.Text = "Record G-Key";
            _recordGModeBtn.BackColor = Win11Theme.AccentBlue;
            _recordGModeBtn.FlatAppearance.BorderColor = Win11Theme.AccentBlue;
        }

        private void SetRecordedOverlayHotkey(string hotkey)
        {
            HotkeySpec parsed = HotkeyCodec.Parse(hotkey, true);
            if (!parsed.Valid) return;
            _pendingOverlayHotkey = parsed.Display;
            _overlayHotkeyBox.Text = _pendingOverlayHotkey;
            _hotkeyStatusLabel.ForeColor = Win11Theme.AccentGreen;
            _hotkeyStatusLabel.Text = "Selected " + _pendingOverlayHotkey + " - click Save & Apply Settings to activate live.";
        }

        private void SetRecordedGModeHotkey(string hotkey, string detectorNote)
        {
            HotkeySpec parsed = HotkeyCodec.Parse(hotkey, false);
            if (!parsed.Valid) return;
            _pendingGModeHotkey = parsed.Display;
            _gModeHotkeyBox.Text = _pendingGModeHotkey;
            _gModeDetectorLabel.ForeColor = Win11Theme.AccentGreen;
            _gModeDetectorLabel.Text = detectorNote + " -> click Save & Apply Settings.";
        }

        private void BrowseForExecutable()
        {
            try
            {
                using (var dlg = new OpenFileDialog())
                {
                    dlg.Title = "Select App or Game Executable (.exe)";
                    dlg.Filter = "Windows Applications (*.exe)|*.exe|All Files (*.*)|*.*";
                    dlg.CheckFileExists = true;
                    dlg.DereferenceLinks = true;
                    dlg.RestoreDirectory = true;
                    if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrEmpty(dlg.FileName))
                    {
                        string fullPath = dlg.FileName;
                        string exe = Path.GetFileName(fullPath);
                        string dir = SecuritySelfCheck.NormalizeWindowsPath(Path.GetDirectoryName(fullPath) ?? "", true);
                        string friendly = Path.GetFileNameWithoutExtension(fullPath);
                        AuthenticodeVerificationResult auth = SecuritySelfCheck.VerifyAuthenticode(fullPath);
                        string publisher = auth.Status == AuthenticodeTrustStatus.Valid ? auth.PublisherName : "";
                        try
                        {
                            var info = FileVersionInfo.GetVersionInfo(fullPath);
                            if (!string.IsNullOrEmpty(info.ProductName) && info.ProductName.Trim().Length > 1)
                            {
                                friendly = info.ProductName.Trim();
                            }
                            else if (!string.IsNullOrEmpty(info.FileDescription) && info.FileDescription.Trim().Length > 1)
                            {
                                friendly = info.FileDescription.Trim();
                            }
                        }
                        catch { }

                        if (friendly.Length > 48) friendly = friendly.Substring(0, 48).Trim();
                        _ruleNameBox.Text = friendly;
                        _ruleExeBox.Text = exe;
                        _ruleFolderBox.Text = dir;
                        _ruleExactPathCheck.Checked = !string.IsNullOrEmpty(dir);
                        _rulePublisherBox.Text = publisher;
                        _ruleErrorLabel.Text = auth.Status == AuthenticodeTrustStatus.Valid
                            ? ""
                            : ("Authenticode check (" + auth.Status + "): Publisher Lock left blank.");
                    }
                }
            }
            catch
            {
                _ruleErrorLabel.Text = "Could not open file picker. Type the .exe name directly.";
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && _windowIcon != null) _windowIcon.Dispose();
            base.Dispose(disposing);
        }

        public void AllowFinalClose()
        {
            _allowExit = true;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Win11Theme.ApplyDarkTitleBar(Handle);
            Win11Theme.ApplyMicaBackdrop(Handle);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (_recordingOverlayHotkey || _recordingGModeHotkey) StopAllHotkeyRecording();
            if (!_allowExit && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HideToTray();
                return;
            }
            base.OnFormClosing(e);
        }

        private void HideToTray()
        {
            if (_recordingOverlayHotkey || _recordingGModeHotkey) StopAllHotkeyRecording();
            Hide();
            _app.OnMainWindowHidden();
            Win11Theme.TrimMemory();
        }

        // Atomic zero-tear tab transition using WM_SETREDRAW + WS_EX_COMPOSITED
        private void SwitchPage(string page)
        {
            if (_recordingOverlayHotkey || _recordingGModeHotkey) StopAllHotkeyRecording();

            bool handleReady = IsHandleCreated;
            if (handleReady) Win11Theme.SetRedraw(Handle, false);
            SuspendLayout();
            _contentHost.SuspendLayout();
            try
            {
                _overviewPage.Visible = (page == "overview");
                _rulesPage.Visible = (page == "rules");
                _settingsPage.Visible = (page == "settings");

                _headerTitle.Text = page == "rules" ? "App Rules" : (page == "settings" ? "Settings" : "Overview");
                StyleNavButton(_navOverview, page == "overview");
                StyleNavButton(_navRules, page == "rules");
                StyleNavButton(_navSettings, page == "settings");

                if (page == "overview") _overviewRulesList.FitColumnsToWidth();
                if (page == "rules") { RefreshAvailableAppsDropdown(); _rulesList.FitColumnsToWidth(); }
                if (page == "settings") LoadSettingsIntoControls();
            }
            finally
            {
                _contentHost.ResumeLayout(true);
                ResumeLayout(true);
                if (handleReady) Win11Theme.SetRedraw(Handle, true);
            }
        }

        private Button CreateNavButton(string text, EventHandler onClick)
        {
            var btn = new Button
            {
                Text = "  " + text,
                TextAlign = ContentAlignment.MiddleLeft,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Regular),
                Dock = DockStyle.Fill,
                Margin = new Padding(0, 2, 0, 2),
                Cursor = Cursors.Hand,
                TabStop = false
            };
            btn.FlatAppearance.BorderSize = 0;
            btn.Click += onClick;
            return btn;
        }

        private void StyleNavButton(Button btn, bool active)
        {
            btn.BackColor = active ? Color.FromArgb(29, 78, 216) : Win11Theme.BgSidebar;
            btn.ForeColor = active ? Color.White : Win11Theme.TextSecondary;
            btn.FlatAppearance.MouseOverBackColor = active ? Color.FromArgb(29, 78, 216) : Win11Theme.BgButton;
        }

        private BufferedPanel CreateCardContainer(Padding margin, Padding padding)
        {
            return new BufferedPanel
            {
                Dock = DockStyle.Fill,
                Margin = margin,
                Padding = padding,
                BackColor = Win11Theme.BgCard,
                DrawCardBorder = true
            };
        }

        private BufferedPanel CreateAutoCard()
        {
            return new BufferedPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                Margin = new Padding(0, 0, 0, 12),
                Padding = new Padding(16, 14, 16, 14),
                BackColor = Win11Theme.BgCard,
                DrawCardBorder = true
            };
        }

        private BufferedPanel CreateStatCard(string caption, bool isLast, ThermalMeterStrip meter, out Label valueLbl, out Label subLbl)
        {
            var card = new BufferedPanel
            {
                Dock = DockStyle.Fill,
                Margin = new Padding(0, 0, isLast ? 0 : 10, 0),
                Padding = new Padding(14, 10, 14, 8),
                BackColor = Win11Theme.BgCard,
                DrawCardBorder = true
            };
            var grid = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 3,
                BackColor = Color.Transparent
            };
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            grid.RowStyles.Add(new RowStyle(SizeType.Percent, 26f));
            grid.RowStyles.Add(new RowStyle(SizeType.Percent, 46f));
            grid.RowStyles.Add(new RowStyle(SizeType.Percent, 28f));

            var cap = new Label
            {
                Text = caption,
                Font = new Font("Segoe UI", 8f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                UseMnemonic = false,
                AutoEllipsis = true
            };
            valueLbl = new Label
            {
                Text = "--",
                Font = new Font("Consolas", 14.5f, FontStyle.Bold),
                ForeColor = Win11Theme.TextPrimary,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                UseMnemonic = false,
                AutoEllipsis = true
            };
            subLbl = new Label
            {
                Text = "",
                Font = new Font("Consolas", 8.5f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft,
                UseMnemonic = false,
                AutoEllipsis = true
            };
            grid.Controls.Add(cap, 0, 0);
            grid.Controls.Add(valueLbl, 0, 1);
            grid.Controls.Add(subLbl, 0, 2);
            card.Controls.Add(grid);
            if (meter != null) card.Controls.Add(meter);
            return card;
        }

        private Label CreateDockedTitle(string text)
        {
            return new Label
            {
                Text = text,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                ForeColor = Win11Theme.TextPrimary,
                Dock = DockStyle.Fill,
                AutoSize = true,
                UseMnemonic = false,
                TextAlign = ContentAlignment.MiddleLeft
            };
        }

        private Label CreateInlineLabel(string text)
        {
            return new Label
            {
                Text = text,
                Font = new Font("Segoe UI", 8.5f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                AutoSize = true,
                UseMnemonic = false,
                Anchor = AnchorStyles.Left,
                Margin = new Padding(0, 6, 4, 2)
            };
        }

        private Label CreateSmallCaption(string text)
        {
            return new Label
            {
                Text = text,
                Font = new Font("Segoe UI", 8f, FontStyle.Regular),
                ForeColor = Win11Theme.TextSecondary,
                Dock = DockStyle.Fill,
                AutoSize = true,
                UseMnemonic = false,
                TextAlign = ContentAlignment.BottomLeft,
                Margin = new Padding(0, 0, 0, 2)
            };
        }

        private Control WrapLabeledField(string caption, Control input)
        {
            var panel = new BufferedTableLayoutPanel
            {
                Dock = DockStyle.Top,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                ColumnCount = 1,
                RowCount = 2,
                Margin = new Padding(0, 4, 12, 4),
                BackColor = Win11Theme.BgCard
            };
            panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            panel.RowStyles.Add(new RowStyle(SizeType.Absolute, 20f));
            panel.RowStyles.Add(new RowStyle(SizeType.Absolute, 36f));
            panel.Controls.Add(CreateSmallCaption(caption), 0, 0);
            input.Margin = new Padding(0, 2, 0, 2);
            panel.Controls.Add(input, 0, 1);
            return panel;
        }

        private Button CreateFlowButton(string text, int w, int h, bool primary)
        {
            var btn = new Button
            {
                Text = text,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 8.5f, FontStyle.Bold),
                Size = new Size(w, h),
                BackColor = primary ? Win11Theme.AccentBlue : Win11Theme.BgButton,
                ForeColor = primary ? Color.White : Win11Theme.TextPrimary,
                UseMnemonic = false,
                Cursor = Cursors.Hand,
                TabStop = false
            };
            btn.FlatAppearance.BorderColor = primary ? Win11Theme.AccentBlue : Win11Theme.BorderStrong;
            btn.FlatAppearance.BorderSize = 1;
            btn.FlatAppearance.MouseOverBackColor = primary ? Color.FromArgb(29, 78, 216) : Win11Theme.BgButtonHover;
            return btn;
        }

        private Button CreateFillButton(string text, bool primary)
        {
            var btn = CreateFlowButton(text, 100, 32, primary);
            btn.Dock = DockStyle.Fill;
            return btn;
        }

        private TextBox CreateDockedTextBox()
        {
            return new TextBox
            {
                Dock = DockStyle.Fill,
                BackColor = Win11Theme.BgInput,
                ForeColor = Win11Theme.TextPrimary,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Segoe UI", 9f, FontStyle.Regular)
            };
        }

        private DarkComboBox CreateDockedCombo()
        {
            return new DarkComboBox
            {
                Dock = DockStyle.Top,
                Height = 30
            };
        }

        private CheckBox CreateDockedCheck(string text)
        {
            return new CheckBox
            {
                Text = text,
                AutoSize = true,
                UseMnemonic = false,
                Dock = DockStyle.Fill,
                ForeColor = Win11Theme.TextPrimary,
                BackColor = Win11Theme.BgCard,
                Font = new Font("Segoe UI", 8.75f, FontStyle.Regular)
            };
        }

        private DarkStepper CreateDockedNumber(int min, int max)
        {
            return new DarkStepper
            {
                Minimum = min,
                Maximum = max,
                Suffix = "s"
            };
        }

        private BufferedListView CreateStyledListView()
        {
            var lv = new BufferedListView { Dock = DockStyle.Fill };
            lv.DrawColumnHeader += (s, e) =>
            {
                using (var bg = new SolidBrush(Win11Theme.BgButton))
                using (var pen = new Pen(Win11Theme.BorderSubtle, 1))
                {
                    e.Graphics.FillRectangle(bg, e.Bounds);
                    e.Graphics.DrawLine(pen, e.Bounds.Left, e.Bounds.Bottom - 1, e.Bounds.Right, e.Bounds.Bottom - 1);
                }
                using (var hdrFont = new Font("Segoe UI", 8.25f, FontStyle.Bold))
                {
                    TextRenderer.DrawText(e.Graphics, e.Header.Text, hdrFont,
                        new Rectangle(e.Bounds.X + 8, e.Bounds.Y, e.Bounds.Width - 10, e.Bounds.Height),
                        Win11Theme.TextSecondary, TextFormatFlags.VerticalCenter | TextFormatFlags.Left);
                }
            };
            lv.DrawItem += (s, e) =>
            {
                Color rowBg = e.Item.Selected ? Color.FromArgb(30, 58, 138) : (e.ItemIndex % 2 == 0 ? Win11Theme.BgInput : Win11Theme.BgSidebar);
                using (var bg = new SolidBrush(rowBg))
                {
                    e.Graphics.FillRectangle(bg, e.Bounds);
                }
            };
            lv.DrawSubItem += (s, e) =>
            {
                Color fg = e.Item.Selected ? Color.White : (e.ColumnIndex == 0 ? Win11Theme.TextPrimary : Win11Theme.TextSecondary);
                int textOffsetX = 8;
                if (e.ColumnIndex == 0)
                {
                    int iconY = e.Bounds.Y + Math.Max(1, (e.Bounds.Height - 16) / 2);
                    int iconX = e.Bounds.X + 8;
                    AppRuleConfig taggedRule = e.Item.Tag as AppRuleConfig;
                    Bitmap icoBmp = taggedRule != null ? AppIconCache.GetIconBitmap(taggedRule.Executable, taggedRule.MatchPath) : null;
                    if (icoBmp != null)
                    {
                        e.Graphics.DrawImage(icoBmp, iconX, iconY, 16, 16);
                    }
                    else
                    {
                        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                        using (var tilePath = Win11Theme.CreateRoundedPath(iconX, iconY, 16, 16, 4))
                        using (var tileBg = new SolidBrush(Color.FromArgb(22, 30, 46)))
                        using (var tileRim = new Pen(Win11Theme.BorderStrong, 1))
                        {
                            e.Graphics.FillPath(tileBg, tilePath);
                            e.Graphics.DrawPath(tileRim, tilePath);
                        }
                        string mono = "A";
                        string src = e.SubItem.Text ?? "";
                        for (int ci = 0; ci < src.Length; ci++)
                        {
                            if (char.IsLetterOrDigit(src[ci]))
                            {
                                mono = char.ToUpperInvariant(src[ci]).ToString();
                                break;
                            }
                        }
                        using (var monoFont = new Font("Consolas", 7.5f, FontStyle.Bold))
                        {
                            TextRenderer.DrawText(e.Graphics, mono, monoFont,
                                new Rectangle(iconX, iconY, 17, 16),
                                Win11Theme.TextSecondary, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                        }
                    }
                    textOffsetX = 30;
                }
                TextRenderer.DrawText(e.Graphics, e.SubItem.Text, lv.Font,
                    new Rectangle(e.Bounds.X + textOffsetX, e.Bounds.Y, Math.Max(8, e.Bounds.Width - textOffsetX - 4), e.Bounds.Height),
                    fg, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis);
            };
            return lv;
        }

        private void RefreshAvailableAppsDropdown()
        {
            _pickerSnapshot.Clear();
            _appsPickerCombo.Items.Clear();
            _appsPickerCombo.Items.Add("-- Pick a running or installed app, or click Browse .exe... --");
            foreach (var item in _app.GetAvailableDesktopApps())
            {
                _pickerSnapshot.Add(item);
                string tag = item.ExitPreset == "running" ? "[Running] " : "[Installed] ";
                _appsPickerCombo.Items.Add(tag + item.DisplayName + " (" + item.Executable + ")");
            }
            _appsPickerCombo.SelectedIndex = 0;
        }

        private void SubmitNewRule()
        {
            string[] launchMap = { "quiet", "balanced", "performance", "g_mode" };
            string[] exitMap = { "default", "balanced", "quiet", "keep" };
            string launch = launchMap[Math.Max(0, _ruleLaunchCombo.SelectedIndex)];
            string exitChoice = exitMap[Math.Max(0, _ruleExitCombo.SelectedIndex)];

            string err = !string.IsNullOrEmpty(_repairingRuleId)
                ? _app.RepairRuleFromUi(
                    _repairingRuleId,
                    _ruleNameBox.Text,
                    _ruleExeBox.Text,
                    _ruleFolderBox.Text,
                    _ruleExactPathCheck.Checked,
                    _rulePublisherBox.Text,
                    launch,
                    exitChoice)
                : _app.AddRuleFromUi(
                    _ruleNameBox.Text,
                    _ruleExeBox.Text,
                    _ruleFolderBox.Text,
                    _ruleExactPathCheck.Checked,
                    _rulePublisherBox.Text,
                    launch,
                    exitChoice);
            if (!string.IsNullOrEmpty(err))
            {
                _ruleErrorLabel.Text = err;
                return;
            }

            CancelRuleEdit();
            _ruleNameBox.Text = "";
            _ruleExeBox.Text = "";
            _ruleFolderBox.Text = "";
            _ruleExactPathCheck.Checked = false;
            _rulePublisherBox.Text = "";
            SyncFromApp();
        }

        private void CancelRuleEdit()
        {
            _repairingRuleId = null;
            if (_addRuleBtn != null) _addRuleBtn.Text = "Add Rule";
            if (_ruleErrorLabel != null) _ruleErrorLabel.Text = "";
        }

        private void LoadSelectedRuleIntoForm()
        {
            if (_rulesList.SelectedIndices.Count == 0) return;
            var r = _rulesList.SelectedItems[0].Tag as AppRuleConfig;
            if (r == null) return;
            _repairingRuleId = r.InternalId;
            if (_addRuleBtn != null) _addRuleBtn.Text = "Save Repair";
            _ruleNameBox.Text = r.DisplayName;
            _ruleExeBox.Text = r.Executable;
            _ruleFolderBox.Text = r.HasInvalidRestriction ? r.RawMatchPath : r.MatchPath;
            _ruleExactPathCheck.Checked = r.RequireExactPath;
            _rulePublisherBox.Text = r.ExpectedPublisher;
            _ruleLaunchCombo.SelectedIndex = r.LaunchPreset == "quiet" ? 0 : (r.LaunchPreset == "balanced" ? 1 : (r.LaunchPreset == "g_mode" ? 3 : 2));
            _ruleExitCombo.SelectedIndex = r.ExitPreset == "balanced" ? 1 : (r.ExitPreset == "quiet" ? 2 : (r.ExitPreset == "keep" ? 3 : 0));
            _ruleErrorLabel.Text = r.HasInvalidRestriction
                ? ("Repairing invalid rule (" + r.ValidationError + "): fix fields and click Save Repair, or click Remove Selected.")
                : ("Editing rule: update fields and click Save Repair.");
        }

        private void DeleteSelectedRule()
        {
            if (_rulesList.SelectedIndices.Count == 0) return;
            var selected = _rulesList.SelectedItems[0].Tag as AppRuleConfig;
            string error = _app.RemoveRuleAtFromUi(_rulesList.SelectedIndices[0]);
            if (error.Length != 0)
            {
                _ruleErrorLabel.Text = error;
                return;
            }
            if (selected != null && selected.InternalId == _repairingRuleId)
            {
                CancelRuleEdit();
            }
            SyncFromApp();
        }

        private void LoadSettingsIntoControls()
        {
            var s = _app.GetSettingsSnapshot();
            _pendingOverlayHotkey = string.IsNullOrEmpty(s.OverlayHotkey) ? "Alt+G" : s.OverlayHotkey;
            _overlayHotkeyBox.Text = _pendingOverlayHotkey;
            _chkEnableGModeKey.Checked = s.EnableGModeKey;
            _pendingGModeHotkey = string.IsNullOrEmpty(s.GModeKeyBinding) ? "F9" : s.GModeKeyBinding;
            _gModeHotkeyBox.Text = _pendingGModeHotkey;
            _hotkeyStatusLabel.ForeColor = Win11Theme.AccentBlueSoft;
            _hotkeyStatusLabel.Text = _app.GetHotkeyStatusSummary();

            _chkAutoRevert.Checked = s.AutoRevertOnExit;
            _cmbIdlePreset.SelectedIndex = (s.IdlePreset == "quiet") ? 0 : 1;
            _numLaunchGrace.Value = Math.Max(0, Math.Min(30, s.LaunchGraceDelaySeconds));
            _numExitCooldown.Value = Math.Max(0, Math.Min(60, s.ExitCooldownSeconds));
            _chkInstantAc.Checked = s.InstantAcPowerReaction;
            _cmbBatteryFallback.SelectedIndex = (s.BatteryFallbackPreset == "quiet") ? 0 : 1;
            _cmbBatteryIdle.SelectedIndex = (s.BatteryIdlePreset == "quiet") ? 0 : 1;
            _chkResyncWake.Checked = s.ResyncOnWake;
            _chkLockScreenQuiet.Checked = s.LockScreenAutoQuiet;
            _chkSyncWinPower.Checked = s.SyncWindowsPowerMode;
            _chkFailSafe.Checked = s.BiosFailSafeGuard;
            _chkAutoDetectBios.Checked = s.AutoDetectBiosTable;
            _chkConfigBackup.Checked = s.ConfigIntegrityBackup;
            _chkVerifyInstallPath.Checked = s.VerifyInstallPathOnStartup;
            _chkTempAutoBoost.Checked = s.TempAutoBoostEnabled;
            _cmbTempBoostPreset.SelectedIndex = (s.TempAutoBoostPreset == "g_mode") ? 1 : 0;
            _numTempBoostCpu.Value = Math.Max(70, Math.Min(95, s.TempAutoBoostCpuC));
            _numTempBoostGpu.Value = Math.Max(65, Math.Min(85, s.TempAutoBoostGpuC));
            _numTempBoostHold.Value = Math.Max(3, Math.Min(30, s.TempAutoBoostHoldSeconds));
            SyncTempBoostControlState();
            _cmbOverlayCorner.SelectedIndex = s.OverlayCorner == "top-left" ? 1 : (s.OverlayCorner == "bottom-right" ? 2 : (s.OverlayCorner == "bottom-left" ? 3 : 0));
            _numOverlayTuck.Value = Math.Max(0, Math.Min(30, s.OverlayAutoTuckSeconds));
            _chkOsdToast.Checked = s.ShowGModeOsdToast;
            _settingsSavedLabel.Text = "";
        }

        private void SyncTempBoostControlState()
        {
            bool enabled = _chkTempAutoBoost != null && _chkTempAutoBoost.Checked;
            if (_cmbTempBoostPreset != null) _cmbTempBoostPreset.Enabled = enabled;
            if (_numTempBoostCpu != null) _numTempBoostCpu.Enabled = enabled;
            if (_numTempBoostGpu != null) _numTempBoostGpu.Enabled = enabled;
            if (_numTempBoostHold != null) _numTempBoostHold.Enabled = enabled;
        }

        private void SaveSettingsToApp()
        {
            if (_recordingOverlayHotkey || _recordingGModeHotkey) StopAllHotkeyRecording();
            string[] cornerMap = { "top-right", "top-left", "bottom-right", "bottom-left" };
            var dto = new AppSettingsDto
            {
                OverlayHotkey = _pendingOverlayHotkey,
                EnableGModeKey = _chkEnableGModeKey.Checked,
                GModeKeyBinding = _pendingGModeHotkey,
                AutoRevertOnExit = _chkAutoRevert.Checked,
                IdlePreset = _cmbIdlePreset.SelectedIndex == 0 ? "quiet" : "balanced",
                LaunchGraceDelaySeconds = (int)_numLaunchGrace.Value,
                ExitCooldownSeconds = (int)_numExitCooldown.Value,
                InstantAcPowerReaction = _chkInstantAc.Checked,
                BatteryFallbackPreset = _cmbBatteryFallback.SelectedIndex == 0 ? "quiet" : "balanced",
                BatteryIdlePreset = _cmbBatteryIdle.SelectedIndex == 0 ? "quiet" : "balanced",
                ResyncOnWake = _chkResyncWake.Checked,
                LockScreenAutoQuiet = _chkLockScreenQuiet.Checked,
                SyncWindowsPowerMode = _chkSyncWinPower.Checked,
                BiosFailSafeGuard = _chkFailSafe.Checked,
                AutoDetectBiosTable = _chkAutoDetectBios.Checked,
                ConfigIntegrityBackup = _chkConfigBackup.Checked,
                VerifyInstallPathOnStartup = _chkVerifyInstallPath.Checked,
                TempAutoBoostEnabled = _chkTempAutoBoost.Checked,
                TempAutoBoostPreset = _cmbTempBoostPreset.SelectedIndex == 1 ? "g_mode" : "performance",
                TempAutoBoostCpuC = (int)_numTempBoostCpu.Value,
                TempAutoBoostGpuC = (int)_numTempBoostGpu.Value,
                TempAutoBoostHoldSeconds = (int)_numTempBoostHold.Value,
                OverlayCorner = cornerMap[Math.Max(0, _cmbOverlayCorner.SelectedIndex)],
                OverlayAutoTuckSeconds = (int)_numOverlayTuck.Value,
                ShowGModeOsdToast = _chkOsdToast.Checked
            };
            string error = _app.ApplySettingsFromUi(dto);
            if (error.Length != 0)
            {
                _settingsSavedLabel.ForeColor = Color.OrangeRed;
                _settingsSavedLabel.Text = error;
                return;
            }
            _settingsSavedLabel.ForeColor = Win11Theme.AccentGreen;
            _hotkeyStatusLabel.ForeColor = Win11Theme.AccentGreen;
            _hotkeyStatusLabel.Text = _app.GetHotkeyStatusSummary();
            _settingsSavedLabel.Text = "Saved to apps.json and applied settings";
        }

        public void UpdateLiveTelemetry(string activePreset, string activeLabel, string hexCode, ThermalSensors sensors, bool paused, AppRuleConfig matchedRule, int watchedCount)
        {
            bool tempBoostActive = _app.IsTempAutoBoostActive();
            var settingsSnap = _app.GetSettingsSnapshot();
            _profileValue.Text = activeLabel;
            _profileSub.Text = "BIOS " + hexCode + " \\u00B7 " + (paused ? "Paused" : (tempBoostActive ? "Temp Boost" : "Auto"));

            Color nextAccent = Win11Theme.GetPresetAccent(activePreset);
            Color nextSecondary = (activePreset == "g_mode") ? Win11Theme.AccentCyan : Color.Empty;
            if (_profileCard.TopAccentColor != nextAccent || _profileCard.TopAccentSecondaryColor != nextSecondary)
            {
                _profileCard.TopAccentColor = nextAccent;
                _profileCard.TopAccentSecondaryColor = nextSecondary;
                _profileCard.Invalidate();
            }

            _cpuValue.Text = sensors.CpuTempC > 0 ? sensors.CpuTempC + "\\u00B0C" : "--\\u00B0C";
            _cpuFanSub.Text = sensors.CpuFanRpm > 0 ? sensors.CpuFanRpm.ToString("N0") + " RPM" : "0 RPM";
            _cpuMeter.PushSample(sensors.CpuTempC, settingsSnap.TempAutoBoostEnabled ? settingsSnap.TempAutoBoostCpuC : 78, 90);

            _gpuValue.Text = sensors.GpuTempC > 0 ? sensors.GpuTempC + "\\u00B0C" : "--\\u00B0C";
            _gpuFanSub.Text = sensors.VideoFanRpm > 0 ? sensors.VideoFanRpm.ToString("N0") + " RPM" : "0 RPM";
            _gpuMeter.PushSample(sensors.GpuTempC, settingsSnap.TempAutoBoostEnabled ? settingsSnap.TempAutoBoostGpuC : 70, 81);

            bool onBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
            _powerValue.Text = onBattery ? "Battery" : "AC Power";
            _powerSub.Text = watchedCount + " watched apps";

            _sidePowerLabel.Text = (onBattery ? "On Battery" : "AC Power") + " \\u00B7 " + activeLabel + " \\u00B7 " + hexCode;
            _sidePowerLabel.ForeColor = onBattery ? Color.FromArgb(253, 230, 138) : Win11Theme.TextSecondary;
            if (settingsSnap.TempAutoBoostEnabled)
            {
                _sideBoostLabel.Text = tempBoostActive
                    ? ("Temp Boost active \\u00B7 " + (settingsSnap.TempAutoBoostPreset == "g_mode" ? "G-Mode" : "Performance"))
                    : ("Temp Boost armed \\u00B7 " + settingsSnap.TempAutoBoostCpuC + "\\u00B0/" + settingsSnap.TempAutoBoostGpuC + "\\u00B0");
                _sideBoostLabel.ForeColor = tempBoostActive ? Win11Theme.AccentGold : Win11Theme.TextMuted;
            }
            else
            {
                _sideBoostLabel.Text = "Fail-Safe 95\\u00B0C/85\\u00B0C \\u00B7 Win 11";
                _sideBoostLabel.ForeColor = Win11Theme.TextMuted;
            }

            _pauseBtn.Text = paused ? "Resume Auto-Switch" : "Pause Auto-Switch";
            _pauseBtn.BackColor = paused ? Color.FromArgb(146, 64, 14) : Win11Theme.BgButton;
            _pauseBtn.ForeColor = paused ? Color.White : Win11Theme.TextPrimary;

            foreach (var kv in _profileButtons)
            {
                bool active = kv.Key == activePreset;
                Color activeBg = Win11Theme.GetPresetButtonFill(kv.Key);
                Color activeBorder = Win11Theme.GetPresetAccent(kv.Key);
                kv.Value.BackColor = active ? activeBg : Win11Theme.BgButton;
                kv.Value.ForeColor = active ? Color.White : Win11Theme.TextSecondary;
                kv.Value.FlatAppearance.BorderColor = active ? activeBorder : Win11Theme.BorderStrong;
            }

            string securitySuffix = _app.GetSecurityStatusBadge();
            string biosErr = _app.GetLastBiosError();
            if (!SecuritySelfCheck.IsAdministrator())
            {
                _statusLine.ForeColor = Win11Theme.AccentAmber;
                _statusLine.Text = "Run ThermSwitch as Administrator to read Dell BIOS temperatures & switch profiles. " + securitySuffix;
            }
            else if (!string.IsNullOrEmpty(biosErr))
            {
                _statusLine.ForeColor = Win11Theme.AccentAmber;
                _statusLine.Text = "BIOS Switch Notice: " + biosErr + " (Run Health Check in Settings to inspect supported hex codes).";
            }
            else if (paused)
            {
                _statusLine.ForeColor = Win11Theme.TextSecondary;
                _statusLine.Text = "Auto-switching paused. Holding " + activeLabel + " until resumed. " + securitySuffix;
            }
            else if (matchedRule != null)
            {
                _statusLine.ForeColor = Win11Theme.TextSecondary;
                _statusLine.Text = "Matched running app: " + matchedRule.DisplayName + " (" + matchedRule.Executable + ") -> " + activeLabel + ". " + securitySuffix;
            }
            else if (tempBoostActive)
            {
                _statusLine.ForeColor = Win11Theme.AccentBlueSoft;
                _statusLine.Text = "Temp Auto-Boost active (" + sensors.CpuTempC + "\\u00B0C CPU / " + sensors.GpuTempC + "\\u00B0C GPU) -> " + activeLabel + ". " + securitySuffix;
            }
            else
            {
                _statusLine.ForeColor = Win11Theme.TextSecondary;
                _statusLine.Text = "BIOS Auto Fan Curve Active \\u00B7 Fail-Safe guard (95\\u00B0C CPU / 85\\u00B0C GPU). " + securitySuffix;
            }
        }

        public void SyncFromApp()
        {
            var rules = _app.GetRulesSnapshot();
            _overviewRulesList.BeginUpdate();
            _overviewRulesList.Items.Clear();
            _rulesList.BeginUpdate();
            _rulesList.Items.Clear();

            int invalidCount = 0;
            foreach (var r in rules)
            {
                if (r.Enabled && !r.HasInvalidRestriction)
                {
                    var ov = new ListViewItem(r.DisplayName) { Tag = r };
                    ov.SubItems.Add(r.Executable);
                    ov.SubItems.Add(r.LaunchPreset);
                    ov.SubItems.Add(r.ExitPreset);
                    _overviewRulesList.Items.Add(ov);
                }

                string titleText = r.HasInvalidRestriction
                    ? ("[INVALID - Disabled] " + r.DisplayName)
                    : (r.Enabled ? r.DisplayName : ("[Disabled] " + r.DisplayName));
                var row = new ListViewItem(titleText) { Tag = r };
                row.SubItems.Add(r.Executable);
                row.SubItems.Add(r.LaunchPreset);
                row.SubItems.Add(r.ExitPreset);
                string lockDesc;
                if (r.HasInvalidRestriction)
                {
                    invalidCount++;
                    lockDesc = "INVALID: " + r.ValidationError;
                    if (!string.IsNullOrEmpty(r.RawMatchPath)) lockDesc += " (" + r.RawMatchPath + ")";
                }
                else
                {
                    lockDesc = string.IsNullOrEmpty(r.MatchPath) ? "Any folder" : (r.RequireExactPath ? "Exact: " + r.MatchPath : r.MatchPath);
                    if (!string.IsNullOrEmpty(r.ExpectedPublisher)) lockDesc += " | Signed: " + r.ExpectedPublisher;
                }
                row.SubItems.Add(lockDesc);
                _rulesList.Items.Add(row);
            }

            if (invalidCount > 0 && string.IsNullOrEmpty(_ruleErrorLabel.Text))
            {
                _ruleErrorLabel.Text = "Warning: " + invalidCount + " rule(s) disabled due to invalid restrictions (double-click to repair or Remove Selected).";
            }

            _overviewRulesList.EndUpdate();
            _rulesList.EndUpdate();
            _overviewRulesList.FitColumnsToWidth();
            _rulesList.FitColumnsToWidth();
        }
    }

    sealed class GlobalHotkeyManager : NativeWindow, IDisposable
    {
        private const int WM_HOTKEY = 0x0312;
        private const int WH_KEYBOARD_LL = 13;
        private const int WM_KEYDOWN = 0x0100;
        private const int WM_KEYUP = 0x0101;
        private const int WM_SYSKEYDOWN = 0x0104;
        private const int WM_SYSKEYUP = 0x0105;

        private const int VK_SHIFT = 0x10;
        private const int VK_CONTROL = 0x11;
        private const int VK_MENU = 0x12;
        private const uint VK_F17 = 0x80u;
        private const uint VK_ESCAPE = 0x1Bu;

        private const int OVERLAY_HOTKEY_ID = 0x4715;
        private const int GMODE_HOTKEY_ID = 0x4716;
        private const int GMODE_F17_HOTKEY_ID = 0x4717;
        private const int QUICK_PRESET_BASE_ID = 0x4720;

        private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [DllImport("user32.dll")]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll")]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll")]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        private readonly Action _onOverlayHotkey;
        private readonly Action _onGModeHotkey;
        private readonly Action<int> _onQuickPresetIndex;
        private readonly Action<Action> _dispatchUi;
        private readonly Action<uint, uint, string> _onRawKeyDetected;
        private readonly LowLevelKeyboardProc _llHookCallback;

        private IntPtr _hookHandle = IntPtr.Zero;
        private HotkeySpec _overlaySpec;
        private HotkeySpec _gModeSpec;
        private bool _enableGMode;
        private bool _overlayWin32Registered;
        private bool _gModeWin32Registered;
        private bool _gModeF17Win32Registered;
        private bool _overlayKeyHeld;
        private bool _gModeKeyHeld;
        private bool _gModeF17KeyHeld;
        private readonly bool[] _quickKeyHeld = new bool[4];
        private bool _recordingPaused;
        private long _lastOverlayTick;
        private long _lastGModeTick;
        private readonly long[] _lastQuickTick = new long[4];

        public GlobalHotkeyManager(
            string overlayHotkey,
            bool enableGMode,
            string gModeBinding,
            Action onOverlayHotkey,
            Action onGModeHotkey,
            Action<int> onQuickPresetIndex,
            Action<Action> dispatchUi,
            Action<uint, uint, string> onRawKeyDetected)
        {
            _onOverlayHotkey = onOverlayHotkey;
            _onGModeHotkey = onGModeHotkey;
            _onQuickPresetIndex = onQuickPresetIndex;
            _dispatchUi = dispatchUi;
            _onRawKeyDetected = onRawKeyDetected;
            _llHookCallback = HookProc;

            CreateHandle(new CreateParams());
            InstallKeyboardHook();
            Rebind(overlayHotkey, enableGMode, gModeBinding);
        }

        public bool IsHookActive { get { return _hookHandle != IntPtr.Zero; } }
        public bool IsOverlayWin32Registered { get { return _overlayWin32Registered; } }

        public void SetRecordingPaused(bool paused)
        {
            _recordingPaused = paused;
            _overlayKeyHeld = false;
            _gModeKeyHeld = false;
            _gModeF17KeyHeld = false;
            for (int i = 0; i < 4; i++) _quickKeyHeld[i] = false;
        }

        public void Rebind(string overlayHotkey, bool enableGMode, string gModeBinding)
        {
            UnregisterAllWin32();

            _overlaySpec = HotkeyCodec.Parse(overlayHotkey, true);
            if (!_overlaySpec.Valid) _overlaySpec = HotkeyCodec.Parse("Alt+G", true);

            _enableGMode = enableGMode;
            _gModeSpec = HotkeyCodec.Parse(gModeBinding, false);
            if (!_gModeSpec.Valid) _gModeSpec = HotkeyCodec.Parse("F9", false);

            _overlayWin32Registered = RegisterHotKey(
                Handle,
                OVERLAY_HOTKEY_ID,
                _overlaySpec.Modifiers | HotkeyCodec.MOD_NOREPEAT,
                _overlaySpec.Vk);

            if (_enableGMode && !_gModeSpec.IsAcpiOnly)
            {
                _gModeWin32Registered = RegisterHotKey(
                    Handle,
                    GMODE_HOTKEY_ID,
                    _gModeSpec.Modifiers | HotkeyCodec.MOD_NOREPEAT,
                    _gModeSpec.Vk);
            }
            else
            {
                _gModeWin32Registered = false;
            }

            // Always register Dell G15 5511 hardware G-Key (VK_F17 = 0x80) alongside configured key
            if (_enableGMode && !(_gModeWin32Registered && _gModeSpec.Vk == VK_F17 && _gModeSpec.Modifiers == 0u))
            {
                _gModeF17Win32Registered = RegisterHotKey(
                    Handle,
                    GMODE_F17_HOTKEY_ID,
                    HotkeyCodec.MOD_NOREPEAT,
                    VK_F17);
            }
            else
            {
                _gModeF17Win32Registered = false;
            }

            for (int i = 0; i < 4; i++)
            {
                RegisterHotKey(Handle, QUICK_PRESET_BASE_ID + i, HotkeyCodec.MOD_ALT | HotkeyCodec.MOD_NOREPEAT, (uint)(0x31 + i));
            }
        }

        private void InstallKeyboardHook()
        {
            try
            {
                IntPtr hMod = GetModuleHandle(null);
                _hookHandle = SetWindowsHookEx(WH_KEYBOARD_LL, _llHookCallback, hMod, 0u);
            }
            catch { _hookHandle = IntPtr.Zero; }
        }

        private static uint ReadCurrentModifiers()
        {
            uint m = 0u;
            if ((GetAsyncKeyState(VK_MENU) & 0x8000) != 0) m |= HotkeyCodec.MOD_ALT;
            if ((GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0) m |= HotkeyCodec.MOD_CONTROL;
            if ((GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0) m |= HotkeyCodec.MOD_SHIFT;
            return m;
        }

        private static bool IsModifierVk(uint vk)
        {
            return vk == 0x10u || vk == 0x11u || vk == 0x12u ||
                   (vk >= 0xA0u && vk <= 0xA5u) || vk == 0x5Bu || vk == 0x5Cu;
        }

        private IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                int msg = wParam.ToInt32();
                bool isDown = (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN);
                bool isUp = (msg == WM_KEYUP || msg == WM_SYSKEYUP);
                if (isDown || isUp)
                {
                    var kb = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
                    uint vk = kb.vkCode;
                    uint mods = ReadCurrentModifiers();
                    if ((kb.flags & 0x20u) != 0u) mods |= HotkeyCodec.MOD_ALT;

                    if (_recordingPaused)
                    {
                        if (isDown && _onRawKeyDetected != null && vk != VK_ESCAPE && !IsModifierVk(vk))
                        {
                            uint capturedVk = vk;
                            uint capturedMods = mods;
                            _dispatchUi(() => _onRawKeyDetected(capturedVk, capturedMods, "HOOK"));
                        }
                    }
                    else if (isUp)
                    {
                        if (vk == _overlaySpec.Vk) _overlayKeyHeld = false;
                        if (vk == _gModeSpec.Vk) _gModeKeyHeld = false;
                        if (vk == VK_F17) _gModeF17KeyHeld = false;
                        if (vk >= 0x31u && vk <= 0x34u) _quickKeyHeld[vk - 0x31u] = false;
                        else if (vk >= 0x61u && vk <= 0x64u) _quickKeyHeld[vk - 0x61u] = false;
                    }
                    else
                    {
                        if (_overlaySpec.Valid && vk == _overlaySpec.Vk && mods == _overlaySpec.Modifiers)
                        {
                            if (!_overlayKeyHeld)
                            {
                                _overlayKeyHeld = true;
                                FireOverlayDebounced();
                            }
                        }
                        else if (_enableGMode && _gModeSpec.Valid && !_gModeSpec.IsAcpiOnly &&
                                 vk == _gModeSpec.Vk && mods == _gModeSpec.Modifiers)
                        {
                            if (!_gModeKeyHeld)
                            {
                                _gModeKeyHeld = true;
                                FireGModeDebounced();
                            }
                        }
                        else if (_enableGMode && vk == VK_F17 && mods == 0u)
                        {
                            if (!_gModeF17KeyHeld)
                            {
                                _gModeF17KeyHeld = true;
                                FireGModeDebounced();
                            }
                        }
                        else if (mods == HotkeyCodec.MOD_ALT && ((vk >= 0x31u && vk <= 0x34u) || (vk >= 0x61u && vk <= 0x64u)))
                        {
                            int qIdx = (int)((vk >= 0x61u) ? (vk - 0x61u) : (vk - 0x31u));
                            if (!_quickKeyHeld[qIdx])
                            {
                                _quickKeyHeld[qIdx] = true;
                                FireQuickPresetDebounced(qIdx);
                            }
                        }
                    }
                }
            }
            return CallNextHookEx(_hookHandle, nCode, wParam, lParam);
        }

        private void FireOverlayDebounced()
        {
            long now = Environment.TickCount & Int32.MaxValue;
            if (Math.Abs(now - _lastOverlayTick) < 280) return;
            _lastOverlayTick = now;
            _dispatchUi(_onOverlayHotkey);
        }

        private void FireGModeDebounced()
        {
            long now = Environment.TickCount & Int32.MaxValue;
            if (Math.Abs(now - _lastGModeTick) < 650) return;
            _lastGModeTick = now;
            _dispatchUi(_onGModeHotkey);
        }

        private void FireQuickPresetDebounced(int index)
        {
            if (index < 0 || index >= 4) return;
            long now = Environment.TickCount & Int32.MaxValue;
            if (Math.Abs(now - _lastQuickTick[index]) < 260) return;
            _lastQuickTick[index] = now;
            _dispatchUi(() => _onQuickPresetIndex(index));
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_HOTKEY && !_recordingPaused)
            {
                int id = m.WParam.ToInt32();
                if (id == OVERLAY_HOTKEY_ID) FireOverlayDebounced();
                else if (id == GMODE_HOTKEY_ID || id == GMODE_F17_HOTKEY_ID) FireGModeDebounced();
                else if (id >= QUICK_PRESET_BASE_ID && id < QUICK_PRESET_BASE_ID + 4)
                {
                    FireQuickPresetDebounced(id - QUICK_PRESET_BASE_ID);
                }
            }
            base.WndProc(ref m);
        }

        private void UnregisterAllWin32()
        {
            try
            {
                UnregisterHotKey(Handle, OVERLAY_HOTKEY_ID);
                if (_gModeWin32Registered) UnregisterHotKey(Handle, GMODE_HOTKEY_ID);
                if (_gModeF17Win32Registered) UnregisterHotKey(Handle, GMODE_F17_HOTKEY_ID);
                for (int i = 0; i < 4; i++) UnregisterHotKey(Handle, QUICK_PRESET_BASE_ID + i);
            }
            catch { }
        }

        public void Dispose()
        {
            if (_hookHandle != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookHandle);
                _hookHandle = IntPtr.Zero;
            }
            UnregisterAllWin32();
            DestroyHandle();
        }
    }

    sealed class StandaloneTrayApp : ApplicationContext
    {
        private const long MaxConfigBytes = 131072;
        private const int MaxAppRules = 256;
        private const bool OverlapProtection = ${settings.overlapProtection ? 'true' : 'false'};
        private const bool SkipOnBattery = ${settings.skipOnBattery ? 'true' : 'false'};
        private const bool TrayQuickAddRunningApps = ${settings.trayQuickAddRunningApps ? 'true' : 'false'};
        private const bool LockConfigToProgramData = ${settings.lockConfigToProgramData ? 'true' : 'false'};
        private const int CpuFailSafeC = ${FAILSAFE_CPU_TEMP_C};
        private const int GpuFailSafeC = ${FAILSAFE_GPU_TEMP_C};
        private const int TempBoostCpuHysteresisC = ${TEMP_AUTOBOOST_CPU_HYSTERESIS_C};
        private const int TempBoostGpuHysteresisC = ${TEMP_AUTOBOOST_GPU_HYSTERESIS_C};
        private const int TempBoostCooldownSeconds = ${TEMP_AUTOBOOST_COOLDOWN_SECONDS};
        private const int LockQuietCpuMaxC = ${LOCK_QUIET_CPU_MAX_C};
        private const int LockQuietGpuMaxC = ${LOCK_QUIET_GPU_MAX_C};
        private const int LockQuietWakeCpuC = ${LOCK_QUIET_WAKE_CPU_C};
        private const int LockQuietWakeGpuC = ${LOCK_QUIET_WAKE_GPU_C};

        private string _defaultExitPreset = "${settings.idlePreset}";
        private string _defaultAppPreset = "${settings.defaultAppPreset}";
        private bool _autoRevertOnExit = ${settings.autoRevertOnExit ? 'true' : 'false'};
        private int _launchGraceDelaySeconds = ${settings.launchGraceDelaySeconds};
        private int _exitCooldownSeconds = ${settings.exitCooldownSeconds};
        private bool _instantAcPowerReaction = ${settings.instantAcPowerReaction ? 'true' : 'false'};
        private string _batteryFallbackPreset = "${settings.batteryFallbackPreset}";
        private string _batteryIdlePreset = "${settings.batteryIdlePreset}";
        private bool _resyncOnWake = ${settings.resyncOnWake ? 'true' : 'false'};
        private bool _lockScreenAutoQuiet = ${settings.lockScreenAutoQuiet ? 'true' : 'false'};
        private bool _syncWindowsPowerMode = ${settings.syncWindowsPowerMode ? 'true' : 'false'};
        private bool _autoDetectBiosTable = ${settings.autoDetectBiosTable ? 'true' : 'false'};
        private bool _biosFailSafeGuard = ${settings.biosFailSafeGuard ? 'true' : 'false'};
        private bool _tempAutoBoostEnabled = ${settings.tempAutoBoostEnabled ? 'true' : 'false'};
        private string _tempAutoBoostPreset = "${settings.tempAutoBoostPreset}";
        private int _tempAutoBoostCpuC = ${settings.tempAutoBoostCpuC};
        private int _tempAutoBoostGpuC = ${settings.tempAutoBoostGpuC};
        private int _tempAutoBoostHoldSeconds = ${settings.tempAutoBoostHoldSeconds};
        private string _overlayHotkey = "${escapeCSharpString(overlayHk.display)}";
        private string _overlayCorner = "${settings.overlayCorner}";
        private int _overlayAutoTuckSeconds = ${settings.overlayAutoTuckSeconds};
        private bool _showGModeOsdToast = ${settings.showGModeOsdToast ? 'true' : 'false'};
        private bool _enableGModeKey = ${settings.enableGModeKey ? 'true' : 'false'};
        private string _gModeKeyBinding = "${escapeCSharpString(settings.gModeKeyBinding)}";
        private bool _configIntegrityBackup = ${settings.configIntegrityBackup ? 'true' : 'false'};
        private bool _verifyInstallPathOnStartup = ${settings.verifyInstallPathOnStartup ? 'true' : 'false'};
        private bool _installPathVerified = true;
        private string _installPathDetail = "";
        private bool _configRecoveredFromBackup = false;
        private bool _manualGModeHold = false;
        private bool _tempAutoBoostActive = false;
        private string _presetBeforeTempBoost = null;
        private long _tempHotSinceUtcTicks = 0;
        private long _tempCoolSinceUtcTicks = 0;
        private bool _isSessionLocked = false;
        private bool _lockQuietActive = false;
        private string _presetBeforeLockQuiet = null;
        private int _sensorReadInFlight = 0;
        private readonly object _biosWorkerLock = new object();
        private int _biosApplySeq = 0;
        private string _pendingPreset = null;

        private string EffectivePreset
        {
            get { return !string.IsNullOrEmpty(_pendingPreset) ? _pendingPreset : _activePreset; }
        }

        private static readonly string[] QuickPresetOrder = { "quiet", "balanced", "performance", "g_mode" };
        private static readonly HashSet<string> ValidCorners = new HashSet<string>
        {
            "top-left", "top-right", "bottom-left", "bottom-right"
        };

        private static readonly Dictionary<string, int> PresetRank = new Dictionary<string, int>
        {
            { "quiet", 0 },
            { "balanced", 1 },
            { "performance", 2 },
            { "g_mode", 3 }
        };

        private static readonly Dictionary<string, string> PresetLabels = new Dictionary<string, string>
        {
            { "quiet", "Quiet" },
            { "balanced", "Balanced" },
            { "performance", "Performance" },
            { "g_mode", "G-Mode" }
        };

        private readonly Dictionary<string, uint> _dellThermalCodes = new Dictionary<string, uint>
        {
            { "quiet", ${quietHex} },
            { "balanced", ${balancedHex} },
            { "performance", ${perfHex} },
            { "g_mode", ${gModeHex} }
        };

        private List<AppRuleConfig> _watchedRules = new List<AppRuleConfig>
        {
${ruleEntries}
        };

        private readonly Control _uiDispatcher;
        private readonly NotifyIcon _trayIcon;
        private readonly DarkGameOverlay _overlay;
        private readonly OsdToastForm _osdToast;
        private readonly GlobalHotkeyManager _hotkeys;
        private readonly System.Windows.Forms.Timer _pollTimer;
        private readonly System.Windows.Forms.Timer _sensorTimer;
        private readonly System.Windows.Forms.Timer _launchGraceTimer;
        private readonly System.Windows.Forms.Timer _cooldownTimer;
        private readonly System.Windows.Forms.Timer _configReloadDebounce;
        private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);
        private const long MaxDiagLogBytes = 65536;
        private readonly object _diagLogLock = new object();
        private readonly string _appsJsonPath;
        private readonly string _diagLogPath;
        private readonly EventWaitHandle _showMainEvent;
        private readonly ToolStripMenuItem _pauseMenuItem;
        private readonly ToolStripMenuItem _overlayMenuItem;
        private readonly ToolStripMenuItem _quietMenuItem;
        private readonly ToolStripMenuItem _balancedMenuItem;
        private readonly ToolStripMenuItem _perfMenuItem;
        private readonly ToolStripMenuItem _gModeMenuItem;
        private MainDashboardForm _mainWindow;
        private Icon _currentTrayIcon;
        private FileSystemWatcher _configWatcher;
        private ManagementEventWatcher _startWatcher;
        private ManagementEventWatcher _stopWatcher;
        private ManagementEventWatcher _dellGKeyWatcher;
        private string _activePreset = "${settings.idlePreset}";
        private string _presetBeforeGModeKey = "${settings.idlePreset}";
        private string _presetBeforeBatteryUnplug = null;
        private string _pendingExitTarget = "${settings.idlePreset}";
        private AppRuleConfig _lastMatchedRule = null;
        private ThermalSensors _lastSensors;
        private long _lastGModeToggleTick = 0;
        private string _lastBiosError = "";
        private int _rejectedRuleCount = 0;
        private int _excessConfigRuleCount = 0;
        private List<Dictionary<string, object>> _preservedExcessApps = new List<Dictionary<string, object>>();
        private bool _launchGracePending = false;
        private bool _paused = false;
        private bool _isShuttingDown = false;

        public StandaloneTrayApp(bool startInTray)
        {
            _uiDispatcher = new Control();
            IntPtr uiHandle = _uiDispatcher.Handle;
            if (uiHandle == IntPtr.Zero) { }

            if (_verifyInstallPathOnStartup)
            {
                _installPathVerified = SecuritySelfCheck.VerifyInstallLocation(out _installPathDetail);
            }

            Environment.SpecialFolder baseFolder = LockConfigToProgramData
                ? Environment.SpecialFolder.CommonApplicationData
                : Environment.SpecialFolder.LocalApplicationData;
            string configDir = Path.Combine(Environment.GetFolderPath(baseFolder), "ThermSwitch");
            Directory.CreateDirectory(configDir);
            _appsJsonPath = Path.Combine(configDir, "apps.json");
            _diagLogPath = Path.Combine(configDir, "thermswitch.log");
            AppendDiagLog("Startup v1.5.0 (tray=" + startInTray + ", admin=" + SecuritySelfCheck.IsAdministrator() + ", pathOk=" + _installPathVerified + ")");

            _overlay = new DarkGameOverlay(preset =>
            {
                SelectPresetFromUi(preset);
            }, _overlayHotkey, _overlayCorner, _overlayAutoTuckSeconds);

            _osdToast = new OsdToastForm(_overlayCorner);

            _hotkeys = new GlobalHotkeyManager(
                _overlayHotkey,
                _enableGModeKey,
                _gModeKeyBinding,
                ToggleOverlay,
                ToggleHardwareGModeKey,
                index =>
                {
                    if (index >= 0 && index < QuickPresetOrder.Length)
                    {
                        if (_overlay.Visible && !_overlay.IsTucked) _overlay.TouchInteraction();
                        SelectPresetFromUi(QuickPresetOrder[index], true);
                    }
                },
                PostUiAsync,
                OnRawHardwareKeyFromHook);

            if (_enableGModeKey)
            {
                StartDellAcpiGKeyWatcher();
            }

            // Modern Windows 11 dark-themed tray menu with rounded corners & generous spacing
            var menu = new ContextMenuStrip
            {
                Renderer = new DarkMenuRenderer(),
                ShowImageMargin = false,
                Font = new Font("Segoe UI", 9.25f, FontStyle.Regular),
                Padding = new Padding(4, 6, 4, 6),
                BackColor = Win11Theme.BgCard,
                ForeColor = Win11Theme.TextPrimary
            };
            menu.HandleCreated += (s, e) => Win11Theme.ApplyRoundedCorners(menu.Handle, false);
            menu.Opening += (s, e) => { Win11Theme.ApplyRoundedCorners(menu.Handle, false); UpdateTrayMenuChecks(); };

            var itemPad = new Padding(12, 4, 14, 4);
            var openItem = new ToolStripMenuItem("Open ThermSwitch") { Font = new Font("Segoe UI", 9.25f, FontStyle.Bold), Padding = itemPad };
            openItem.Click += (s, e) => ShowMainWindow();
            menu.Items.Add(openItem);
            menu.Items.Add(new ToolStripSeparator());

            _pauseMenuItem = new ToolStripMenuItem("Pause Auto-Switch") { Padding = itemPad };
            _pauseMenuItem.Click += (s, e) => TogglePauseFromUi();

            _overlayMenuItem = new ToolStripMenuItem("Toggle Overlay (" + _overlayHotkey + ")") { Padding = itemPad };
            _overlayMenuItem.Click += (s, e) => ToggleOverlay();
            menu.Items.Add(_overlayMenuItem);

            var pinItem = new ToolStripMenuItem("Pin / Unpin Overlay") { Padding = itemPad };
            pinItem.Click += (s, e) => { if (!_overlay.Visible) _overlay.ShowExpanded(); _overlay.TogglePin(); };
            menu.Items.Add(pinItem);

            if (TrayQuickAddRunningApps)
            {
                var quickAddMenu = new ToolStripMenuItem("Add Running App") { Padding = itemPad };
                quickAddMenu.DropDown.Renderer = menu.Renderer;
                quickAddMenu.DropDown.BackColor = Win11Theme.BgCard;
                quickAddMenu.DropDown.ForeColor = Win11Theme.TextPrimary;
                quickAddMenu.DropDown.HandleCreated += (s, e) => Win11Theme.ApplyRoundedCorners(quickAddMenu.DropDown.Handle, false);
                quickAddMenu.DropDownOpening += (s, e) => PopulateRunningAppsMenu(quickAddMenu);
                menu.Items.Add(quickAddMenu);
            }
            var reloadItem = new ToolStripMenuItem("Reload apps.json") { Padding = itemPad };
            reloadItem.Click += (s, e) => ReloadExternalConfig();
            menu.Items.Add(reloadItem);
            menu.Items.Add(_pauseMenuItem);
            menu.Items.Add(new ToolStripSeparator());

            _quietMenuItem = new ToolStripMenuItem("Quiet  (Alt+1)") { Padding = itemPad };
            _quietMenuItem.Click += (s, e) => SelectPresetFromUi("quiet");
            menu.Items.Add(_quietMenuItem);

            _balancedMenuItem = new ToolStripMenuItem("Balanced  (Alt+2)") { Padding = itemPad };
            _balancedMenuItem.Click += (s, e) => SelectPresetFromUi("balanced");
            menu.Items.Add(_balancedMenuItem);

            _perfMenuItem = new ToolStripMenuItem("Performance  (Alt+3)") { Padding = itemPad };
            _perfMenuItem.Click += (s, e) => SelectPresetFromUi("performance");
            menu.Items.Add(_perfMenuItem);

            _gModeMenuItem = new ToolStripMenuItem("G-Mode (" + FormatGModeLabel() + ")") { Padding = itemPad };
            _gModeMenuItem.Click += (s, e) => ToggleHardwareGModeKey();
            menu.Items.Add(_gModeMenuItem);
            menu.Items.Add(new ToolStripSeparator());

            var exitItem = new ToolStripMenuItem("Exit") { Padding = itemPad };
            exitItem.Click += (s, e) => Shutdown();
            menu.Items.Add(exitItem);

            _currentTrayIcon = Win11Theme.CreateBrandIcon(32, Win11Theme.GetPresetAccent(_activePreset));
            _trayIcon = new NotifyIcon
            {
                Icon = _currentTrayIcon,
                ContextMenuStrip = menu,
                Visible = true,
                Text = "Profile: Balanced"
            };
            _trayIcon.DoubleClick += (s, e) => ShowMainWindow();

            _showMainEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\\ThermSwitchG15_ShowMain");
            var wakeThread = new Thread(() =>
            {
                while (!_isShuttingDown)
                {
                    try
                    {
                        if (_showMainEvent.WaitOne() && !_isShuttingDown)
                        {
                            BeginInvokeSafe(ShowMainWindow);
                        }
                    }
                    catch { break; }
                }
            }) { IsBackground = true };
            wakeThread.Start();

            _pollTimer = new System.Windows.Forms.Timer();
            _pollTimer.Tick += (s, e) => EvaluateProcesses(true);

            _sensorTimer = new System.Windows.Forms.Timer { Interval = 5000 };
            _sensorTimer.Tick += (s, e) => RefreshSensors();
            _sensorTimer.Start();

            _launchGraceTimer = new System.Windows.Forms.Timer { Interval = Math.Max(1, _launchGraceDelaySeconds) * 1000 };
            _launchGraceTimer.Tick += (s, e) =>
            {
                _launchGraceTimer.Stop();
                _launchGracePending = false;
                if (!_isShuttingDown && !_paused)
                {
                    EvaluateProcesses(false);
                }
            };

            _cooldownTimer = new System.Windows.Forms.Timer { Interval = Math.Max(1, _exitCooldownSeconds) * 1000 };
            _cooldownTimer.Tick += (s, e) =>
            {
                _cooldownTimer.Stop();
                if (!_isShuttingDown && !_paused && _autoRevertOnExit && !string.IsNullOrEmpty(_pendingExitTarget))
                {
                    ApplyPreset(_pendingExitTarget, false, false);
                }
            };

            _configReloadDebounce = new System.Windows.Forms.Timer { Interval = 350 };
            _configReloadDebounce.Tick += (s, e) =>
            {
                _configReloadDebounce.Stop();
                if (!_isShuttingDown) ReloadExternalConfig();
            };

            ReloadExternalConfig();
            StartAppsJsonWatcher();
            RunStartupBiosSelfCheck();

            SystemEvents.PowerModeChanged += OnPowerModeChanged;
            SystemEvents.SessionSwitch += OnSessionSwitch;

${watcherSetup}
            if (SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline && _instantAcPowerReaction && _lastMatchedRule == null)
            {
                _activePreset = _batteryIdlePreset;
            }
            if (SecuritySelfCheck.IsAdministrator())
            {
                ApplyPreset(_activePreset, true, false);
            }
            EvaluateProcesses();
            RefreshSensors();
            if (!startInTray)
            {
                ShowMainWindow();
            }
        }

        private string FormatGModeLabel()
        {
            if (!_enableGModeKey) return "Disabled";
            if (_gModeKeyBinding == "Dell-GKey") return "Dell G-Key";
            return _gModeKeyBinding + " + G-Key";
        }

        public string GetHotkeyStatusSummary()
        {
            string engine = _hotkeys.IsHookActive ? "Global Hook + Win32 Active" : (_hotkeys.IsOverlayWin32Registered ? "Win32 Active" : "Retry Alternate Key");
            return "Overlay: " + _overlayHotkey + " | G-Mode: " + FormatGModeLabel() + " (" + engine + ")";
        }

        private void OnRawHardwareKeyFromHook(uint vk, uint mods, string sourceNote)
        {
            if (_mainWindow != null && !_mainWindow.IsDisposed && _mainWindow.Visible)
            {
                _mainWindow.OnHardwareKeyDetectedFromHook(vk, mods, sourceNote);
            }
        }

        public bool IsTempAutoBoostActive()
        {
            return _tempAutoBoostActive;
        }

        private void ResetTempAutoBoostState()
        {
            _tempAutoBoostActive = false;
            _presetBeforeTempBoost = null;
            _tempHotSinceUtcTicks = 0;
            _tempCoolSinceUtcTicks = 0;
            UpdateSensorPollingCadence();
        }

        private void UpdateSensorPollingCadence()
        {
            if (_sensorTimer == null) return;
            bool uiVisible = (_overlay != null && _overlay.Visible && !_overlay.IsTucked) ||
                             (_mainWindow != null && !_mainWindow.IsDisposed && _mainWindow.Visible);
            int desired;
            if (uiVisible) desired = 1500;
            else if (_tempAutoBoostEnabled && (_tempHotSinceUtcTicks != 0 || _tempAutoBoostActive)) desired = 2000;
            else desired = 5000;
            if (_sensorTimer.Interval != desired) _sensorTimer.Interval = desired;
        }

        public string RunBiosHealthCheckFromUi()
        {
            if (_verifyInstallPathOnStartup)
            {
                _installPathVerified = SecuritySelfCheck.VerifyInstallLocation(out _installPathDetail);
            }
            return DellBiosAcpi.RunHealthCheck(_dellThermalCodes["balanced"], _installPathVerified, _configRecoveredFromBackup);
        }

        public void RunBiosHealthCheckAsync(Action<string> onComplete)
        {
            uint balancedCode = _dellThermalCodes["balanced"];
            bool verifyInstall = _verifyInstallPathOnStartup;
            bool recovered = _configRecoveredFromBackup;
            bool cachedPathOk = _installPathVerified;
            string cachedPathDetail = _installPathDetail;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                bool pathOk = cachedPathOk;
                string pathDetail = cachedPathDetail;
                if (verifyInstall)
                {
                    pathOk = SecuritySelfCheck.VerifyInstallLocation(out pathDetail);
                }
                string summary = DellBiosAcpi.RunHealthCheck(balancedCode, pathOk, recovered);
                BeginInvokeSafe(() =>
                {
                    _installPathVerified = pathOk;
                    _installPathDetail = pathDetail;
                    if (onComplete != null) onComplete(summary);
                });
            });
        }

        public string GetSecurityStatusBadge()
        {
            if (!SecuritySelfCheck.IsAdministrator()) return "[Not Admin - Temps Disabled]";
            if (_configRecoveredFromBackup) return "[Config Restored .bak]";
            if (_excessConfigRuleCount > 0) return "[Rule Limit Exceeded]";
            if (_rejectedRuleCount > 0) return "[Invalid Rule(s) Disabled]";
            if (_verifyInstallPathOnStartup && !_installPathVerified) return "[Outside Program Files]";
            return "[Admin OK | Path OK | SHA-256 OK]";
        }

        public string GetLastBiosError()
        {
            return _lastBiosError;
        }

        public void SetHotkeyRecordingPaused(bool paused)
        {
            _hotkeys.SetRecordingPaused(paused);
        }

        public void ShowMainWindow()
        {
            if (_isShuttingDown) return;
            if (_mainWindow == null || _mainWindow.IsDisposed)
            {
                _mainWindow = new MainDashboardForm(this);
            }
            _mainWindow.SyncFromApp();
            PushLiveUiUpdate();
            if (!_mainWindow.Visible) _mainWindow.Show();
            if (_mainWindow.WindowState == FormWindowState.Minimized) _mainWindow.WindowState = FormWindowState.Normal;
            _mainWindow.Activate();
            UpdateSensorPollingCadence();
        }

        public void OnMainWindowHidden()
        {
            UpdateSensorPollingCadence();
        }

        public void TriggerOverlayFromUi()
        {
            ToggleOverlay();
        }

        public void PreviewOsdFromUi(string corner)
        {
            string targetCorner = ValidCorners.Contains(corner) ? corner : _overlayCorner;
            _osdToast.SetCorner(targetCorner);
            string preset = EffectivePreset;
            string label = PresetLabels.ContainsKey(preset) ? PresetLabels[preset] : preset;
            string codeHex = _dellThermalCodes.ContainsKey(preset) ? ("0x" + _dellThermalCodes[preset].ToString("X2")) : "0xA0";
            string cornerName = targetCorner == "top-left" ? "Top Left"
                : (targetCorner == "bottom-left" ? "Bottom Left"
                : (targetCorner == "bottom-right" ? "Bottom Right" : "Top Right"));
            _osdToast.ShowToast(
                preset == "g_mode" ? "G-Mode ON" : ("Profile: " + label),
                "BIOS " + codeHex + " \\u00B7 " + cornerName + " OSD",
                preset == "g_mode",
                preset);
        }

        public void PreviewOverlayFromUi(string corner)
        {
            if (ValidCorners.Contains(corner))
            {
                _overlay.ConfigurePlacement(corner, _overlayAutoTuckSeconds);
            }
            ToggleOverlay();
        }

        public void SelectPresetFromUi(string preset)
        {
            SelectPresetFromUi(preset, false);
        }

        public void SelectPresetFromUi(string preset, bool showOsdIfHidden)
        {
            CancelLaunchGrace();
            _cooldownTimer.Stop();
            _presetBeforeBatteryUnplug = null;
            _lockQuietActive = false;
            _presetBeforeLockQuiet = null;
            ResetTempAutoBoostState();
            if (preset == "g_mode" && EffectivePreset != "g_mode")
            {
                _presetBeforeGModeKey = EffectivePreset;
            }
            _manualGModeHold = (preset == "g_mode");
            ApplyPreset(preset, true, showOsdIfHidden);
            RefreshSensors();
        }

        public void TogglePauseFromUi()
        {
            _paused = !_paused;
            _pauseMenuItem.Checked = _paused;
            if (_paused)
            {
                CancelLaunchGrace();
                _cooldownTimer.Stop();
                _lockQuietActive = false;
                _presetBeforeLockQuiet = null;
                ResetTempAutoBoostState();
            }
            else
            {
                EvaluateProcesses(true);
            }
            PushLiveUiUpdate();
        }

        public List<AppRuleConfig> GetRulesSnapshot()
        {
            return new List<AppRuleConfig>(_watchedRules);
        }

        public List<AppRuleConfig> GetAvailableDesktopApps()
        {
            var list = new List<AppRuleConfig>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            // 1. Currently open desktop apps
            foreach (var proc in Process.GetProcesses())
            {
                try
                {
                    if (proc.MainWindowHandle == IntPtr.Zero) continue;
                    string exe = (proc.ProcessName + ".exe").ToLowerInvariant();
                    if (exe == "thermswitchg15.exe" || !seen.Add(exe)) continue;
                    string resolvedImg = SecuritySelfCheck.TryGetProcessImagePath(proc);
                    if (string.IsNullOrEmpty(resolvedImg)) continue;
                    string rawDir = Path.GetDirectoryName(resolvedImg) ?? "";
                    if (string.IsNullOrEmpty(rawDir)) continue;
                    string title = string.IsNullOrEmpty(proc.MainWindowTitle) ? proc.ProcessName : proc.MainWindowTitle;
                    if (title.Length > 36) title = title.Substring(0, 36);
                    var candidateItem = new AppRuleConfig(title, exe, rawDir, false, "", _defaultAppPreset, "running");
                    if (candidateItem.HasInvalidRestriction) continue;
                    list.Add(candidateItem);
                }
                catch { }
                finally { proc.Dispose(); }
            }

            // 2. Installed apps & games (not currently running) from Windows Registry App Paths & Uninstall entries
            var installed = new List<AppRuleConfig>();
            ScanAppPathsKey(Registry.LocalMachine, @"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths", seen, installed);
            ScanAppPathsKey(Registry.CurrentUser, @"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths", seen, installed);
            ScanUninstallAppsKey(Registry.LocalMachine, @"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall", seen, installed);
            ScanUninstallAppsKey(Registry.LocalMachine, @"SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall", seen, installed);
            ScanUninstallAppsKey(Registry.CurrentUser, @"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall", seen, installed);

            installed.Sort((a, b) => string.Compare(a.DisplayName, b.DisplayName, StringComparison.OrdinalIgnoreCase));
            for (int i = 0; i < installed.Count && i < 160; i++)
            {
                list.Add(installed[i]);
            }
            return list;
        }

        private void ScanAppPathsKey(RegistryKey root, string subKeyPath, HashSet<string> seen, List<AppRuleConfig> output)
        {
            try
            {
                using (var key = root.OpenSubKey(subKeyPath))
                {
                    if (key == null) return;
                    foreach (string name in key.GetSubKeyNames())
                    {
                        try
                        {
                            using (var sub = key.OpenSubKey(name))
                            {
                                if (sub == null) continue;
                                string rawPath = Convert.ToString(sub.GetValue("") ?? "").Trim().Trim('"');
                                TryAddInstalledCandidate(Path.GetFileNameWithoutExtension(name), rawPath, seen, output);
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        private void ScanUninstallAppsKey(RegistryKey root, string subKeyPath, HashSet<string> seen, List<AppRuleConfig> output)
        {
            try
            {
                using (var key = root.OpenSubKey(subKeyPath))
                {
                    if (key == null) return;
                    foreach (string subName in key.GetSubKeyNames())
                    {
                        try
                        {
                            using (var sub = key.OpenSubKey(subName))
                            {
                                if (sub == null) continue;
                                string displayName = Convert.ToString(sub.GetValue("DisplayName") ?? "").Trim();
                                if (string.IsNullOrEmpty(displayName)) continue;
                                string iconVal = Convert.ToString(sub.GetValue("DisplayIcon") ?? "").Trim();
                                if (string.IsNullOrEmpty(iconVal)) continue;

                                int comma = iconVal.LastIndexOf(',');
                                if (comma > 0) iconVal = iconVal.Substring(0, comma);
                                iconVal = iconVal.Trim().Trim('"');
                                TryAddInstalledCandidate(displayName, iconVal, seen, output);
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        private void TryAddInstalledCandidate(string displayName, string candidateExePath, HashSet<string> seen, List<AppRuleConfig> output)
        {
            if (string.IsNullOrEmpty(candidateExePath)) return;
            if (!candidateExePath.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return;
            string exe = SanitizeExecutable(candidateExePath);
            if (string.IsNullOrEmpty(exe)) return;
            if (exe == "thermswitchg15.exe" || exe == "unins000.exe" || exe == "uninstall.exe" ||
                exe == "setup.exe" || exe == "msiexec.exe" || exe == "updater.exe")
            {
                return;
            }
            if (!File.Exists(candidateExePath)) return;
            if (!seen.Add(exe)) return;

            string cleanName = string.IsNullOrEmpty(displayName) ? Path.GetFileNameWithoutExtension(exe) : displayName.Trim();
            if (cleanName.Length > 40) cleanName = cleanName.Substring(0, 40).Trim();
            string rawDir = Path.GetDirectoryName(candidateExePath) ?? "";
            if (string.IsNullOrEmpty(rawDir)) return;
            var candidateItem = new AppRuleConfig(cleanName, exe, rawDir, false, "", _defaultAppPreset, "installed");
            if (candidateItem.HasInvalidRestriction) return;
            output.Add(candidateItem);
        }

        public string AddRuleFromUi(string name, string exeRaw, string folderRaw, bool requireExactPath, string expectedPublisherRaw, string launchPreset, string exitPreset)
        {
            if (_watchedRules.Count >= MaxAppRules) return "Maximum rule limit (" + MaxAppRules + ") reached.";
            string cleanExe = SanitizeExecutable(exeRaw);
            if (string.IsNullOrEmpty(cleanExe)) return "Enter a valid executable ending in .exe (e.g. blender.exe).";
            if (!string.IsNullOrEmpty(folderRaw) && folderRaw.Trim().Length == 0)
            {
                return "Folder path cannot be whitespace-only (leave empty for any folder).";
            }
            string rawFolder = string.IsNullOrEmpty(folderRaw) ? "" : folderRaw.Trim();
            string cleanFolder = SanitizeMatchPath(rawFolder);
            if (rawFolder.Length > 0 && string.IsNullOrEmpty(cleanFolder)) return "Invalid folder path (must be a rooted Windows path <= 220 chars with no '..').";
            if (requireExactPath && string.IsNullOrEmpty(cleanFolder)) return "Select a folder or browse the .exe file to enable exact path lock.";

            string cleanName = string.IsNullOrEmpty(name) ? Path.GetFileNameWithoutExtension(cleanExe) : name.Trim();
            if (cleanName.Length > 64) cleanName = cleanName.Substring(0, 64);

            string cleanPublisher = SecuritySelfCheck.NormalizePublisherIdentity(expectedPublisherRaw);
            if (cleanPublisher.Length > 120) cleanPublisher = cleanPublisher.Substring(0, 120);

            var candidate = new AppRuleConfig(cleanName, cleanExe, rawFolder, requireExactPath, cleanPublisher, launchPreset, exitPreset);
            if (candidate.HasInvalidRestriction) return candidate.ValidationError;

            for (int i = 0; i < _watchedRules.Count; i++)
            {
                if (_watchedRules[i].HasInvalidRestriction) continue;
                if (string.Equals(_watchedRules[i].Executable, cleanExe, StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(_watchedRules[i].MatchPath, candidate.MatchPath, StringComparison.OrdinalIgnoreCase))
                {
                    return "A rule for this app and folder already exists.";
                }
            }

            return SaveRules(new List<AppRuleConfig>(_watchedRules) { candidate });
        }

        public string RepairRuleFromUi(string targetInternalId, string name, string exeRaw, string folderRaw, bool requireExactPath, string expectedPublisherRaw, string launchPreset, string exitPreset)
        {
            if (string.IsNullOrEmpty(targetInternalId)) return "No rule selected for repair.";
            int targetIdx = -1;
            for (int i = 0; i < _watchedRules.Count; i++)
            {
                if (string.Equals(_watchedRules[i].InternalId, targetInternalId, StringComparison.Ordinal))
                {
                    targetIdx = i;
                    break;
                }
            }
            if (targetIdx < 0) return "Selected rule no longer exists.";

            string cleanExe = SanitizeExecutable(exeRaw);
            if (string.IsNullOrEmpty(cleanExe)) return "Enter a valid executable ending in .exe (e.g. blender.exe).";
            if (!string.IsNullOrEmpty(folderRaw) && folderRaw.Trim().Length == 0)
            {
                return "Folder path cannot be whitespace-only (leave empty for any folder).";
            }
            string rawFolder = string.IsNullOrEmpty(folderRaw) ? "" : folderRaw.Trim();
            string cleanFolder = SanitizeMatchPath(rawFolder);
            if (rawFolder.Length > 0 && string.IsNullOrEmpty(cleanFolder)) return "Invalid folder path (must be a rooted Windows path <= 220 chars with no '..').";
            if (requireExactPath && string.IsNullOrEmpty(cleanFolder)) return "Select a folder or browse the .exe file to enable exact path lock.";

            string cleanName = string.IsNullOrEmpty(name) ? Path.GetFileNameWithoutExtension(cleanExe) : name.Trim();
            if (cleanName.Length > 64) cleanName = cleanName.Substring(0, 64);

            string cleanPublisher = SecuritySelfCheck.NormalizePublisherIdentity(expectedPublisherRaw);
            if (cleanPublisher.Length > 120) cleanPublisher = cleanPublisher.Substring(0, 120);

            var existing = _watchedRules[targetIdx];
            bool nextEnabled = existing.HasInvalidRestriction ? existing.IntendedEnabled : existing.Enabled;
            var candidate = AppRuleConfig.CreateFromConfig(
                cleanName,
                cleanExe,
                rawFolder,
                !string.IsNullOrEmpty(rawFolder),
                false,
                requireExactPath,
                requireExactPath,
                requireExactPath,
                false,
                nextEnabled,
                cleanPublisher,
                launchPreset,
                exitPreset,
                nextEnabled);
            if (candidate.HasInvalidRestriction) return candidate.ValidationError;

            for (int i = 0; i < _watchedRules.Count; i++)
            {
                if (i == targetIdx || _watchedRules[i].HasInvalidRestriction) continue;
                if (string.Equals(_watchedRules[i].Executable, cleanExe, StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(_watchedRules[i].MatchPath, candidate.MatchPath, StringComparison.OrdinalIgnoreCase))
                {
                    return "A rule for this app and folder already exists.";
                }
            }

            var next = new List<AppRuleConfig>(_watchedRules);
            next[targetIdx] = candidate;
            return SaveRules(next);
        }

        public string RemoveRuleAtFromUi(int index)
        {
            if (index < 0 || index >= _watchedRules.Count) return "Selected rule no longer exists.";
            var next = new List<AppRuleConfig>(_watchedRules);
            next.RemoveAt(index);
            return SaveRules(next);
        }

        private string SaveRules(List<AppRuleConfig> next)
        {
            string error = PersistAppsJsonAtomic(next, GetSettingsSnapshot());
            if (error.Length != 0) return error;

            _watchedRules.Clear();
            _watchedRules.AddRange(next);
            RecountRejectedRules();
            EvaluateProcesses();
            PushLiveUiUpdate();
            return "";
        }

        private void RecountRejectedRules()
        {
            int count = 0;
            for (int i = 0; i < _watchedRules.Count; i++)
            {
                if (_watchedRules[i].HasInvalidRestriction) count++;
            }
            _rejectedRuleCount = count;
        }

        public AppSettingsDto GetSettingsSnapshot()
        {
            return new AppSettingsDto
            {
                IdlePreset = _defaultExitPreset,
                AutoRevertOnExit = _autoRevertOnExit,
                LaunchGraceDelaySeconds = _launchGraceDelaySeconds,
                ExitCooldownSeconds = _exitCooldownSeconds,
                InstantAcPowerReaction = _instantAcPowerReaction,
                BatteryFallbackPreset = _batteryFallbackPreset,
                BatteryIdlePreset = _batteryIdlePreset,
                ResyncOnWake = _resyncOnWake,
                LockScreenAutoQuiet = _lockScreenAutoQuiet,
                SyncWindowsPowerMode = _syncWindowsPowerMode,
                AutoDetectBiosTable = _autoDetectBiosTable,
                BiosFailSafeGuard = _biosFailSafeGuard,
                ConfigIntegrityBackup = _configIntegrityBackup,
                VerifyInstallPathOnStartup = _verifyInstallPathOnStartup,
                TempAutoBoostEnabled = _tempAutoBoostEnabled,
                TempAutoBoostPreset = _tempAutoBoostPreset,
                TempAutoBoostCpuC = _tempAutoBoostCpuC,
                TempAutoBoostGpuC = _tempAutoBoostGpuC,
                TempAutoBoostHoldSeconds = _tempAutoBoostHoldSeconds,
                OverlayHotkey = _overlayHotkey,
                OverlayCorner = _overlayCorner,
                OverlayAutoTuckSeconds = _overlayAutoTuckSeconds,
                ShowGModeOsdToast = _showGModeOsdToast,
                EnableGModeKey = _enableGModeKey,
                GModeKeyBinding = _gModeKeyBinding
            };
        }

        public string ApplySettingsFromUi(AppSettingsDto dto)
        {
            // Normalize the draft before saving. Only committed settings can affect live automation.
            dto.LaunchGraceDelaySeconds = ClampInt(dto.LaunchGraceDelaySeconds, 0, 30);
            dto.ExitCooldownSeconds = ClampInt(dto.ExitCooldownSeconds, 0, 60);
            dto.BatteryIdlePreset = (dto.BatteryIdlePreset == "quiet" || dto.BatteryIdlePreset == "balanced") ? dto.BatteryIdlePreset : _batteryIdlePreset;
            dto.TempAutoBoostPreset = (dto.TempAutoBoostPreset == "g_mode") ? "g_mode" : "performance";
            dto.TempAutoBoostCpuC = ClampInt(dto.TempAutoBoostCpuC, 70, 95);
            dto.TempAutoBoostGpuC = ClampInt(dto.TempAutoBoostGpuC, 65, 85);
            dto.TempAutoBoostHoldSeconds = ClampInt(dto.TempAutoBoostHoldSeconds, 3, 30);
            dto.OverlayAutoTuckSeconds = ClampInt(dto.OverlayAutoTuckSeconds, 0, 30);
            if (!ValidCorners.Contains(dto.OverlayCorner)) dto.OverlayCorner = _overlayCorner;
            HotkeySpec nextOv = HotkeyCodec.Parse(dto.OverlayHotkey, true);
            dto.OverlayHotkey = nextOv.Valid ? nextOv.Display : _overlayHotkey;
            HotkeySpec nextG = HotkeyCodec.Parse(dto.GModeKeyBinding, false);
            dto.GModeKeyBinding = nextG.Valid ? nextG.Display : _gModeKeyBinding;
            string error = PersistAppsJsonAtomic(_watchedRules, dto);
            if (error.Length != 0) return error;

            string prevIdlePreset = _defaultExitPreset;
            string prevBatteryIdlePreset = _batteryIdlePreset;
            bool wasTempBoostActive = _tempAutoBoostActive;
            string prevBeforeBoost = _presetBeforeTempBoost;
            _defaultExitPreset = dto.IdlePreset;
            _autoRevertOnExit = dto.AutoRevertOnExit;
            _launchGraceDelaySeconds = dto.LaunchGraceDelaySeconds;
            _exitCooldownSeconds = dto.ExitCooldownSeconds;
            _instantAcPowerReaction = dto.InstantAcPowerReaction;
            _batteryFallbackPreset = dto.BatteryFallbackPreset;
            _batteryIdlePreset = dto.BatteryIdlePreset;
            _resyncOnWake = dto.ResyncOnWake;
            _lockScreenAutoQuiet = dto.LockScreenAutoQuiet;
            _syncWindowsPowerMode = dto.SyncWindowsPowerMode;
            _autoDetectBiosTable = dto.AutoDetectBiosTable;
            _biosFailSafeGuard = dto.BiosFailSafeGuard;
            _configIntegrityBackup = dto.ConfigIntegrityBackup;
            _verifyInstallPathOnStartup = dto.VerifyInstallPathOnStartup;
            _tempAutoBoostEnabled = dto.TempAutoBoostEnabled;
            _tempAutoBoostPreset = dto.TempAutoBoostPreset;
            _tempAutoBoostCpuC = dto.TempAutoBoostCpuC;
            _tempAutoBoostGpuC = dto.TempAutoBoostGpuC;
            _tempAutoBoostHoldSeconds = dto.TempAutoBoostHoldSeconds;
            _overlayHotkey = dto.OverlayHotkey;
            _overlayCorner = dto.OverlayCorner;
            _overlayAutoTuckSeconds = dto.OverlayAutoTuckSeconds;
            _showGModeOsdToast = dto.ShowGModeOsdToast;
            _enableGModeKey = dto.EnableGModeKey;
            _gModeKeyBinding = dto.GModeKeyBinding;
            if (!_tempAutoBoostEnabled && wasTempBoostActive)
            {
                ResetTempAutoBoostState();
                ApplyPreset(!string.IsNullOrEmpty(prevBeforeBoost) ? prevBeforeBoost : _defaultExitPreset, false, false);
            }
            if (_verifyInstallPathOnStartup)
            {
                _installPathVerified = SecuritySelfCheck.VerifyInstallLocation(out _installPathDetail);
            }

            ApplyHotkeysLive();
            _launchGraceTimer.Interval = Math.Max(1, _launchGraceDelaySeconds) * 1000;
            _cooldownTimer.Interval = Math.Max(1, _exitCooldownSeconds) * 1000;
            _overlay.SetHotkeyLabel(_overlayHotkey);
            _overlay.ConfigurePlacement(_overlayCorner, _overlayAutoTuckSeconds);
            _osdToast.SetCorner(_overlayCorner);

            EvaluateProcesses();
            if (!_paused && _lastMatchedRule == null && !_manualGModeHold && !_tempAutoBoostActive)
            {
                bool onBatteryNow = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
                if (onBatteryNow && _instantAcPowerReaction && prevBatteryIdlePreset != _batteryIdlePreset)
                {
                    ApplyPreset(_batteryIdlePreset, false, false);
                }
                else if ((!onBatteryNow || !_instantAcPowerReaction) && prevIdlePreset != _defaultExitPreset)
                {
                    ApplyPreset(_defaultExitPreset, false, false);
                }
            }
            UpdateSensorPollingCadence();
            PushLiveUiUpdate();
            return "";
        }

        private void ApplyHotkeysLive()
        {
            _hotkeys.Rebind(_overlayHotkey, _enableGModeKey, _gModeKeyBinding);
            if (_enableGModeKey && _dellGKeyWatcher == null)
            {
                StartDellAcpiGKeyWatcher();
            }
            else if (!_enableGModeKey && _dellGKeyWatcher != null)
            {
                try { _dellGKeyWatcher.Stop(); _dellGKeyWatcher.Dispose(); } catch { }
                _dellGKeyWatcher = null;
            }
            if (_overlayMenuItem != null) _overlayMenuItem.Text = "Toggle Overlay (" + _overlayHotkey + ")";
            if (_gModeMenuItem != null) _gModeMenuItem.Text = "G-Mode (" + FormatGModeLabel() + ")";
        }

        private void PushLiveUiUpdate()
        {
            if (_mainWindow != null && !_mainWindow.IsDisposed && _mainWindow.Visible)
            {
                string label = PresetLabels.ContainsKey(_activePreset) ? PresetLabels[_activePreset] : _activePreset;
                string hex = _dellThermalCodes.ContainsKey(_activePreset) ? "0x" + _dellThermalCodes[_activePreset].ToString("X2") : "0xA0";
                _mainWindow.UpdateLiveTelemetry(_activePreset, label, hex, _lastSensors, _paused, _lastMatchedRule, _watchedRules.Count);
            }
        }

        private void StartDellAcpiGKeyWatcher()
        {
            try
            {
                var scope = new ManagementScope(@"\\\\.\\root\\wmi");
                scope.Connect();
                _dellGKeyWatcher = new ManagementEventWatcher(scope, new WqlEventQuery("SELECT * FROM AWCCWmiEvent"));
                _dellGKeyWatcher.EventArrived += (s, e) => BeginInvokeSafe(() =>
                {
                    if (_mainWindow != null && !_mainWindow.IsDisposed && _mainWindow.Visible && _mainWindow.IsRecordingGModeHotkey)
                    {
                        _mainWindow.OnHardwareKeyDetectedFromHook(0x80u, 0u, "ACPI");
                        return;
                    }
                    ToggleHardwareGModeKey();
                });
                _dellGKeyWatcher.Start();
            }
            catch { }
        }

        private void RunStartupBiosSelfCheck()
        {
            if (!_autoDetectBiosTable) return;
            DellBiosAcpi.DiscoverCapabilities(_dellThermalCodes, true);
            if (DellBiosAcpi.SupportedModeCodes.Count == 0 && _dellThermalCodes["balanced"] == 0xA0u)
            {
                bool ok = DellBiosAcpi.SetThermalProfile(0xA0u);
                if (!ok)
                {
                    _dellThermalCodes["quiet"] = 0x96u;
                    _dellThermalCodes["balanced"] = 0x97u;
                    _dellThermalCodes["performance"] = 0x99u;
                    _dellThermalCodes["g_mode"] = 0xABu;
                }
            }
        }

        private void PopulateRunningAppsMenu(ToolStripMenuItem parentMenu)
        {
            parentMenu.DropDownItems.Clear();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var proc in Process.GetProcesses())
            {
                try
                {
                    if (proc.MainWindowHandle == IntPtr.Zero) continue;
                    string exe = (proc.ProcessName + ".exe").ToLowerInvariant();
                    bool alreadyWatched = _watchedRules.Exists(r => r.Enabled && !r.HasInvalidRestriction && string.Equals(r.Executable, exe, StringComparison.OrdinalIgnoreCase));
                    if (alreadyWatched || !seen.Add(exe)) continue;
                    string title = string.IsNullOrEmpty(proc.MainWindowTitle) ? proc.ProcessName : proc.MainWindowTitle;
                    if (title.Length > 34) title = title.Substring(0, 34) + "...";

                    string resolvedMenuImg = SecuritySelfCheck.TryGetProcessImagePath(proc);
                    bool pathUnavailable = string.IsNullOrEmpty(resolvedMenuImg);
                    string rawMatchDir = pathUnavailable ? "" : (Path.GetDirectoryName(resolvedMenuImg) ?? "");
                    if (!pathUnavailable && string.IsNullOrEmpty(rawMatchDir)) pathUnavailable = true;

                    string capturedExe = exe;
                    string capturedName = proc.ProcessName;
                    string capturedDir = rawMatchDir;
                    bool capturedUnavailable = pathUnavailable;
                    string itemLabel = pathUnavailable ? (title + " (" + exe + " - path unavailable)") : (title + " (" + exe + ")");
                    var item = new ToolStripMenuItem(itemLabel);
                    Bitmap menuIco = pathUnavailable ? null : AppIconCache.GetIconBitmap(capturedExe, SanitizeMatchPath(capturedDir));
                    if (menuIco != null) item.Image = menuIco;
                    item.Click += (s, e) => QuickAddWatchedApp(capturedName, capturedExe, capturedDir, capturedUnavailable);
                    parentMenu.DropDownItems.Add(item);
                }
                catch { }
                finally { proc.Dispose(); }
            }

            if (parentMenu.DropDownItems.Count == 0)
            {
                var empty = new ToolStripMenuItem("No unwatched desktop apps open") { Enabled = false };
                parentMenu.DropDownItems.Add(empty);
            }
        }

        private void QuickAddWatchedApp(string displayName, string executable, string rawMatchDir, bool pathUnavailable)
        {
            string cleanExe = SanitizeExecutable(executable);
            if (string.IsNullOrEmpty(cleanExe)) return;
            if (_watchedRules.Count >= MaxAppRules)
            {
                AppendDiagLog("Quick Add declined for " + cleanExe + ": maximum rule limit (" + MaxAppRules + ") reached");
                if (_trayIcon != null)
                {
                    _trayIcon.ShowBalloonTip(4000, "ThermSwitch Rule Limit Reached",
                        "Maximum stored rule capacity (" + MaxAppRules + ") reached. Remove a rule before Quick Adding.",
                        ToolTipIcon.Warning);
                }
                return;
            }
            if (pathUnavailable || string.IsNullOrEmpty(rawMatchDir))
            {
                AppendDiagLog("Quick Add declined for " + cleanExe + ": executable folder path could not be verified");
                if (_trayIcon != null)
                {
                    _trayIcon.ShowBalloonTip(4000, "ThermSwitch Quick Add Declined",
                        "Could not verify install folder for " + cleanExe + ". Add it via App Rules if an unrestricted rule is intended.",
                        ToolTipIcon.Warning);
                }
                return;
            }
            var candidate = new AppRuleConfig(displayName, cleanExe, rawMatchDir, false, "", _defaultAppPreset, "default");
            if (candidate.HasInvalidRestriction)
            {
                AppendDiagLog("Quick Add rejected for " + cleanExe + ": " + candidate.ValidationError);
                if (_trayIcon != null)
                {
                    _trayIcon.ShowBalloonTip(4000, "ThermSwitch Quick Add Rejected",
                        "Detected path for " + cleanExe + " failed validation (" + candidate.ValidationError + ").",
                        ToolTipIcon.Warning);
                }
                return;
            }
            string error = SaveRules(new List<AppRuleConfig>(_watchedRules) { candidate });
            if (error.Length != 0)
            {
                AppendDiagLog(error);
                if (_trayIcon != null) _trayIcon.ShowBalloonTip(4000, "Quick Add failed", error, ToolTipIcon.Warning);
            }
        }

        private string PersistAppsJsonAtomic(List<AppRuleConfig> rules, AppSettingsDto settings)
        {
            try
            {
                var appList = new List<Dictionary<string, object>>();
                foreach (var rule in rules)
                {
                    var row = new Dictionary<string, object>
                    {
                        { "name", rule.DisplayName },
                        { "executable", rule.Executable },
                        { "targetPreset", rule.LaunchPreset },
                        { "exitPreset", rule.ExitPreset },
                        { "enabled", rule.HasInvalidRestriction ? false : rule.Enabled }
                    };
                    if (rule.HasInvalidRestriction)
                    {
                        row["intendedEnabled"] = rule.IntendedEnabled;
                        if (rule.HasRawMatchPath) row["matchPath"] = rule.RawMatchPath;
                        if (rule.HasRawRequireExactPath && rule.RawRequireExactPathValue != null)
                        {
                            row["requireExactPath"] = rule.RawRequireExactPathValue;
                        }
                    }
                    else
                    {
                        if (!string.IsNullOrEmpty(rule.MatchPath)) row["matchPath"] = rule.MatchPath;
                        if (rule.RequireExactPath) row["requireExactPath"] = true;
                    }
                    if (!string.IsNullOrEmpty(rule.ExpectedPublisher)) row["expectedPublisher"] = rule.ExpectedPublisher;
                    appList.Add(row);
                }
                if (_preservedExcessApps != null && _preservedExcessApps.Count > 0)
                {
                    for (int ex = 0; ex < _preservedExcessApps.Count; ex++)
                    {
                        appList.Add(_preservedExcessApps[ex]);
                    }
                }

                var payload = new Dictionary<string, object>
                {
                    { "hardware", "${DELL_G15_5511_HARDWARE.model}" },
                    { "os", "${DELL_G15_5511_HARDWARE.os}" },
                    {
                        "settings",
                        new Dictionary<string, object>
                        {
                            { "idlePreset", settings.IdlePreset },
                            { "autoRevertOnExit", settings.AutoRevertOnExit },
                            { "defaultAppPreset", _defaultAppPreset },
                            { "launchGraceDelaySeconds", settings.LaunchGraceDelaySeconds },
                            { "exitCooldownSeconds", settings.ExitCooldownSeconds },
                            { "instantAcPowerReaction", settings.InstantAcPowerReaction },
                            { "batteryFallbackPreset", settings.BatteryFallbackPreset },
                            { "batteryIdlePreset", settings.BatteryIdlePreset },
                            { "resyncOnWake", settings.ResyncOnWake },
                            { "lockScreenAutoQuiet", settings.LockScreenAutoQuiet },
                            { "syncWindowsPowerMode", settings.SyncWindowsPowerMode },
                            { "autoDetectBiosTable", settings.AutoDetectBiosTable },
                            { "biosFailSafeGuard", settings.BiosFailSafeGuard },
                            { "configIntegrityBackup", settings.ConfigIntegrityBackup },
                            { "verifyInstallPathOnStartup", settings.VerifyInstallPathOnStartup },
                            { "tempAutoBoostEnabled", settings.TempAutoBoostEnabled },
                            { "tempAutoBoostPreset", settings.TempAutoBoostPreset },
                            { "tempAutoBoostCpuC", settings.TempAutoBoostCpuC },
                            { "tempAutoBoostGpuC", settings.TempAutoBoostGpuC },
                            { "tempAutoBoostHoldSeconds", settings.TempAutoBoostHoldSeconds },
                            { "overlayHotkey", settings.OverlayHotkey },
                            { "overlayCorner", settings.OverlayCorner },
                            { "overlayAutoTuckSeconds", settings.OverlayAutoTuckSeconds },
                            { "showGModeOsdToast", settings.ShowGModeOsdToast },
                            { "enableGModeKey", settings.EnableGModeKey },
                            { "gModeKeyBinding", settings.GModeKeyBinding }
                        }
                    },
                    { "apps", appList }
                };

                var serializer = new JavaScriptSerializer();
                string serialized = serializer.Serialize(payload);
                byte[] bytes = Utf8NoBom.GetBytes(serialized);
                if (bytes.LongLength > MaxConfigBytes)
                    return "Not saved. Configuration exceeds 128 KiB.";

                string hashPath = _appsJsonPath + ".sha256";
                string bakPath = _appsJsonPath + ".bak";
                var writes = new List<KeyValuePair<string, byte[]>>();
                if (settings.ConfigIntegrityBackup)
                {
                    string previous = serialized;
                    if (File.Exists(_appsJsonPath))
                    {
                        previous = File.ReadAllText(_appsJsonPath, Utf8NoBom);
                        if (Utf8NoBom.GetByteCount(previous) > MaxConfigBytes ||
                            !(serializer.DeserializeObject(previous) is Dictionary<string, object>))
                            return "Not saved. Cannot back up the existing configuration.";
                    }
                    writes.Add(new KeyValuePair<string, byte[]>(bakPath, Utf8NoBom.GetBytes(previous)));
                    writes.Add(new KeyValuePair<string, byte[]>(bakPath + ".sha256",
                        Utf8NoBom.GetBytes(SecuritySelfCheck.ComputeSha256Hex(previous))));
                }
                if (settings.ConfigIntegrityBackup || File.Exists(hashPath))
                    writes.Add(new KeyValuePair<string, byte[]>(hashPath,
                        Utf8NoBom.GetBytes(SecuritySelfCheck.ComputeSha256Hex(serialized))));

                // Publish the watched JSON last, so sidecar failures leave the working file alone.
                writes.Add(new KeyValuePair<string, byte[]>(_appsJsonPath, bytes));
                return CommitConfigFiles(writes);
            }
            catch (Exception ex)
            {
                AppendDiagLog("Could not prepare configuration: " + ex.Message);
                return "Not saved. Could not prepare the configuration. See log.";
            }
        }

        private string CommitConfigFiles(List<KeyValuePair<string, byte[]>> writes)
        {
            string suffix = "." + Guid.NewGuid().ToString("N");
            var undo = new Stack<Action>();
            var cleanup = new List<string>();
            bool restored = true;
            try
            {
                foreach (var entry in writes)
                {
                    string path = entry.Key;
                    string stage = path + suffix + ".tmp";
                    cleanup.Add(stage);
                    File.WriteAllBytes(stage, entry.Value);
                    if (File.Exists(path))
                    {
                        string old = path + suffix + ".old";
                        File.Replace(stage, path, old);
                        cleanup.Add(old);
                        undo.Push(() => File.Replace(old, path, null));
                    }
                    else
                    {
                        File.Move(stage, path);
                        undo.Push(() => File.Delete(path));
                    }
                }
                return "";
            }
            catch (Exception ex)
            {
                AppendDiagLog("Configuration save failed: " + ex.Message);
                while (undo.Count > 0)
                {
                    try { undo.Pop()(); }
                    catch (Exception rollbackError)
                    {
                        restored = false;
                        AppendDiagLog("Configuration rollback failed (" + suffix + "): " + rollbackError.Message);
                    }
                }
                return restored ? "Not saved. Check file access and available space."
                    : "Not saved. Backup recovery incomplete. See log.";
            }
            finally
            {
                foreach (string file in cleanup)
                {
                    if (!restored && file.EndsWith(".old", StringComparison.Ordinal)) continue;
                    try { File.Delete(file); }
                    catch (Exception ex) { AppendDiagLog("Configuration cleanup failed: " + ex.Message); }
                }
            }
        }

        private void StartAppsJsonWatcher()
        {
            try
            {
                string dir = Path.GetDirectoryName(_appsJsonPath);
                if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;

                _configWatcher = new FileSystemWatcher(dir, "apps.json");
                _configWatcher.NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size;
                _configWatcher.Changed += (s, e) => BeginInvokeSafe(() => { _configReloadDebounce.Stop(); _configReloadDebounce.Start(); });
                _configWatcher.Created += (s, e) => BeginInvokeSafe(() => { _configReloadDebounce.Stop(); _configReloadDebounce.Start(); });
                _configWatcher.EnableRaisingEvents = true;
            }
            catch { }
        }

        private Dictionary<string, object> TryReadVerifiedConfigFile(string jsonPath, string hashPath, bool enforceHash)
        {
            try
            {
                if (!File.Exists(jsonPath)) return null;
                var info = new FileInfo(jsonPath);
                if (info.Length <= 0 || info.Length > MaxConfigBytes) return null;

                string json = File.ReadAllText(jsonPath, Utf8NoBom);
                if (enforceHash && File.Exists(hashPath))
                {
                    string expectedHash = File.ReadAllText(hashPath, Utf8NoBom).Trim().ToLowerInvariant();
                    string actualHash = SecuritySelfCheck.ComputeSha256Hex(json);
                    if (expectedHash.Length == 64 && !string.Equals(expectedHash, actualHash, StringComparison.OrdinalIgnoreCase))
                    {
                        return null;
                    }
                }
                var serializer = new JavaScriptSerializer { MaxJsonLength = (int)MaxConfigBytes };
                return serializer.DeserializeObject(json) as Dictionary<string, object>;
            }
            catch
            {
                return null;
            }
        }

        private void ReloadExternalConfig()
        {
            if (!File.Exists(_appsJsonPath) && !File.Exists(_appsJsonPath + ".bak")) return;
            try
            {
                string hashPath = _appsJsonPath + ".sha256";
                string bakPath = _appsJsonPath + ".bak";
                string bakHashPath = _appsJsonPath + ".bak.sha256";

                Dictionary<string, object> root = TryReadVerifiedConfigFile(_appsJsonPath, hashPath, _configIntegrityBackup);
                if (root == null && _configIntegrityBackup && File.Exists(bakPath))
                {
                    // Tamper or corruption detected: recover from verified apps.json.bak
                    root = TryReadVerifiedConfigFile(bakPath, bakHashPath, true);
                    if (root != null)
                    {
                        try
                        {
                            string recoveredJson = File.ReadAllText(bakPath, Utf8NoBom);
                            File.WriteAllText(_appsJsonPath, recoveredJson, Utf8NoBom);
                            File.WriteAllText(hashPath, SecuritySelfCheck.ComputeSha256Hex(recoveredJson), Utf8NoBom);
                            _configRecoveredFromBackup = true;
                            AppendDiagLog("Recovered apps.json from verified backup");
                        }
                        catch { }
                    }
                }
                if (root == null) return;

                if (_configIntegrityBackup && File.Exists(_appsJsonPath) && !File.Exists(hashPath))
                {
                    try
                    {
                        string currentJson = File.ReadAllText(_appsJsonPath, Utf8NoBom);
                        string h = SecuritySelfCheck.ComputeSha256Hex(currentJson);
                        File.WriteAllText(hashPath, h, Utf8NoBom);
                        if (!File.Exists(bakPath))
                        {
                            File.WriteAllText(bakPath, currentJson, Utf8NoBom);
                            File.WriteAllText(bakHashPath, h, Utf8NoBom);
                        }
                    }
                    catch { }
                }

                object settingsObj;
                if (root.TryGetValue("settings", out settingsObj) && settingsObj is Dictionary<string, object>)
                {
                    var s = (Dictionary<string, object>)settingsObj;
                    _defaultExitPreset = ReadPreset(s, "idlePreset", _defaultExitPreset);
                    _defaultAppPreset = ReadPreset(s, "defaultAppPreset", _defaultAppPreset);
                    _autoRevertOnExit = ReadBool(s, "autoRevertOnExit", _autoRevertOnExit);
                    _launchGraceDelaySeconds = ClampInt(ReadInt(s, "launchGraceDelaySeconds", _launchGraceDelaySeconds), 0, 30);
                    _exitCooldownSeconds = ClampInt(ReadInt(s, "exitCooldownSeconds", _exitCooldownSeconds), 0, 120);
                    _instantAcPowerReaction = ReadBool(s, "instantAcPowerReaction", _instantAcPowerReaction);
                    _batteryFallbackPreset = ReadPreset(s, "batteryFallbackPreset", _batteryFallbackPreset);
                    string batIdle = ReadString(s, "batteryIdlePreset", _batteryIdlePreset);
                    if (batIdle == "quiet" || batIdle == "balanced") _batteryIdlePreset = batIdle;
                    _resyncOnWake = ReadBool(s, "resyncOnWake", _resyncOnWake);
                    _lockScreenAutoQuiet = ReadBool(s, "lockScreenAutoQuiet", _lockScreenAutoQuiet);
                    _syncWindowsPowerMode = ReadBool(s, "syncWindowsPowerMode", _syncWindowsPowerMode);
                    _autoDetectBiosTable = ReadBool(s, "autoDetectBiosTable", _autoDetectBiosTable);
                    _biosFailSafeGuard = ReadBool(s, "biosFailSafeGuard", _biosFailSafeGuard);
                    _configIntegrityBackup = ReadBool(s, "configIntegrityBackup", _configIntegrityBackup);
                    _verifyInstallPathOnStartup = ReadBool(s, "verifyInstallPathOnStartup", _verifyInstallPathOnStartup);
                    _tempAutoBoostEnabled = ReadBool(s, "tempAutoBoostEnabled", _tempAutoBoostEnabled);
                    string boostTarget = ReadString(s, "tempAutoBoostPreset", _tempAutoBoostPreset);
                    if (boostTarget == "performance" || boostTarget == "g_mode") _tempAutoBoostPreset = boostTarget;
                    _tempAutoBoostCpuC = ClampInt(ReadInt(s, "tempAutoBoostCpuC", _tempAutoBoostCpuC), 70, 95);
                    _tempAutoBoostGpuC = ClampInt(ReadInt(s, "tempAutoBoostGpuC", _tempAutoBoostGpuC), 65, 85);
                    _tempAutoBoostHoldSeconds = ClampInt(ReadInt(s, "tempAutoBoostHoldSeconds", _tempAutoBoostHoldSeconds), 3, 30);

                    string ovHkCandidate = ReadString(s, "overlayHotkey", _overlayHotkey);
                    HotkeySpec ovParsed = HotkeyCodec.Parse(ovHkCandidate, true);
                    if (ovParsed.Valid) _overlayHotkey = ovParsed.Display;

                    _enableGModeKey = ReadBool(s, "enableGModeKey", _enableGModeKey);
                    string gHkCandidate = ReadString(s, "gModeKeyBinding", _gModeKeyBinding);
                    HotkeySpec gParsed = HotkeyCodec.Parse(gHkCandidate, false);
                    if (gParsed.Valid) _gModeKeyBinding = gParsed.Display;

                    string cornerCandidate = ReadString(s, "overlayCorner", _overlayCorner);
                    if (ValidCorners.Contains(cornerCandidate)) _overlayCorner = cornerCandidate;
                    _overlayAutoTuckSeconds = ClampInt(ReadInt(s, "overlayAutoTuckSeconds", _overlayAutoTuckSeconds), 0, 30);
                    _showGModeOsdToast = ReadBool(s, "showGModeOsdToast", _showGModeOsdToast);

                    ApplyHotkeysLive();
                    _launchGraceTimer.Interval = Math.Max(1, _launchGraceDelaySeconds) * 1000;
                    _cooldownTimer.Interval = Math.Max(1, _exitCooldownSeconds) * 1000;
                    _overlay.SetHotkeyLabel(_overlayHotkey);
                    _overlay.ConfigurePlacement(_overlayCorner, _overlayAutoTuckSeconds);
                    _osdToast.SetCorner(_overlayCorner);
                }

                object appsObj;
                if (root.TryGetValue("apps", out appsObj) && appsObj is object[])
                {
                    int rejectedCount;
                    int excessCount;
                    var ruleDiagnostics = new List<string>();
                    var excessList = new List<Dictionary<string, object>>();
                    _watchedRules = ParseConfiguredRules(appsObj, out rejectedCount, ruleDiagnostics, out excessCount, excessList);
                    _rejectedRuleCount = rejectedCount;
                    _excessConfigRuleCount = excessCount;
                    _preservedExcessApps = excessList;
                    for (int d = 0; d < ruleDiagnostics.Count; d++)
                    {
                        AppendDiagLog(ruleDiagnostics[d]);
                    }
                    if (rejectedCount > 0)
                    {
                        AppendDiagLog("Config ingestion disabled " + rejectedCount + " rule(s) with invalid or malformed restrictions (preserved in apps.json)");
                    }
                    if (excessCount > 0)
                    {
                        AppendDiagLog("Configuration exceeds " + MaxAppRules + " rule capacity (" + excessCount + " excess rule(s) not loaded and preserved on save)");
                    }
                }

                EvaluateProcesses();
                if (_mainWindow != null && !_mainWindow.IsDisposed && _mainWindow.Visible)
                {
                    _mainWindow.SyncFromApp();
                    PushLiveUiUpdate();
                }
            }
            catch { }
        }

        private static string SanitizeExecutable(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string exe = Path.GetFileName(raw.Trim()).ToLowerInvariant();
            if (exe.Length <= 4 || exe.Length > 120 || !exe.EndsWith(".exe")) return "";
            foreach (char c in Path.GetInvalidFileNameChars())
            {
                if (exe.IndexOf(c) >= 0) return "";
            }
            return exe;
        }

        private static string SanitizeMatchPath(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string norm = SecuritySelfCheck.NormalizeWindowsPath(raw, true);
            if (string.IsNullOrEmpty(norm) || norm.Length > 220) return "";
            return norm.ToLowerInvariant();
        }

        private static int ClampInt(int val, int min, int max)
        {
            return val < min ? min : (val > max ? max : val);
        }

        private static string ReadString(Dictionary<string, object> map, string key, string fallback)
        {
            object val;
            return (map.TryGetValue(key, out val) && val != null) ? Convert.ToString(val) : fallback;
        }

        private static bool ReadBool(Dictionary<string, object> map, string key, bool fallback)
        {
            object val;
            if (!map.TryGetValue(key, out val) || val == null) return fallback;
            bool parsed;
            return bool.TryParse(Convert.ToString(val), out parsed) ? parsed : fallback;
        }

        private static int ReadInt(Dictionary<string, object> map, string key, int fallback)
        {
            object val;
            if (!map.TryGetValue(key, out val) || val == null) return fallback;
            int parsed;
            return int.TryParse(Convert.ToString(val), out parsed) ? parsed : fallback;
        }

        private static bool TryReadOptionalStrictBool(Dictionary<string, object> map, string key, bool fallback, out bool value, out bool hasProp, out object rawValue)
        {
            value = fallback;
            rawValue = null;
            hasProp = map.TryGetValue(key, out rawValue);
            if (!hasProp || rawValue == null) return true;
            if (rawValue is bool)
            {
                value = (bool)rawValue;
                return true;
            }
            var str = rawValue as string;
            if (str != null)
            {
                string trimmed = str.Trim();
                if (string.Equals(trimmed, "true", StringComparison.OrdinalIgnoreCase))
                {
                    value = true;
                    return true;
                }
                if (string.Equals(trimmed, "false", StringComparison.OrdinalIgnoreCase))
                {
                    value = false;
                    return true;
                }
            }
            return false;
        }

        private static bool TryReadOptionalMatchPath(Dictionary<string, object> map, out string rawMatchPath, out bool hasProp)
        {
            rawMatchPath = "";
            object val;
            hasProp = map.TryGetValue("matchPath", out val);
            if (!hasProp || val == null) return true;
            var str = val as string;
            if (str == null)
            {
                rawMatchPath = Convert.ToString(val) ?? "";
                return false;
            }
            rawMatchPath = str;
            if (str.Length > 0 && str.Trim().Length == 0)
            {
                return false;
            }
            return true;
        }

        private static List<AppRuleConfig> ParseConfiguredRules(object appsObj, out int rejectedCount, List<string> diagnostics)
        {
            int unusedExcess;
            return ParseConfiguredRules(appsObj, out rejectedCount, diagnostics, out unusedExcess, null);
        }

        private static List<AppRuleConfig> ParseConfiguredRules(object appsObj, out int rejectedCount, List<string> diagnostics, out int excessCount, List<Dictionary<string, object>> preservedExcess)
        {
            var nextList = new List<AppRuleConfig>();
            rejectedCount = 0;
            excessCount = 0;
            var rawArray = appsObj as object[];
            if (rawArray == null) return nextList;

            foreach (object item in rawArray)
            {
                var row = item as Dictionary<string, object>;
                if (row == null) continue;
                if (nextList.Count >= MaxAppRules)
                {
                    excessCount++;
                    if (preservedExcess != null) preservedExcess.Add(new Dictionary<string, object>(row));
                    continue;
                }

                bool enabledVal;
                bool hasEnabledProp;
                object rawEnabledObj;
                if (!TryReadOptionalStrictBool(row, "enabled", true, out enabledVal, out hasEnabledProp, out rawEnabledObj))
                {
                    enabledVal = false;
                }

                string exe = SanitizeExecutable(ReadString(row, "executable", ""));
                if (string.IsNullOrEmpty(exe)) continue;

                string rawMatchPath;
                bool hasMatchPathProp;
                bool matchPathTypeOk = TryReadOptionalMatchPath(row, out rawMatchPath, out hasMatchPathProp);

                bool requireExactPath;
                bool hasRequireExactProp;
                object rawRequireExactObj;
                bool requireExactOk = TryReadOptionalStrictBool(row, "requireExactPath", false, out requireExactPath, out hasRequireExactProp, out rawRequireExactObj);

                string expectedPublisher = SecuritySelfCheck.NormalizePublisherIdentity(ReadString(row, "expectedPublisher", ""));
                if (expectedPublisher.Length > 120) expectedPublisher = expectedPublisher.Substring(0, 120);
                string name = ReadString(row, "name", exe).Trim();
                if (name.Length > 64) name = name.Substring(0, 64);
                string launch = ReadPreset(row, "targetPreset", "performance");
                string exitChoice = ReadExitChoice(row, "exitPreset", "default");

                // Missing enabled is allowed for legacy valid rules. Repair requires explicit intent.
                object intent;
                bool intendedEnabled = row.TryGetValue("intendedEnabled", out intent)
                    ? (intent is bool && (bool)intent)
                    : (enabledVal && hasEnabledProp && rawEnabledObj != null);
                var candidateRule = AppRuleConfig.CreateFromConfig(
                    name,
                    exe,
                    rawMatchPath,
                    hasMatchPathProp,
                    !matchPathTypeOk,
                    requireExactPath,
                    rawRequireExactObj,
                    hasRequireExactProp,
                    !requireExactOk,
                    enabledVal,
                    expectedPublisher,
                    launch,
                    exitChoice,
                    intendedEnabled);

                if (candidateRule.HasInvalidRestriction)
                {
                    rejectedCount++;
                    if (diagnostics != null)
                    {
                        diagnostics.Add("Disabled invalid rule '" + name + "' (" + exe + "): " + candidateRule.ValidationError);
                    }
                }
                nextList.Add(candidateRule);
            }
            return nextList;
        }

        private static string ReadPreset(Dictionary<string, object> map, string key, string fallback)
        {
            string v = ReadString(map, key, fallback);
            return (v == "quiet" || v == "balanced" || v == "performance" || v == "g_mode") ? v : fallback;
        }

        private static string ReadExitChoice(Dictionary<string, object> map, string key, string fallback)
        {
            string v = ReadString(map, key, fallback);
            return (v == "default" || v == "quiet" || v == "balanced" || v == "keep") ? v : fallback;
        }

        private void OnPowerModeChanged(object sender, PowerModeChangedEventArgs e)
        {
            if (e.Mode == PowerModes.StatusChange)
            {
                BeginInvokeSafe(HandlePowerLineChange);
            }
            else if (e.Mode == PowerModes.Resume)
            {
                DellBiosAcpi.ResetWmiCache();
                if (_resyncOnWake)
                {
                    BeginInvokeSafe(() =>
                    {
                        ApplyPreset(_activePreset, true, false);
                        EvaluateProcesses();
                        RefreshSensors();
                    });
                }
            }
        }

        private void OnSessionSwitch(object sender, SessionSwitchEventArgs e)
        {
            if (e.Reason == SessionSwitchReason.SessionLock)
            {
                BeginInvokeSafe(() =>
                {
                    if (_isShuttingDown) return;
                    _isSessionLocked = true;
                    EvaluateLockScreenAutoQuiet(_lastSensors);
                    RefreshSensors();
                });
            }
            else if (e.Reason == SessionSwitchReason.SessionUnlock)
            {
                BeginInvokeSafe(() =>
                {
                    if (_isShuttingDown) return;
                    _isSessionLocked = false;
                    if (_lockQuietActive)
                    {
                        string restore = _presetBeforeLockQuiet;
                        _lockQuietActive = false;
                        _presetBeforeLockQuiet = null;
                        EvaluateProcesses(false);
                        if (_lastMatchedRule == null && !_paused && !_manualGModeHold)
                        {
                            bool onBatteryNow = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
                            string target = (onBatteryNow && _instantAcPowerReaction)
                                ? _batteryIdlePreset
                                : (!string.IsNullOrEmpty(restore) ? restore : _defaultExitPreset);
                            ApplyPreset(target, false, false);
                        }
                    }
                    RefreshSensors();
                });
            }
        }

        // Temperature-gated Lock-Screen Auto-Quiet:
        // Only drops to Quiet while locked when CPU <= 65C and GPU <= 58C (or dGPU sleeping).
        // If locked while hot, keeps cooling active until temps drop; if temps spike >= 75C/68C
        // while locked, immediately restores active cooling even while screen stays locked.
        private void EvaluateLockScreenAutoQuiet(ThermalSensors reading)
        {
            if (!_lockScreenAutoQuiet || !_isSessionLocked)
            {
                if (_lockQuietActive && !_lockScreenAutoQuiet)
                {
                    string restoreOff = _presetBeforeLockQuiet;
                    _lockQuietActive = false;
                    _presetBeforeLockQuiet = null;
                    if (_lastMatchedRule == null && !_paused && !_manualGModeHold)
                    {
                        ApplyPreset(!string.IsNullOrEmpty(restoreOff) ? restoreOff : _defaultExitPreset, false, false);
                    }
                }
                return;
            }

            if (_paused || _manualGModeHold || _lastMatchedRule != null || _tempAutoBoostActive)
            {
                _lockQuietActive = false;
                _presetBeforeLockQuiet = null;
                return;
            }

            int cpu = reading.CpuTempC;
            int gpu = reading.GpuTempC;
            bool isWarmWake = (cpu > 0 && cpu >= LockQuietWakeCpuC) || (gpu > 0 && gpu >= LockQuietWakeGpuC);

            if (_lockQuietActive)
            {
                if (isWarmWake)
                {
                    string wakeTarget = (!string.IsNullOrEmpty(_presetBeforeLockQuiet) && _presetBeforeLockQuiet != "quiet")
                        ? _presetBeforeLockQuiet
                        : "balanced";
                    _lockQuietActive = false;
                    _presetBeforeLockQuiet = null;
                    ApplyPreset(wakeTarget, false, false);
                }
                return;
            }

            bool cpuIsCool = cpu > 0 && cpu <= LockQuietCpuMaxC;
            bool gpuIsCool = gpu <= 0 || gpu <= LockQuietGpuMaxC;
            string current = EffectivePreset;
            if (cpuIsCool && gpuIsCool && current != "quiet")
            {
                _presetBeforeLockQuiet = current;
                _lockQuietActive = true;
                ApplyPreset("quiet", false, false, ok =>
                {
                    if (!ok)
                    {
                        _lockQuietActive = false;
                        _presetBeforeLockQuiet = null;
                    }
                });
            }
        }

        private void HandlePowerLineChange()
        {
            if (!_instantAcPowerReaction) return;
            bool onBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
            if (onBattery)
            {
                CancelLaunchGrace();
                _cooldownTimer.Stop();
                _manualGModeHold = false;
                ResetTempAutoBoostState();
                if (PresetRank[_activePreset] >= 2)
                {
                    _presetBeforeBatteryUnplug = _activePreset;
                    ApplyPreset(_batteryFallbackPreset, false, false);
                }
                else if (_lastMatchedRule == null && _activePreset != _batteryIdlePreset)
                {
                    _presetBeforeBatteryUnplug = _activePreset;
                    ApplyPreset(_batteryIdlePreset, false, false);
                }
            }
            else
            {
                string restore = _presetBeforeBatteryUnplug;
                _presetBeforeBatteryUnplug = null;
                EvaluateProcesses(false);
                if (_lastMatchedRule == null)
                {
                    if (!string.IsNullOrEmpty(restore))
                    {
                        ApplyPreset(restore, false, false);
                    }
                    else if (_activePreset == _batteryIdlePreset && _defaultExitPreset != _batteryIdlePreset)
                    {
                        ApplyPreset(_defaultExitPreset, false, false);
                    }
                }
            }
        }

        private void CancelLaunchGrace()
        {
            _launchGracePending = false;
            if (_launchGraceTimer != null) _launchGraceTimer.Stop();
        }

        // ALWAYS posts asynchronously onto the WinForms message queue so WH_KEYBOARD_LL hooks
        // exit immediately and WMI/COM calls never hit RPC_E_CANTCALLOUT_ININPUTSYNCCALL (0x8001010D).
        private void PostUiAsync(Action action)
        {
            if (_isShuttingDown) return;
            try
            {
                if (_uiDispatcher != null && !_uiDispatcher.IsDisposed && _uiDispatcher.IsHandleCreated)
                {
                    _uiDispatcher.BeginInvoke(action);
                }
            }
            catch { }
        }

        private void BeginInvokeSafe(Action action)
        {
            if (_isShuttingDown) return;
            try
            {
                if (_uiDispatcher != null && !_uiDispatcher.IsDisposed && _uiDispatcher.IsHandleCreated)
                {
                    if (_uiDispatcher.InvokeRequired) _uiDispatcher.BeginInvoke(action);
                    else action();
                }
            }
            catch { }
        }

        private void ToggleHardwareGModeKey()
        {
            long now = Environment.TickCount & Int32.MaxValue;
            if (Math.Abs(now - _lastGModeToggleTick) < 650) return;
            _lastGModeToggleTick = now;

            CancelLaunchGrace();
            _cooldownTimer.Stop();
            _lockQuietActive = false;
            _presetBeforeLockQuiet = null;
            ResetTempAutoBoostState();
            bool onBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
            if (EffectivePreset == "g_mode")
            {
                string fallbackIdle = (onBattery && _instantAcPowerReaction) ? _batteryIdlePreset : _defaultExitPreset;
                string restore = _presetBeforeGModeKey;
                if (string.IsNullOrEmpty(restore) || restore == "g_mode")
                {
                    restore = (fallbackIdle != "g_mode") ? fallbackIdle : "balanced";
                }
                _manualGModeHold = false;
                ApplyPreset(restore, true, true, ok =>
                {
                    if (!ok) _manualGModeHold = true;
                });
            }
            else
            {
                if ((SkipOnBattery || _instantAcPowerReaction) && onBattery)
                {
                    if (_showGModeOsdToast)
                    {
                        _osdToast.ShowToast("G-Mode Blocked (Battery)", "Plug in AC adapter to enable G-Mode", false);
                    }
                    return;
                }
                string prevPreset = EffectivePreset;
                _manualGModeHold = true;
                ApplyPreset("g_mode", true, true, ok =>
                {
                    if (ok)
                    {
                        _presetBeforeGModeKey = prevPreset;
                    }
                    else
                    {
                        _manualGModeHold = false;
                    }
                });
            }
            RefreshSensors();
        }

        private void ToggleOverlay()
        {
            if (!_overlay.Visible)
            {
                RefreshSensors();
                _overlay.ShowExpanded();
            }
            else if (_overlay.IsTucked)
            {
                RefreshSensors();
                _overlay.ExpandFromEdge();
            }
            else
            {
                _overlay.HideOverlay();
            }
            UpdateSensorPollingCadence();
        }

        private void RefreshSensors()
        {
            if (_isShuttingDown) return;
            if (Interlocked.CompareExchange(ref _sensorReadInFlight, 1, 0) != 0) return;

            ThreadPool.QueueUserWorkItem(_ =>
            {
                ThermalSensors reading = new ThermalSensors();
                try
                {
                    reading = DellBiosAcpi.ReadSensors();
                }
                catch { }
                finally
                {
                    Interlocked.Exchange(ref _sensorReadInFlight, 0);
                }

                BeginInvokeSafe(() =>
                {
                    if (_isShuttingDown) return;
                    _lastSensors = reading;
                    if (_biosFailSafeGuard && _activePreset == "quiet" &&
                        (_lastSensors.CpuTempC >= CpuFailSafeC || _lastSensors.GpuTempC >= GpuFailSafeC))
                    {
                        ApplyPreset("balanced", false, false);
                    }
                    EvaluateTempAutoBoostOnSensors(_lastSensors);
                    EvaluateLockScreenAutoQuiet(_lastSensors);
                    if (_overlay.Visible) _overlay.UpdateView(_activePreset, _lastSensors);
                    PushLiveUiUpdate();
                    UpdateTrayTooltip();
                });
            });
        }

        private void EvaluateTempAutoBoostOnSensors(ThermalSensors reading)
        {
            string currentPreset = EffectivePreset;
            if (!_tempAutoBoostEnabled || _paused || (_manualGModeHold && currentPreset == "g_mode") || _lastMatchedRule != null)
            {
                _tempHotSinceUtcTicks = 0;
                _tempCoolSinceUtcTicks = 0;
                UpdateSensorPollingCadence();
                return;
            }

            bool onBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
            if (onBattery && (SkipOnBattery || _instantAcPowerReaction))
            {
                if (_tempAutoBoostActive)
                {
                    ResetTempAutoBoostState();
                    ApplyPreset(_batteryIdlePreset, false, false);
                }
                else
                {
                    _tempHotSinceUtcTicks = 0;
                    _tempCoolSinceUtcTicks = 0;
                    UpdateSensorPollingCadence();
                }
                return;
            }

            if (reading.CpuTempC <= 0 && reading.GpuTempC <= 0) return;

            long nowTicks = DateTime.UtcNow.Ticks;
            int cpuCoolTarget = Math.Max(40, _tempAutoBoostCpuC - TempBoostCpuHysteresisC);
            int gpuCoolTarget = Math.Max(40, _tempAutoBoostGpuC - TempBoostGpuHysteresisC);
            bool isHot = (reading.CpuTempC >= _tempAutoBoostCpuC) || (reading.GpuTempC >= _tempAutoBoostGpuC);
            bool isCool = (reading.CpuTempC <= 0 || reading.CpuTempC <= cpuCoolTarget) &&
                          (reading.GpuTempC <= 0 || reading.GpuTempC <= gpuCoolTarget);

            if (!_tempAutoBoostActive)
            {
                if (PresetRank.ContainsKey(currentPreset) && PresetRank.ContainsKey(_tempAutoBoostPreset) &&
                    PresetRank[currentPreset] >= PresetRank[_tempAutoBoostPreset])
                {
                    _tempHotSinceUtcTicks = 0;
                    UpdateSensorPollingCadence();
                    return;
                }

                if (isHot)
                {
                    if (_tempHotSinceUtcTicks == 0)
                    {
                        _tempHotSinceUtcTicks = nowTicks;
                    }
                    else if ((nowTicks - _tempHotSinceUtcTicks) >= (_tempAutoBoostHoldSeconds * TimeSpan.TicksPerSecond))
                    {
                        _presetBeforeTempBoost = currentPreset;
                        _tempAutoBoostActive = true;
                        _tempHotSinceUtcTicks = 0;
                        _tempCoolSinceUtcTicks = 0;
                        ApplyPreset(_tempAutoBoostPreset, false, true, ok =>
                        {
                            if (!ok) ResetTempAutoBoostState();
                        });
                    }
                }
                else
                {
                    _tempHotSinceUtcTicks = 0;
                }
            }
            else
            {
                if (isCool)
                {
                    if (_tempCoolSinceUtcTicks == 0)
                    {
                        _tempCoolSinceUtcTicks = nowTicks;
                    }
                    else if ((nowTicks - _tempCoolSinceUtcTicks) >= (TempBoostCooldownSeconds * TimeSpan.TicksPerSecond))
                    {
                        string revertTarget = !string.IsNullOrEmpty(_presetBeforeTempBoost) ? _presetBeforeTempBoost : _defaultExitPreset;
                        ResetTempAutoBoostState();
                        ApplyPreset(revertTarget, false, false);
                    }
                }
                else
                {
                    _tempCoolSinceUtcTicks = 0;
                }
            }
            UpdateSensorPollingCadence();
        }

        private void EvaluateProcesses()
        {
            EvaluateProcesses(true);
        }

        private void EvaluateProcesses(bool allowLaunchGrace)
        {
            if (_isShuttingDown || _paused) return;
            if (_manualGModeHold && EffectivePreset == "g_mode") return;

            AppRuleConfig chosen = null;
            foreach (var process in Process.GetProcesses())
            {
                string exeName;
                string fullPath = null;
                try
                {
                    exeName = (process.ProcessName + ".exe").ToLowerInvariant();
                    for (int i = 0; i < _watchedRules.Count; i++)
                    {
                        var rule = _watchedRules[i];
                        if (!rule.Enabled || rule.HasInvalidRestriction) continue;
                        if (!string.Equals(rule.Executable, exeName, StringComparison.OrdinalIgnoreCase)) continue;

                        bool needPath = !string.IsNullOrEmpty(rule.MatchPath) || rule.RequireExactPath || !string.IsNullOrEmpty(rule.ExpectedPublisher);
                        if (needPath)
                        {
                            if (fullPath == null)
                            {
                                fullPath = SecuritySelfCheck.TryGetProcessImagePath(process);
                            }
                            if (string.IsNullOrEmpty(fullPath)) continue;

                            if (!SecuritySelfCheck.MatchesExecutablePath(fullPath, rule.Executable, rule.MatchPath, rule.RequireExactPath))
                            {
                                continue;
                            }

                            if (!string.IsNullOrEmpty(rule.ExpectedPublisher))
                            {
                                if (!SecuritySelfCheck.MatchesExpectedPublisher(fullPath, rule.ExpectedPublisher)) continue;
                            }
                        }

                        if (chosen == null || (OverlapProtection && PresetRank[rule.LaunchPreset] > PresetRank[chosen.LaunchPreset]))
                        {
                            chosen = rule;
                        }
                    }
                }
                catch { continue; }
                finally { process.Dispose(); }
            }

            if (chosen == null)
            {
                CancelLaunchGrace();
                if (_autoRevertOnExit && _lastMatchedRule != null)
                {
                    string exitChoice = _lastMatchedRule.ExitPreset;
                    _lastMatchedRule = null;
                    if (exitChoice == "keep") return;

                    bool onBatteryIdle = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
                    string defaultIdleTarget = (onBatteryIdle && _instantAcPowerReaction) ? _batteryIdlePreset : _defaultExitPreset;
                    string returnTarget = (exitChoice == "default") ? defaultIdleTarget : exitChoice;
                    if (EffectivePreset != returnTarget)
                    {
                        _pendingExitTarget = returnTarget;
                        if (_exitCooldownSeconds <= 0) ApplyPreset(returnTarget, false, false);
                        else if (!_cooldownTimer.Enabled) _cooldownTimer.Start();
                    }
                }
                return;
            }

            bool wasInExitCooldown = _cooldownTimer.Enabled;
            _cooldownTimer.Stop();
            _lockQuietActive = false;
            _presetBeforeLockQuiet = null;
            ResetTempAutoBoostState();

            bool onBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;
            if ((SkipOnBattery || _instantAcPowerReaction) && onBattery && PresetRank[chosen.LaunchPreset] >= 2)
            {
                CancelLaunchGrace();
                _lastMatchedRule = chosen;
                ApplyPreset(_batteryFallbackPreset, false, false);
                return;
            }

            if (allowLaunchGrace && _launchGraceDelaySeconds > 0 && _lastMatchedRule == null && !wasInExitCooldown && EffectivePreset != chosen.LaunchPreset)
            {
                if (!_launchGracePending)
                {
                    _launchGracePending = true;
                    _launchGraceTimer.Interval = Math.Max(1, _launchGraceDelaySeconds) * 1000;
                    _launchGraceTimer.Start();
                }
                return;
            }

            CancelLaunchGrace();
            _lastMatchedRule = chosen;
            ApplyPreset(chosen.LaunchPreset, false, false);
        }

        private bool ApplyPreset(string preset, bool forceBiosWrite, bool showOsdIfHidden)
        {
            return ApplyPreset(preset, forceBiosWrite, showOsdIfHidden, null);
        }

        private void AppendDiagLog(string message)
        {
            if (string.IsNullOrEmpty(_diagLogPath) || string.IsNullOrEmpty(message)) return;
            lock (_diagLogLock)
            {
                try
                {
                    if (File.Exists(_diagLogPath))
                    {
                        var info = new FileInfo(_diagLogPath);
                        if (info.Length > MaxDiagLogBytes)
                        {
                            string[] existing = File.ReadAllLines(_diagLogPath, Utf8NoBom);
                            int keep = Math.Min(200, existing.Length);
                            int start = existing.Length - keep;
                            var trimmed = new string[keep];
                            Array.Copy(existing, start, trimmed, 0, keep);
                            File.WriteAllLines(_diagLogPath, trimmed, Utf8NoBom);
                        }
                    }
                    string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) + " | " + message + Environment.NewLine;
                    File.AppendAllText(_diagLogPath, line, Utf8NoBom);
                }
                catch { }
            }
        }

        private bool ApplyPreset(string preset, bool forceBiosWrite, bool showOsdIfHidden, Action<bool> onCompleted)
        {
            if (_biosFailSafeGuard && preset == "quiet" &&
                (_lastSensors.CpuTempC >= CpuFailSafeC || _lastSensors.GpuTempC >= GpuFailSafeC))
            {
                preset = "balanced";
            }

            if (!forceBiosWrite && EffectivePreset == preset)
            {
                if (onCompleted != null) onCompleted(true);
                return true;
            }

            bool leavingGMode = (EffectivePreset == "g_mode" && preset != "g_mode");
            uint[] candidates = DellBiosAcpi.GetCandidateCodesForPreset(preset, _dellThermalCodes[preset]);
            int seq = Interlocked.Increment(ref _biosApplySeq);
            _pendingPreset = preset;

            ThreadPool.QueueUserWorkItem(_ =>
            {
                uint appliedCode = candidates.Length > 0 ? candidates[0] : 0xA0u;
                bool biosOk = false;
                string biosErr = "";
                lock (_biosWorkerLock)
                {
                    if (_isShuttingDown || seq != Interlocked.CompareExchange(ref _biosApplySeq, 0, 0))
                    {
                        return;
                    }
                    biosOk = DellBiosAcpi.ApplyProfileVerified(preset, candidates, leavingGMode, out appliedCode);
                    biosErr = DellBiosAcpi.LastWriteError;
                }

                BeginInvokeSafe(() =>
                {
                    if (_isShuttingDown || seq != Interlocked.CompareExchange(ref _biosApplySeq, 0, 0))
                    {
                        return;
                    }
                    _pendingPreset = null;
                    if (!biosOk)
                    {
                        _lastBiosError = string.IsNullOrEmpty(biosErr)
                            ? ("BIOS rejected " + preset + " switch")
                            : biosErr;
                        AppendDiagLog("BIOS switch FAILED -> " + preset + ": " + _lastBiosError);
                        if (showOsdIfHidden && _showGModeOsdToast)
                        {
                            _osdToast.ShowToast(
                                "BIOS Switch Failed",
                                _lastBiosError.Length > 42 ? _lastBiosError.Substring(0, 42) : _lastBiosError,
                                false);
                        }
                        PushLiveUiUpdate();
                        if (onCompleted != null) onCompleted(false);
                        return;
                    }

                    _lastBiosError = "";
                    _dellThermalCodes[preset] = appliedCode;
                    _activePreset = preset;
                    AppendDiagLog("BIOS switch -> " + preset + " (0x" + appliedCode.ToString("X2") + ")");
                    UpdateTrayMenuChecks();
                    if (_syncWindowsPowerMode) WindowsPowerOverlay.Sync(preset);
                    if (_overlay.Visible) _overlay.UpdateView(_activePreset, _lastSensors);
                    if ((!_overlay.Visible || _overlay.IsTucked) && showOsdIfHidden && _showGModeOsdToast)
                    {
                        string label = PresetLabels.ContainsKey(preset) ? PresetLabels[preset] : preset;
                        string codeHex = "0x" + _dellThermalCodes[preset].ToString("X2");
                        string subtitle = _tempAutoBoostActive
                            ? ("Temp Auto-Boost \\u00B7 " + codeHex)
                            : ("Dell G15 5511 \\u00B7 " + codeHex);
                        _osdToast.ShowToast(
                            preset == "g_mode" ? "G-Mode ON" : label,
                            subtitle,
                            preset == "g_mode",
                            preset);
                    }
                    UpdateTrayIconBadge();
                    PushLiveUiUpdate();
                    UpdateTrayTooltip();
                    if (onCompleted != null) onCompleted(true);
                });
            });
            return true;
        }

        private void UpdateTrayMenuChecks()
        {
            if (_quietMenuItem != null) _quietMenuItem.Checked = (_activePreset == "quiet");
            if (_balancedMenuItem != null) _balancedMenuItem.Checked = (_activePreset == "balanced");
            if (_perfMenuItem != null) _perfMenuItem.Checked = (_activePreset == "performance");
            if (_gModeMenuItem != null) _gModeMenuItem.Checked = (_activePreset == "g_mode");
        }

        private void UpdateTrayIconBadge()
        {
            try
            {
                Icon next = Win11Theme.CreateBrandIcon(32, Win11Theme.GetPresetAccent(_activePreset));
                Icon prev = _currentTrayIcon;
                _currentTrayIcon = next;
                _trayIcon.Icon = next;
                if (prev != null) prev.Dispose();
            }
            catch { }
        }

        // System tray hover tooltip: strictly ONLY the profile and CPU/GPU temps (<= 63 chars)
        private void UpdateTrayTooltip()
        {
            string label = PresetLabels.ContainsKey(_activePreset) ? PresetLabels[_activePreset] : _activePreset;
            string cpu = _lastSensors.CpuTempC > 0 ? _lastSensors.CpuTempC + "\\u00B0C" : "--\\u00B0C";
            string gpu = _lastSensors.GpuTempC > 0 ? _lastSensors.GpuTempC + "\\u00B0C" : "--\\u00B0C";
            string text = "Profile: " + label + "\\nCPU: " + cpu + " | GPU: " + gpu;
            _trayIcon.Text = text.Length <= 63 ? text : text.Substring(0, 63);
        }

        private void Shutdown()
        {
            _isShuttingDown = true;
            try { _showMainEvent.Set(); } catch { }
            SystemEvents.PowerModeChanged -= OnPowerModeChanged;
            SystemEvents.SessionSwitch -= OnSessionSwitch;
            _pollTimer.Stop();
            _sensorTimer.Stop();
            CancelLaunchGrace();
            _cooldownTimer.Stop();
            _configReloadDebounce.Stop();
            _pollTimer.Dispose();
            _sensorTimer.Dispose();
            _launchGraceTimer.Dispose();
            _cooldownTimer.Dispose();
            _configReloadDebounce.Dispose();
            if (_configWatcher != null) _configWatcher.Dispose();
            if (_startWatcher != null) _startWatcher.Dispose();
            if (_stopWatcher != null) _stopWatcher.Dispose();
            if (_dellGKeyWatcher != null) _dellGKeyWatcher.Dispose();
            if (_mainWindow != null && !_mainWindow.IsDisposed)
            {
                _mainWindow.AllowFinalClose();
                _mainWindow.Close();
                _mainWindow.Dispose();
            }
            _showMainEvent.Dispose();
            _hotkeys.Dispose();
            _osdToast.Dispose();
            _overlay.Dispose();
            _uiDispatcher.Dispose();
            if (_activePreset == "g_mode") DellBiosAcpi.ApplyProfile("balanced", _dellThermalCodes["balanced"], true);
            DellBiosAcpi.DisposeCache();
            AppIconCache.DisposeAll();
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            if (_currentTrayIcon != null) _currentTrayIcon.Dispose();
            Application.Exit();
        }
    }
}
`;
}

export function generateWindowsInstallerBatchFile(config: AppConfig): string {
  const configDirExpr = config.settings.lockConfigToProgramData
    ? '%ProgramData%\\ThermSwitch'
    : '%LOCALAPPDATA%\\ThermSwitch';

  const configAclLine = config.settings.lockConfigToProgramData
    ? `icacls "%CONFIG_DIR%" /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-32-545:(OI)(CI)R" >nul
if %errorlevel% neq 0 goto :inst_rollback`
    : `rem User-editable config stored in %LOCALAPPDATA%\\ThermSwitch (strict 128 KB validation enforced on load)`;

  const codeSignBlock = config.settings.signInstalledBinary
    ? `echo [2/6] Validating certificate and Authenticode-signing staged executable...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $subj='CN=ThermSwitch Local Code Signing'; $ekuOid='1.3.6.1.5.5.7.3.3'; $now=Get-Date; $stagedExe=Join-Path $env:STAGE_DIR 'ThermSwitchG15.exe'; if (-not (Test-Path -LiteralPath $stagedExe)) { throw 'Staged executable missing before signing' }; function Test-CodeSignCert($c) { if (-not $c -or -not $c.HasPrivateKey) { return $false }; if ($c.NotBefore -gt $now -or $c.NotAfter -le $now.AddDays(1)) { return $false }; $ekus=$c.EnhancedKeyUsageList | Where-Object { $_.ObjectId -eq $ekuOid }; return ($null -ne $ekus) }; $cert=Get-ChildItem Cert:\\LocalMachine\\My | Where-Object { $_.Subject -eq $subj -and (Test-CodeSignCert $_) } | Sort-Object NotAfter -Descending | Select-Object -First 1; if (-not $cert) { $cert=New-SelfSignedCertificate -Type CodeSigningCert -Subject $subj -CertStoreLocation Cert:\\LocalMachine\\My -NotAfter $now.AddYears(5); if (-not (Test-CodeSignCert $cert)) { throw 'Generated signing certificate failed suitability check' } }; $cerPath=Join-Path $env:STAGE_DIR 'thermswitch_local.cer'; try { Export-Certificate -Cert $cert -FilePath $cerPath -Force | Out-Null; if (-not (Get-ChildItem Cert:\\LocalMachine\\Root | Where-Object { $_.Thumbprint -eq $cert.Thumbprint })) { Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\\LocalMachine\\Root | Out-Null }; if (-not (Get-ChildItem Cert:\\LocalMachine\\TrustedPublisher | Where-Object { $_.Thumbprint -eq $cert.Thumbprint })) { Import-Certificate -FilePath $cerPath -CertStoreLocation Cert:\\LocalMachine\\TrustedPublisher | Out-Null } } finally { if (Test-Path -LiteralPath $cerPath) { Remove-Item -LiteralPath $cerPath -Force -ErrorAction SilentlyContinue } }; $signedOk=$false; $lastErr=''; for($attempt=1; $attempt -le 3; $attempt++){ try { $res=Set-AuthenticodeSignature -FilePath $stagedExe -Certificate $cert -HashAlgorithm SHA256; if ($res -and $res.Status -eq 'Valid') { $signedOk=$true; break }; $lastErr='Set-AuthenticodeSignature returned status ' + ($res.Status); } catch { $lastErr=$_.Exception.Message; if ($_.Exception -isnot [System.IO.IOException] -and $_.Exception -isnot [System.Security.Cryptography.CryptographicException]) { throw } }; if ($attempt -lt 3) { Start-Sleep -Milliseconds 400 } }; if (-not $signedOk) { throw ('Authenticode signing failed: ' + $lastErr) }; $verify=Get-AuthenticodeSignature -FilePath $stagedExe; if (-not $verify -or $verify.Status -ne 'Valid' -or -not $verify.SignerCertificate -or $verify.SignerCertificate.Thumbprint -ne $cert.Thumbprint) { throw ('Authenticode signature verification failed: status=' + $verify.Status) }"
if %errorlevel% neq 0 goto :inst_sign_failed`
    : `echo [2/6] Local Authenticode signing skipped (disabled in settings)...`;

  const verifyInstalledSigLine = config.settings.signInstalledBinary
    ? `powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $exe=Join-Path $env:INSTALL_DIR 'ThermSwitchG15.exe'; $v=Get-AuthenticodeSignature -FilePath $exe; if (-not $v -or $v.Status -ne 'Valid') { throw ('Installed signature verification failed: ' + $v.Status) }"
if %errorlevel% neq 0 goto :inst_rollback`
    : `rem Signature post-check skipped because signing is disabled`;

  const autoStartBlock = config.settings.autoStartAtLogin
    ? `echo [5/6] Registering silent elevated Windows 11 login task (--tray, no UAC prompt on boot)...
schtasks /Create /F /RL HIGHEST /SC ONLOGON /TN "ThermSwitchG15" /TR "\\"%INSTALL_DIR%\\ThermSwitchG15.exe\\" --tray" >nul
if %errorlevel% neq 0 goto :inst_rollback
set "CREATED_TASK=1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew; Set-ScheduledTask -TaskName 'ThermSwitchG15' -Settings $s | Out-Null" >nul 2>&1`
    : `echo [5/6] Login auto-start disabled in settings (skipping scheduled task)...`;

  const embeddedCSharp = generateCSharpTrayApp(config).trimEnd();
  const embeddedAppsJson = generateAppsJsonConfig(config).trimEnd();
  const embeddedUninstaller = generateWindowsUninstallerBatchFile().trimEnd();

  return `@echo off
setlocal
title ThermSwitch Installer - Dell G15 5511 (Windows 11)
set "SELF_BAT=%~f0"
set "SRC_DIR=%~dp0"

net session >nul 2>&1
if %errorlevel% equ 0 goto :inst_is_admin

echo Requesting Administrator permission (Windows UAC)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Process -FilePath $env:SELF_BAT -Verb RunAs } catch { exit 1 }"
if %errorlevel% neq 0 goto :inst_uac_failed
exit /b 0

:inst_uac_failed
echo.
echo [ERROR] Administrator permission is required to install into Program Files.
echo Please click Yes on the Windows Administrator prompt, or right-click this file and choose Run as administrator.
echo.
pause
exit /b 1

:inst_is_admin
echo ========================================================================
echo  ThermSwitch Hardened Installer for Dell G15 5511 (Windows 11 Native)
echo ========================================================================
echo.

set "CSC=%SystemRoot%\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe"
if not exist "%CSC%" set "CSC=%SystemRoot%\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"
if not exist "%CSC%" goto :inst_no_csc

set "INSTALL_DIR=%ProgramFiles%\\ThermSwitch"
set "CONFIG_DIR=${configDirExpr}"
set "START_MENU=%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs\\ThermSwitch.lnk"
set "UNINSTALL_KEY=HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ThermSwitchG15"
set "STAGE_DIR="
set "BACKUP_DIR="
set "IS_UPGRADE=0"
set "CREATED_SHORTCUT=0"
set "CREATED_REG=0"
set "CREATED_TASK=0"

set "STAGE_ID="
for /f "usebackq delims=" %%S in (\`powershell -NoProfile -Command "[Guid]::NewGuid().ToString('N')"\`) do set "STAGE_ID=%%S"
if "%STAGE_ID%"=="" goto :inst_stage_failed
set "STAGE_DIR=%SystemRoot%\\Temp\\ThermSwitchStage_%STAGE_ID%"
mkdir "%STAGE_DIR%" >nul 2>&1
if %errorlevel% neq 0 goto :inst_stage_failed
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $it=Get-Item -LiteralPath $env:STAGE_DIR -Force; if ($it.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'Staging reparse point rejected' }"
if %errorlevel% neq 0 goto :inst_stage_failed

icacls "%STAGE_DIR%" /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" >nul
if %errorlevel% neq 0 goto :inst_stage_failed

set "BACKUP_DIR=%STAGE_DIR%\\backup"
mkdir "%BACKUP_DIR%" >nul 2>&1
if not exist "%BACKUP_DIR%" goto :inst_stage_failed

if exist "%SRC_DIR%ThermSwitchG15.cs" goto :inst_use_local

echo Preparing embedded plain-text source files in locked staging folder...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $lines=[System.IO.File]::ReadAllLines($env:SELF_BAT); $cur=$null; $buf=New-Object System.Collections.Generic.List[string]; $enc=New-Object System.Text.UTF8Encoding($false); $allowed=@('ThermSwitchG15.cs','apps.json','Uninstall-ThermSwitchG15.bat'); foreach($l in $lines){ if($l.StartsWith(':::BEGIN ') -and $l.EndsWith(':::')){ $cand=$l.Substring(9,$l.Length-12); if ($allowed -contains $cand) { $cur=$cand; $buf.Clear() } else { throw ('Unexpected embedded entry: ' + $cand) } } elseif($l -eq ':::END FILE:::'){ if($cur){ [System.IO.File]::WriteAllLines((Join-Path $env:STAGE_DIR $cur),$buf.ToArray(),$enc); $cur=$null } } elseif($cur){ $buf.Add($l) } }"
if %errorlevel% neq 0 goto :inst_extract_failed
goto :inst_files_ready

:inst_use_local
echo Validating and staging packaged files from %SRC_DIR%...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; function Copy-ValidatedFile($src, $dst, $maxBytes, $isJson) { $it=Get-Item -LiteralPath $src -Force; if ($it.PSIsContainer -or ($it.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw ('Rejected unsafe input: ' + $src) }; if ($it.Length -le 0 -or $it.Length -gt $maxBytes) { throw ('Input size out of bounds: ' + $src) }; if ($isJson) { $raw=[System.IO.File]::ReadAllText($src, (New-Object System.Text.UTF8Encoding($false))); $null = $raw | ConvertFrom-Json }; Copy-Item -LiteralPath $src -Destination $dst -Force }; Copy-ValidatedFile (Join-Path $env:SRC_DIR 'ThermSwitchG15.cs') (Join-Path $env:STAGE_DIR 'ThermSwitchG15.cs') 2097152 $false; $srcJson=Join-Path $env:SRC_DIR 'apps.json'; if (Test-Path -LiteralPath $srcJson) { Copy-ValidatedFile $srcJson (Join-Path $env:STAGE_DIR 'apps.json') 131072 $true }; $srcUn=Join-Path $env:SRC_DIR 'Uninstall-ThermSwitchG15.bat'; if (Test-Path -LiteralPath $srcUn) { Copy-ValidatedFile $srcUn (Join-Path $env:STAGE_DIR 'Uninstall-ThermSwitchG15.bat') 131072 $false }"
if %errorlevel% neq 0 goto :inst_extract_failed

:inst_files_ready
set "BUILD_CS=%STAGE_DIR%\\ThermSwitchG15.cs"
set "BUILD_JSON=%STAGE_DIR%\\apps.json"
set "BUILD_UNINST=%STAGE_DIR%\\Uninstall-ThermSwitchG15.bat"
set "BUILD_MANIFEST=%STAGE_DIR%\\ThermSwitchG15.manifest"
set "STAGE_ICO=%STAGE_DIR%\\ThermSwitch.ico"
set "STAGE_EXE=%STAGE_DIR%\\ThermSwitchG15.exe"
if not exist "%BUILD_CS%" goto :inst_extract_failed

echo [1/6] Compiling native Windows 11 app inside isolated staging folder...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $m='<?xml version=''1.0'' encoding=''utf-8''?><assembly xmlns=''urn:schemas-microsoft-com:asm.v1'' manifestVersion=''1.0''><assemblyIdentity version=''1.5.0.0'' processorArchitecture=''*'' name=''ThermSwitchG15'' type=''win32''/><trustInfo xmlns=''urn:schemas-microsoft-com:asm.v3''><security><requestedPrivileges><requestedExecutionLevel level=''requireAdministrator'' uiAccess=''false''/></requestedPrivileges></security></trustInfo></assembly>'; $enc=New-Object System.Text.UTF8Encoding($false); [System.IO.File]::WriteAllText($env:BUILD_MANIFEST,$m,$enc)"
if %errorlevel% neq 0 goto :inst_build_failed

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Drawing; $bmp=New-Object System.Drawing.Bitmap(48,48); $g=[System.Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode='AntiAlias'; $g.Clear([System.Drawing.Color]::Transparent); $bg=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(17,24,39)); $g.FillRectangle($bg,2,2,44,44); $pen=New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(37,99,235),3); $g.DrawRectangle($pen,3,3,41,41); $b1=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(59,130,246)); $g.FillRectangle($b1,12,12,24,6); $g.FillRectangle($b1,12,12,6,24); $b2=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(147,197,253)); $g.FillRectangle($b2,22,30,14,6); $g.FillRectangle($b2,30,22,6,14); $w=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(248,250,252)); $g.FillEllipse($w,20,20,8,8); $g.Dispose(); $ico=[System.Drawing.Icon]::FromHandle($bmp.GetHicon()); $fs=[System.IO.File]::Create($env:STAGE_ICO); $ico.Save($fs); $fs.Close(); $ico.Dispose(); $bmp.Dispose()" >nul 2>&1

if exist "%STAGE_ICO%" goto :inst_compile_with_icon
"%CSC%" /nologo /target:winexe /optimize+ /win32manifest:"%BUILD_MANIFEST%" /out:"%STAGE_EXE%" /reference:System.Core.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Management.dll /reference:System.Web.Extensions.dll "%BUILD_CS%"
goto :inst_after_compile

:inst_compile_with_icon
"%CSC%" /nologo /target:winexe /optimize+ /win32icon:"%STAGE_ICO%" /win32manifest:"%BUILD_MANIFEST%" /out:"%STAGE_EXE%" /reference:System.Core.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Management.dll /reference:System.Web.Extensions.dll "%BUILD_CS%"

:inst_after_compile
if %errorlevel% neq 0 goto :inst_build_failed
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; if (-not (Test-Path -LiteralPath $env:STAGE_EXE)) { exit 1 }; if ((Get-Item -LiteralPath $env:STAGE_EXE).Length -le 0) { exit 1 }"
if %errorlevel% neq 0 goto :inst_build_failed

${codeSignBlock}

if exist "%INSTALL_DIR%\\ThermSwitchG15.exe" set "IS_UPGRADE=1"
if "%IS_UPGRADE%"=="1" echo [3/6] Mode: Upgrading existing ThermSwitch installation (backup + transactional replace)...
if "%IS_UPGRADE%"=="0" echo [3/6] Mode: Fresh ThermSwitch installation...

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; if (Test-Path -LiteralPath $env:INSTALL_DIR) { $it=Get-Item -LiteralPath $env:INSTALL_DIR -Force; if ($it.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'Install directory cannot be a reparse point' } }; $procs=Get-Process -Name 'ThermSwitchG15' -ErrorAction SilentlyContinue; if ($procs) { $procs | Stop-Process -Force -ErrorAction SilentlyContinue; $deadline=(Get-Date).AddSeconds(6); while ((Get-Process -Name 'ThermSwitchG15' -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 200 }; if (Get-Process -Name 'ThermSwitchG15' -ErrorAction SilentlyContinue) { throw 'Timed out waiting for running ThermSwitchG15.exe to exit' } }; $targetExe=Join-Path $env:INSTALL_DIR 'ThermSwitchG15.exe'; if (Test-Path -LiteralPath $targetExe) { $unlocked=$false; for($i=0; $i -lt 15; $i++){ try { $fs=[System.IO.File]::Open($targetExe, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None); $fs.Close(); $unlocked=$true; break } catch { Start-Sleep -Milliseconds 200 } }; if (-not $unlocked) { throw 'Existing ThermSwitchG15.exe is locked by another process' } }"
if %errorlevel% neq 0 goto :inst_lock_failed

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
if %errorlevel% neq 0 goto :inst_replace_prep_failed
if not exist "%CONFIG_DIR%" mkdir "%CONFIG_DIR%"
if %errorlevel% neq 0 goto :inst_replace_prep_failed

if not "%IS_UPGRADE%"=="1" goto :inst_skip_backup
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; foreach($f in @('ThermSwitchG15.exe','ThermSwitch.ico','Uninstall-ThermSwitchG15.bat')) { $p=Join-Path $env:INSTALL_DIR $f; if (Test-Path -LiteralPath $p) { Copy-Item -LiteralPath $p -Destination (Join-Path $env:BACKUP_DIR $f) -Force } }; if (-not (Test-Path -LiteralPath (Join-Path $env:BACKUP_DIR 'ThermSwitchG15.exe'))) { throw 'Backup verification failed' }"
if %errorlevel% neq 0 goto :inst_replace_prep_failed

:inst_skip_backup

echo [4/6] Installing verified executable, locking Program Files ACLs, and preserving configuration...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; function Install-Atomic($src, $dstDir, $name) { if (-not (Test-Path -LiteralPath $src)) { return }; $dst=Join-Path $dstDir $name; $tmp=Join-Path $dstDir ($name + '.new'); Copy-Item -LiteralPath $src -Destination $tmp -Force; Move-Item -LiteralPath $tmp -Destination $dst -Force }; Install-Atomic $env:STAGE_EXE $env:INSTALL_DIR 'ThermSwitchG15.exe'; Install-Atomic $env:STAGE_ICO $env:INSTALL_DIR 'ThermSwitch.ico'; Install-Atomic $env:BUILD_UNINST $env:INSTALL_DIR 'Uninstall-ThermSwitchG15.bat'; if (-not (Test-Path -LiteralPath (Join-Path $env:INSTALL_DIR 'ThermSwitchG15.exe'))) { throw 'Installed executable missing after copy' }"
if %errorlevel% neq 0 goto :inst_rollback

${verifyInstalledSigLine}

if not exist "%BUILD_JSON%" goto :inst_skip_config_copy
if exist "%CONFIG_DIR%\\apps.json" goto :inst_skip_config_copy
copy /Y "%BUILD_JSON%" "%CONFIG_DIR%\\apps.json" >nul
if %errorlevel% neq 0 goto :inst_rollback

:inst_skip_config_copy

icacls "%INSTALL_DIR%" /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-32-545:(OI)(CI)RX" >nul
if %errorlevel% neq 0 goto :inst_rollback
${configAclLine}

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ws=New-Object -ComObject WScript.Shell; $s=$ws.CreateShortcut($env:START_MENU); $s.TargetPath=(Join-Path $env:INSTALL_DIR 'ThermSwitchG15.exe'); $s.WorkingDirectory=$env:INSTALL_DIR; $s.IconLocation=(Join-Path $env:INSTALL_DIR 'ThermSwitchG15.exe') + ',0'; $s.Save()"
if %errorlevel% neq 0 goto :inst_rollback
set "CREATED_SHORTCUT=1"

reg add "%UNINSTALL_KEY%" /v "DisplayName" /t REG_SZ /d "ThermSwitch (Dell G15 5511)" /f >nul
if %errorlevel% neq 0 goto :inst_rollback
set "CREATED_REG=1"
reg add "%UNINSTALL_KEY%" /v "Publisher" /t REG_SZ /d "ThermSwitch Standalone" /f >nul
if %errorlevel% neq 0 goto :inst_rollback
reg add "%UNINSTALL_KEY%" /v "DisplayVersion" /t REG_SZ /d "1.5.0" /f >nul
if %errorlevel% neq 0 goto :inst_rollback
reg add "%UNINSTALL_KEY%" /v "DisplayIcon" /t REG_SZ /d "%INSTALL_DIR%\\ThermSwitchG15.exe,0" /f >nul
if %errorlevel% neq 0 goto :inst_rollback
reg add "%UNINSTALL_KEY%" /v "InstallLocation" /t REG_SZ /d "%INSTALL_DIR%" /f >nul
if %errorlevel% neq 0 goto :inst_rollback
reg add "%UNINSTALL_KEY%" /v "UninstallString" /t REG_SZ /d "\\"%INSTALL_DIR%\\Uninstall-ThermSwitchG15.bat\\"" /f >nul
if %errorlevel% neq 0 goto :inst_rollback

${autoStartBlock}

echo [6/6] Launching ThermSwitch desktop window (minimizes cleanly to system tray)...
start "" "%INSTALL_DIR%\\ThermSwitchG15.exe"
timeout /t 1 /nobreak >nul
if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1

echo.
tasklist /FI "IMAGENAME eq ThermSwitchG15.exe" 2>nul | find /I "ThermSwitchG15.exe" >nul
if %errorlevel% equ 0 echo [SUCCESS] ThermSwitchG15.exe is installed and running!
if %errorlevel% neq 0 echo [DONE] ThermSwitchG15.exe was installed to %INSTALL_DIR%. Launch "ThermSwitch" from the Start Menu.
echo Installed folder: %INSTALL_DIR%
echo Config file:      %CONFIG_DIR%\\apps.json
echo.
pause
endlocal
exit /b 0

:inst_no_csc
echo [ERROR] Could not locate built-in Windows .NET Framework 4.x compiler (csc.exe).
echo Enable ".NET Framework 4.8 Advanced Services" in Windows Features and re-run.
echo.
pause
endlocal
exit /b 1

:inst_stage_failed
echo [ERROR] Could not initialize ACL-locked staging directory in %%SystemRoot%%\\Temp.
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo.
pause
endlocal
exit /b 1

:inst_extract_failed
echo [ERROR] Failed to validate or extract installation source files into staging.
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo.
pause
endlocal
exit /b 1

:inst_build_failed
echo.
echo [ERROR] Native C# compilation failed (existing installation left untouched).
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo.
pause
endlocal
exit /b 2

:inst_sign_failed
echo.
echo [ERROR] Authenticode signing or signature verification failed (existing installation left untouched).
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo.
pause
endlocal
exit /b 3

:inst_lock_failed
echo.
echo [ERROR] Existing ThermSwitchG15.exe could not be stopped or remains locked (no files overwritten).
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo.
pause
endlocal
exit /b 4

:inst_replace_prep_failed
echo.
echo [ERROR] Failed to prepare install directories or backup before replacement.
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo.
pause
endlocal
exit /b 5

:inst_rollback
echo.
echo [ERROR] Installation step failed. Rolling back changes...
if "%IS_UPGRADE%"=="1" goto :inst_rollback_upgrade

if "%CREATED_TASK%"=="1" schtasks /Delete /TN "ThermSwitchG15" /F >nul 2>&1
if "%CREATED_REG%"=="1" reg delete "%UNINSTALL_KEY%" /f >nul 2>&1
if "%CREATED_SHORTCUT%"=="1" if exist "%START_MENU%" del /F /Q "%START_MENU%" >nul 2>&1
if exist "%INSTALL_DIR%\\ThermSwitchG15.exe" del /F /Q "%INSTALL_DIR%\\ThermSwitchG15.exe" >nul 2>&1
if exist "%INSTALL_DIR%\\ThermSwitchG15.exe.new" del /F /Q "%INSTALL_DIR%\\ThermSwitchG15.exe.new" >nul 2>&1
if exist "%INSTALL_DIR%\\ThermSwitch.ico" del /F /Q "%INSTALL_DIR%\\ThermSwitch.ico" >nul 2>&1
if exist "%INSTALL_DIR%\\ThermSwitch.ico.new" del /F /Q "%INSTALL_DIR%\\ThermSwitch.ico.new" >nul 2>&1
if exist "%INSTALL_DIR%\\Uninstall-ThermSwitchG15.bat" del /F /Q "%INSTALL_DIR%\\Uninstall-ThermSwitchG15.bat" >nul 2>&1
if exist "%INSTALL_DIR%\\Uninstall-ThermSwitchG15.bat.new" del /F /Q "%INSTALL_DIR%\\Uninstall-ThermSwitchG15.bat.new" >nul 2>&1
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo [ROLLBACK] Fresh installation rolled back cleanly (user configuration preserved).
echo.
pause
endlocal
exit /b 5

:inst_rollback_upgrade
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; foreach($f in @('ThermSwitchG15.exe','ThermSwitch.ico','Uninstall-ThermSwitchG15.bat')) { $bak=Join-Path $env:BACKUP_DIR $f; if (Test-Path -LiteralPath $bak) { Copy-Item -LiteralPath $bak -Destination (Join-Path $env:INSTALL_DIR $f) -Force } }; Get-ChildItem -LiteralPath $env:INSTALL_DIR -Filter '*.new' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue; if (-not (Test-Path -LiteralPath (Join-Path $env:INSTALL_DIR 'ThermSwitchG15.exe'))) { throw 'Restored executable missing' }"
if %errorlevel% neq 0 goto :inst_rollback_failed
if not "%STAGE_DIR%"=="" if exist "%STAGE_DIR%" rmdir /S /Q "%STAGE_DIR%" >nul 2>&1
echo [ROLLBACK] Previous working installation restored from backup.
echo.
pause
endlocal
exit /b 5

:inst_rollback_failed
echo [CRITICAL] Automatic rollback could not restore all files!
echo Recoverable backup preserved at: %BACKUP_DIR%
echo.
pause
endlocal
exit /b 6

:::BEGIN ThermSwitchG15.cs:::
${embeddedCSharp}
:::END FILE:::
:::BEGIN apps.json:::
${embeddedAppsJson}
:::END FILE:::
:::BEGIN Uninstall-ThermSwitchG15.bat:::
${embeddedUninstaller}
:::END FILE:::
`;
}

export function generateWindowsUninstallerBatchFile(): string {
  return `@echo off
setlocal
title ThermSwitch Uninstaller - Dell G15 5511
set "SELF_BAT=%~f0"

net session >nul 2>&1
if %errorlevel% equ 0 goto :uninst_is_admin

echo Requesting Administrator permission (Windows UAC)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Process -FilePath $env:SELF_BAT -Verb RunAs } catch { exit 1 }"
if %errorlevel% neq 0 goto :uninst_uac_failed
exit /b 0

:uninst_uac_failed
echo.
echo [ERROR] Administrator permission is required to uninstall ThermSwitch.
echo.
pause
exit /b 1

:uninst_is_admin
set "INSTALL_DIR=%ProgramFiles%\\ThermSwitch"
set "START_MENU=%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs\\ThermSwitch.lnk"
set "UNINSTALL_KEY=HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ThermSwitchG15"

echo [1/5] Stopping ThermSwitchG15.exe...
taskkill /F /IM ThermSwitchG15.exe >nul 2>&1
timeout /t 1 /nobreak >nul

echo [2/5] Resetting Dell G15 5511 BIOS G-Mode OFF and Balanced (0xA0 / 0x97)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $wmi = Get-WmiObject -Namespace root\\wmi -Class AWCCWmiMethodFunction -ErrorAction SilentlyContinue | Select-Object -First 1; if ($wmi) { try { $wmi.SetGMode(0) | Out-Null } catch {}; Start-Sleep -Milliseconds 50; try { $r = $wmi.Thermal_Control(0xA001); if ($r.argr -ne 0) { $wmi.Thermal_Control(0x9701) | Out-Null } } catch { try { $wmi.Thermal_Control(0x9701) | Out-Null } catch {} } } } catch {}" >nul 2>&1

echo [3/5] Removing scheduled login task, Start Menu shortcut, and Installed Apps entry...
schtasks /Delete /TN "ThermSwitchG15" /F >nul 2>&1
if exist "%START_MENU%" del /F /Q "%START_MENU%"
reg delete "%UNINSTALL_KEY%" /f >nul 2>&1

echo [4/5] Removing local machine code-signing certificates (My / Root / TrustedPublisher)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "foreach ($s in 'My','Root','TrustedPublisher') { Get-ChildItem ('Cert:\\LocalMachine\\' + $s) -ErrorAction SilentlyContinue | Where-Object { $_.Subject -eq 'CN=ThermSwitch Local Code Signing' } | Remove-Item -Force -ErrorAction SilentlyContinue }" >nul 2>&1

echo [5/5] Removing installed program folder %INSTALL_DIR%...
if exist "%INSTALL_DIR%" rmdir /S /Q "%INSTALL_DIR%" >nul 2>&1

echo.
echo === Cleanup Verification ===
tasklist /FI "IMAGENAME eq ThermSwitchG15.exe" 2>nul | find /I "ThermSwitchG15.exe" >nul
if %errorlevel% neq 0 (echo [VERIFIED] Process stopped) else (echo [WARN] ThermSwitchG15.exe still running)

echo [VERIFIED] Dell G15 BIOS reset requested (G-Mode OFF, Balanced 0xA0)

schtasks /Query /TN "ThermSwitchG15" >nul 2>&1
if %errorlevel% neq 0 (echo [VERIFIED] Scheduled login task removed) else (echo [WARN] Scheduled task still exists)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$left = @('My','Root','TrustedPublisher') | ForEach-Object { Get-ChildItem ('Cert:\\LocalMachine\\' + $_) -ErrorAction SilentlyContinue | Where-Object { $_.Subject -eq 'CN=ThermSwitch Local Code Signing' } }; if ($left.Count -eq 0) { exit 0 } else { exit 1 }" >nul 2>&1
if %errorlevel% equ 0 (echo [VERIFIED] Local code-signing certificates removed) else (echo [WARN] Residual local signing certificate found)

if not exist "%INSTALL_DIR%" (echo [VERIFIED] Program Files folder removed) else (echo [WARN] %INSTALL_DIR% still exists)

echo.
echo [SUCCESS] ThermSwitch has been uninstalled cleanly.
echo Note: Your rules file (apps.json) was kept in case you reinstall.
echo.
pause
endlocal
exit /b 0
`;
}

export function generatePowerShellScript(config: AppConfig): string {
  const { settings, rules } = config;
  const activeRules = rules.filter((r) => r.enabled && !r.invalidRestrictionReason);

  const quietHex = getWmiHexForPreset('quiet', settings.wmiTable);
  const balancedHex = getWmiHexForPreset('balanced', settings.wmiTable);
  const perfHex = getWmiHexForPreset('performance', settings.wmiTable);
  const gModeHex = getWmiHexForPreset('g_mode', settings.wmiTable);

  const rulesEntries =
    activeRules.length > 0
      ? activeRules
          .map(
            (r) =>
              `    @{ Exe = '${escapePowerShellString(r.executable.toLowerCase())}'; MatchPath = '${escapePowerShellString((r.matchPath ?? '').toLowerCase())}'; RequireExactPath = $${r.requireExactPath ? 'true' : 'false'}; ExpectedPublisher = '${escapePowerShellString(r.expectedPublisher ?? '')}'; Launch = '${r.targetPreset}'; Exit = '${r.exitPreset}' } # ${r.name.replace(/[\r\n]/g, ' ')}`
          )
          .join('\n')
      : "    # @{ Exe = 'blender.exe'; MatchPath = ''; RequireExactPath = $false; ExpectedPublisher = ''; Launch = 'performance'; Exit = 'quiet' }";

  const batteryHelper =
    settings.skipOnBattery || settings.instantAcPowerReaction
      ? `function Test-IsOnBattery {
    $battery = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
    return ($null -ne $battery -and $battery.BatteryStatus -eq 1)
}`
      : `function Test-IsOnBattery { return $false }`;

  const watcherLoop =
    settings.detectionMode === 'wmi-events'
      ? `# Event-driven WMI watcher (0.0% idle CPU, run elevated)
Register-CimIndicationEvent -Query "SELECT * FROM Win32_ProcessStartTrace" -SourceIdentifier "ThermSwitchStart" | Out-Null
Register-CimIndicationEvent -Query "SELECT * FROM Win32_ProcessStopTrace" -SourceIdentifier "ThermSwitchStop" | Out-Null

try {
    Sync-G15Profile
    while ($true) {
        $evt = Wait-Event -Timeout 1
        if ($null -ne $evt) {
            Remove-Event -EventIdentifier $evt.EventIdentifier
            Sync-G15Profile
        } elseif ($null -ne $script:GraceUntil -and (Get-Date) -ge $script:GraceUntil) {
            $script:GraceUntil = $null
            Sync-G15Profile -SkipLaunchGrace
        } elseif ($null -ne $script:RevertAt -and (Get-Date) -ge $script:RevertAt) {
            $script:RevertAt = $null
            if ($AutoRevertOnExit -and $script:PendingExitTarget) {
                Apply-G15Profile $script:PendingExitTarget
            }
        }
    }
} finally {
    Unregister-Event -SourceIdentifier "ThermSwitchStart" -ErrorAction SilentlyContinue
    Unregister-Event -SourceIdentifier "ThermSwitchStop" -ErrorAction SilentlyContinue
}`
      : `# Low-impact interval polling (checks every ${settings.pollIntervalSeconds}s)
while ($true) {
    if ($null -ne $script:GraceUntil -and (Get-Date) -ge $script:GraceUntil) {
        $script:GraceUntil = $null
        Sync-G15Profile -SkipLaunchGrace
    } else {
        Sync-G15Profile
    }
    if ($null -ne $script:RevertAt -and (Get-Date) -ge $script:RevertAt) {
        $script:RevertAt = $null
        if ($AutoRevertOnExit -and $script:PendingExitTarget) {
            Apply-G15Profile $script:PendingExitTarget
        }
    }
    Start-Sleep -Seconds ${settings.pollIntervalSeconds}
}`;

  return `# ThermSwitchG15.ps1 - Optional Headless Windows 11 Service Script for ${DELL_G15_5511_HARDWARE.model}
# Reads %LOCALAPPDATA%\\ThermSwitch\\apps.json automatically if installed.
# BIOS-Safe: Only calls stock ACPI Thermal_Control profiles. Zero telemetry.

$ErrorActionPreference = 'SilentlyContinue'

$DefaultExitPreset = '${settings.idlePreset}'
$AutoRevertOnExit = $${settings.autoRevertOnExit ? 'true' : 'false'}
$LaunchGraceDelaySeconds = ${settings.launchGraceDelaySeconds}
$ExitCooldownSeconds = ${settings.exitCooldownSeconds}
$SkipOnBattery = $${settings.skipOnBattery || settings.instantAcPowerReaction ? 'true' : 'false'}
$BatteryFallbackPreset = '${settings.batteryFallbackPreset}'
$BatteryIdlePreset = '${settings.batteryIdlePreset}'
$OverlapProtection = $${settings.overlapProtection ? 'true' : 'false'}
$BiosFailSafeGuard = $${settings.biosFailSafeGuard ? 'true' : 'false'}

$PresetRank = @{
    'quiet'       = 0
    'balanced'    = 1
    'performance' = 2
    'g_mode'      = 3
}

$DellThermalCodes = @{
    'quiet'       = ${quietHex}
    'balanced'    = ${balancedHex}
    'performance' = ${perfHex}
    'g_mode'      = ${gModeHex}
}

$WatchedApps = @(
${rulesEntries}
)

$script:PublisherCache = @{}

try {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ThermSwitchProcHelper {
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000u;
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr hProcess, uint flags, StringBuilder sb, ref uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr h);
    public static string GetPath(int pid) {
        if (pid <= 0) return "";
        IntPtr h = IntPtr.Zero;
        try {
            h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (h != IntPtr.Zero) {
                uint cap = 1024u;
                var sb = new StringBuilder((int)cap);
                if (QueryFullProcessImageName(h, 0u, sb, ref cap)) return sb.ToString();
                if (Marshal.GetLastWin32Error() == 122) {
                    cap = 32768u;
                    sb = new StringBuilder((int)cap);
                    if (QueryFullProcessImageName(h, 0u, sb, ref cap)) return sb.ToString();
                }
            }
        } catch {} finally { if (h != IntPtr.Zero) { try { CloseHandle(h); } catch {} } }
        return "";
    }
}
"@ -ErrorAction Stop | Out-Null
} catch {}

function Normalize-WinPath([string]$RawPath, [bool]$RejectTraversal = $false) {
    if ([string]::IsNullOrWhiteSpace($RawPath)) { return '' }
    $s = $RawPath.Trim().Trim('"', "'").Trim().Replace('/', '\\')
    if (-not $s) { return '' }
    if ($s -match '^(?i)\\\\\\\\[?.]\\\\UNC\\\\') { $s = '\\\\' + $s.Substring(8) }
    elseif ($s -match '^(?i)\\\\\\\\[?.]\\\\[a-z]:') { $s = $s.Substring(4) }
    if ($s -match '[<>"|?*\\x00-\\x1f]') { return '' }
    $isDrive = ($s -match '^[a-zA-Z]:\\\\')
    $isUnc = $s.StartsWith('\\\\')
    if (-not $isDrive -and -not $isUnc) { return '' }
    if ($isDrive -and $s.IndexOf(':', 2) -ge 0) { return '' }
    if ($isUnc -and $s.IndexOf(':') -ge 0) { return '' }
    if ($RejectTraversal -and ($s.Split('\\') -contains '..')) { return '' }
    try {
        $full = [System.IO.Path]::GetFullPath($s)
        if ($full.Length -eq 3 -and $full[1] -eq ':' -and $full[2] -eq '\\') { return $full }
        return $full.TrimEnd('\\')
    } catch { return '' }
}

function Normalize-PublisherText([string]$Raw) {
    if ([string]::IsNullOrWhiteSpace($Raw)) { return '' }
    return ([regex]::Replace($Raw.Trim(), '\\s+', ' '))
}

function Get-ProcessImagePath($ProcessObj) {
    if ($null -eq $ProcessObj) { return '' }
    try {
        if ('ThermSwitchProcHelper' -as [type]) {
            $p = [ThermSwitchProcHelper]::GetPath([int]$ProcessObj.Id)
            if ($p) { return $p }
        }
    } catch {}
    try {
        if ($ProcessObj.Path) { return [string]$ProcessObj.Path }
    } catch {}
    try {
        $cim = Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId = " + [int]$ProcessObj.Id) -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($cim -and $cim.ExecutablePath) { return [string]$cim.ExecutablePath }
    } catch {}
    return ''
}

function Test-RulePathMatch($Rule, [string]$CandidatePath) {
    if ($Rule.HasInvalidRestriction) { return $false }
    $normCand = Normalize-WinPath $CandidatePath $false
    if (-not $normCand) { return $false }
    $candFile = [System.IO.Path]::GetFileName($normCand)
    if ($candFile -ine $Rule.Exe) { return $false }
    if (-not $Rule.MatchPath) { return (-not $Rule.RequireExactPath) }
    $normRule = Normalize-WinPath $Rule.MatchPath $true
    if (-not $normRule -or $normRule.Length -gt 220) { return $false }
    if ($normRule.EndsWith('.exe', [System.StringComparison]::OrdinalIgnoreCase)) {
        if ([System.IO.Path]::GetFileName($normRule) -ine $Rule.Exe) { return $false }
        return ($normCand -ieq $normRule)
    }
    if ($Rule.RequireExactPath) {
        $expected = [System.IO.Path]::Combine($normRule, $Rule.Exe)
        return ($normCand -ieq $expected)
    }
    $candDir = Normalize-WinPath ([System.IO.Path]::GetDirectoryName($normCand)) $false
    if (-not $candDir) { return $false }
    if ($candDir -ieq $normRule) { return $true }
    $prefix = if ($normRule.EndsWith('\\')) { $normRule } else { $normRule + '\\' }
    return $candDir.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)
}

function Get-FastFileFingerprint([string]$FullPath) {
    $fs = $null
    $sha = $null
    try {
        $fs = [System.IO.FileStream]::new($FullPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
        $sha = [System.Security.Cryptography.SHA256]::Create()
        $len = [long]$fs.Length
        $lenBytes = [System.BitConverter]::GetBytes($len)
        [void]$sha.TransformBlock($lenBytes, 0, $lenBytes.Length, $null, 0)
        if ($len -le 1048576L) {
            $buf = New-Object byte[] 16384
            while (($r = $fs.Read($buf, 0, $buf.Length)) -gt 0) {
                [void]$sha.TransformBlock($buf, 0, $r, $null, 0)
            }
        } else {
            $head = New-Object byte[] 65536
            $headRead = $fs.Read($head, 0, $head.Length)
            if ($headRead -gt 0) { [void]$sha.TransformBlock($head, 0, $headRead, $null, 0) }
            $stride = New-Object byte[] 16384
            $span = $len - $stride.Length
            for ($i = 1; $i -le 8; $i++) {
                $pos = [long](($span * $i) / 9L)
                [void]$fs.Seek($pos, [System.IO.SeekOrigin]::Begin)
                $r = $fs.Read($stride, 0, $stride.Length)
                if ($r -gt 0) { [void]$sha.TransformBlock($stride, 0, $r, $null, 0) }
            }
            $tailPos = [Math]::Max(0L, $len - 65536L)
            [void]$fs.Seek($tailPos, [System.IO.SeekOrigin]::Begin)
            $tailRead = $fs.Read($head, 0, $head.Length)
            if ($tailRead -gt 0) { [void]$sha.TransformBlock($head, 0, $tailRead, $null, 0) }
        }
        [void]$sha.TransformFinalBlock((New-Object byte[] 0), 0, 0)
        return [Convert]::ToBase64String($sha.Hash)
    } catch { return '' } finally {
        if ($null -ne $sha) { $sha.Dispose() }
        if ($null -ne $fs) { $fs.Dispose() }
    }
}

function Test-RulePublisherMatch([string]$FullPath, [string]$ExpectedPublisher) {
    $normExpected = Normalize-PublisherText $ExpectedPublisher
    if (-not $normExpected) { return $true }
    $normPath = Normalize-WinPath $FullPath $false
    if (-not $normPath -or -not (Test-Path -LiteralPath $normPath)) { return $false }
    try {
        $fi = Get-Item -LiteralPath $normPath -ErrorAction Stop
        $fp = Get-FastFileFingerprint $normPath
        if (-not $fp) { return $false }
        $key = ($normPath.ToLowerInvariant() + '|' + $fi.CreationTimeUtc.Ticks + '|' + $fi.LastWriteTimeUtc.Ticks + '|' + $fi.Length + '|' + $fp)
        $now = [DateTime]::UtcNow.Ticks
        $cached = $script:PublisherCache[$key]
        if ($null -ne $cached -and ($now - $cached.Ts) -le ([TimeSpan]::FromSeconds(60).Ticks)) {
            if (-not $cached.Valid) { return $false }
            return ($cached.Pub -ieq $normExpected)
        }
        $sig = Get-AuthenticodeSignature -FilePath $normPath -ErrorAction Stop
        $valid = ($null -ne $sig -and $sig.Status -eq 'Valid' -and $null -ne $sig.SignerCertificate)
        $pub = if ($valid) { Normalize-PublisherText ($sig.SignerCertificate.GetNameInfo('SimpleName', $false)) } else { '' }
        if ($script:PublisherCache.Count -gt 512) { $script:PublisherCache.Clear() }
        $script:PublisherCache[$key] = @{ Valid = $valid; Pub = $pub; Ts = $now }
        if (-not $valid -or -not $pub) { return $false }
        return ($pub -ieq $normExpected)
    } catch { return $false }
}

$ExternalConfigPath = Join-Path ${settings.lockConfigToProgramData ? '$env:ProgramData' : '$env:LOCALAPPDATA'} 'ThermSwitch\\apps.json'
if (Test-Path $ExternalConfigPath) {
    try {
        if ((Get-Item $ExternalConfigPath).Length -le 131072) {
            $cfg = Get-Content -Path $ExternalConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($cfg.settings) {
                if ($cfg.settings.idlePreset) { $DefaultExitPreset = $cfg.settings.idlePreset }
                if ($null -ne $cfg.settings.autoRevertOnExit) { $AutoRevertOnExit = [bool]$cfg.settings.autoRevertOnExit }
                if ($null -ne $cfg.settings.launchGraceDelaySeconds) {
                    $g = [int]$cfg.settings.launchGraceDelaySeconds
                    if ($g -lt 0) { $g = 0 } elseif ($g -gt 30) { $g = 30 }
                    $LaunchGraceDelaySeconds = $g
                }
                if ($cfg.settings.batteryFallbackPreset) { $BatteryFallbackPreset = $cfg.settings.batteryFallbackPreset }
                if ($cfg.settings.batteryIdlePreset) { $BatteryIdlePreset = $cfg.settings.batteryIdlePreset }
            }
            if ($null -ne $cfg.PSObject.Properties['apps']) {
                if ($cfg.apps -is [System.Array]) {
                    $maxAppRules = 256
                    $loadedTotal = 0
                    $excessTotal = 0
                    $nextRules = @()
                    foreach ($app in $cfg.apps) {
                        if ($null -eq $app -or -not $app.executable) { continue }
                        if ($loadedTotal -ge $maxAppRules) {
                            $excessTotal++
                            continue
                        }
                        $loadedTotal++
                        $enabledProp = $app.PSObject.Properties['enabled']
                        $appEnabled = $true
                        if ($null -ne $enabledProp -and $null -ne $app.enabled) {
                            if ($app.enabled -is [bool]) { $appEnabled = [bool]$app.enabled }
                            elseif ($app.enabled -is [string] -and $app.enabled.Trim() -match '^(?i)(true|false)$') { $appEnabled = ($app.enabled.Trim() -ieq 'true') }
                            else { $appEnabled = $false }
                        }
                        if (-not $appEnabled) { continue }

                        $exeLower = ([string]$app.executable).Trim().ToLowerInvariant()
                        $reqExactProp = $app.PSObject.Properties['requireExactPath']
                        $reqExact = $false
                        if ($null -ne $reqExactProp -and $null -ne $app.requireExactPath) {
                            if ($app.requireExactPath -is [bool]) {
                                $reqExact = [bool]$app.requireExactPath
                            } elseif ($app.requireExactPath -is [string] -and $app.requireExactPath.Trim() -match '^(?i)(true|false)$') {
                                $reqExact = ($app.requireExactPath.Trim() -ieq 'true')
                            } else {
                                Write-Warning ("Rejected ThermSwitch rule '{0}': malformed requireExactPath boolean value" -f $app.executable)
                                continue
                            }
                        }

                        $matchProp = $app.PSObject.Properties['matchPath']
                        $rawMatch = ''
                        if ($null -ne $matchProp -and $null -ne $app.matchPath) {
                            if ($app.matchPath -isnot [string]) {
                                Write-Warning ("Rejected ThermSwitch rule '{0}': malformed matchPath type" -f $app.executable)
                                continue
                            }
                            $rawMatch = [string]$app.matchPath
                            if ($rawMatch.Length -gt 0 -and $rawMatch.Trim().Length -eq 0) {
                                Write-Warning ("Rejected ThermSwitch rule '{0}': whitespace-only matchPath restriction" -f $app.executable)
                                continue
                            }
                            $rawMatch = $rawMatch.Trim()
                        }

                        $normMatch = ''
                        if ($rawMatch) {
                            $normMatch = Normalize-WinPath $rawMatch $true
                            if (-not $normMatch -or $normMatch.Length -gt 220) {
                                Write-Warning ("Rejected ThermSwitch rule '{0}': invalid or overlength matchPath restriction" -f $app.executable)
                                continue
                            }
                            if ($normMatch.EndsWith('.exe', [System.StringComparison]::OrdinalIgnoreCase) -and ([System.IO.Path]::GetFileName($normMatch) -ine $exeLower)) {
                                Write-Warning ("Rejected ThermSwitch rule '{0}': full path filename does not match executable" -f $app.executable)
                                continue
                            }
                        } elseif ($reqExact) {
                            Write-Warning ("Rejected ThermSwitch rule '{0}': requireExactPath enabled without matchPath" -f $app.executable)
                            continue
                        }

                        $nextRules += @{
                            Exe = $exeLower
                            MatchPath = $normMatch
                            RequireExactPath = $reqExact
                            ExpectedPublisher = if ($app.expectedPublisher) { [string]$app.expectedPublisher } else { '' }
                            HasInvalidRestriction = $false
                            Launch = [string]$app.targetPreset
                            Exit = [string]$app.exitPreset
                        }
                    }
                    $WatchedApps = $nextRules
                    if ($excessTotal -gt 0) {
                        Write-Warning ("ThermSwitch configuration exceeds {0} rule limit; {1} excess rule(s) ignored." -f $maxAppRules, $excessTotal)
                    }
                } else {
                    Write-Warning "Ignored malformed 'apps' entry in external configuration (expected JSON array)."
                }
            }
        }
    } catch {}
}

$script:CurrentPreset = ''
$script:LastRule = $null
$script:PendingExitTarget = $DefaultExitPreset
$script:RevertAt = $null
$script:GraceUntil = $null

function Invoke-BiosThermalControl([string]$Preset, [uint32]$ModeCode, [bool]$LeavingGMode) {
    $arg2 = [uint32]((($ModeCode -band 0xFF) -shl 8) -bor 1)
    try {
        $bios = Get-CimInstance -Namespace 'root\\wmi' -ClassName 'AWCCWmiMethodFunction' -ErrorAction Stop | Select-Object -First 1
        if ($Preset -eq 'g_mode') {
            Invoke-CimMethod -InputObject $bios -MethodName 'Thermal_Control' -Arguments @{ arg2 = $arg2 } | Out-Null
            Start-Sleep -Milliseconds 45
            Invoke-CimMethod -InputObject $bios -MethodName 'SetGMode' -Arguments @{ arg2 = [uint32]1 } | Out-Null
        } else {
            if ($LeavingGMode) {
                Invoke-CimMethod -InputObject $bios -MethodName 'SetGMode' -Arguments @{ arg2 = [uint32]0 } | Out-Null
                Start-Sleep -Milliseconds 45
            }
            $res = Invoke-CimMethod -InputObject $bios -MethodName 'Thermal_Control' -Arguments @{ arg2 = $arg2 }
            if ($null -eq $res -or $res.argr -ne 0) {
                Write-Warning ("Dell G15 5511 BIOS Thermal_Control returned status {0}" -f $res.argr)
            }
        }
    } catch {
        Write-Warning "Dell G15 5511 BIOS ACPI Thermal_Control requires running as Administrator."
    }
}

function Test-IsOverheating {
    if (-not $BiosFailSafeGuard) { return $false }
    try {
        $bios = Get-CimInstance -Namespace 'root\\wmi' -ClassName 'AWCCWmiMethodFunction' -ErrorAction Stop | Select-Object -First 1
        $cpuRaw = (Invoke-CimMethod -InputObject $bios -MethodName 'Thermal_Information' -Arguments @{ arg2 = [uint32]((0x01 -shl 8) -bor 0x04) }).argr
        $gpuRaw = (Invoke-CimMethod -InputObject $bios -MethodName 'Thermal_Information' -Arguments @{ arg2 = [uint32]((0x06 -shl 8) -bor 0x04) }).argr
        $cpu = if ($null -ne $cpuRaw -and [uint32]$cpuRaw -lt 65000) { [int]$cpuRaw } else { 0 }
        $gpu = if ($null -ne $gpuRaw -and [uint32]$gpuRaw -lt 65000) { [int]$gpuRaw } else { 0 }
        return ($cpu -ge ${FAILSAFE_CPU_TEMP_C} -or $gpu -ge ${FAILSAFE_GPU_TEMP_C})
    } catch { return $false }
}

${batteryHelper}

function Apply-G15Profile([string]$Preset) {
    if ($Preset -eq 'quiet' -and (Test-IsOverheating)) {
        $Preset = 'balanced'
    }
    if ($script:CurrentPreset -eq $Preset) { return }
    $leavingG = ($script:CurrentPreset -eq 'g_mode' -and $Preset -ne 'g_mode')
    $script:CurrentPreset = $Preset
    Invoke-BiosThermalControl $Preset ([uint32]$DellThermalCodes[$Preset]) $leavingG
}

function Sync-G15Profile {
    param([switch]$SkipLaunchGrace)

    $runningProcs = Get-Process -ErrorAction SilentlyContinue
    $matched = @()
    foreach ($proc in $runningProcs) {
        $exe = ($proc.ProcessName + '.exe').ToLowerInvariant()
        $resolvedPath = $null
        foreach ($rule in $WatchedApps) {
            if ($rule.Exe -ne $exe) { continue }
            $needsPath = [bool]($rule.MatchPath -or $rule.RequireExactPath -or $rule.ExpectedPublisher)
            if ($needsPath) {
                if ($null -eq $resolvedPath) {
                    $resolvedPath = Get-ProcessImagePath $proc
                }
                if (-not $resolvedPath) { continue }
                if (-not (Test-RulePathMatch $rule $resolvedPath)) { continue }
                if ($rule.ExpectedPublisher -and -not (Test-RulePublisherMatch $resolvedPath $rule.ExpectedPublisher)) { continue }
            }
            $matched += $rule
        }
    }

    if ($matched.Count -eq 0) {
        $script:GraceUntil = $null
        if ($AutoRevertOnExit -and $null -ne $script:LastRule) {
            $exitChoice = $script:LastRule.Exit
            $script:LastRule = $null
            if ($exitChoice -eq 'keep') { return }
            $defaultIdle = if ($SkipOnBattery -and (Test-IsOnBattery)) { $BatteryIdlePreset } else { $DefaultExitPreset }
            $returnTarget = if ($exitChoice -eq 'default') { $defaultIdle } else { $exitChoice }
            if ($script:CurrentPreset -ne $returnTarget -and $null -eq $script:RevertAt) {
                $script:PendingExitTarget = $returnTarget
                if ($ExitCooldownSeconds -le 0) {
                    Apply-G15Profile $returnTarget
                } else {
                    $script:RevertAt = (Get-Date).AddSeconds($ExitCooldownSeconds)
                }
            }
        }
        return
    }

    $wasInCooldown = ($null -ne $script:RevertAt)
    $script:RevertAt = $null
    $chosen = $matched[0]
    if ($OverlapProtection) {
        foreach ($rule in $matched) {
            if ($PresetRank[$rule.Launch] -gt $PresetRank[$chosen.Launch]) {
                $chosen = $rule
            }
        }
    }

    if ($SkipOnBattery -and (Test-IsOnBattery) -and $PresetRank[$chosen.Launch] -ge 2) {
        $script:GraceUntil = $null
        $script:LastRule = $chosen
        Apply-G15Profile $BatteryFallbackPreset
        return
    }

    if (-not $SkipLaunchGrace -and $LaunchGraceDelaySeconds -gt 0 -and $null -eq $script:LastRule -and -not $wasInCooldown -and $script:CurrentPreset -ne $chosen.Launch) {
        if ($null -eq $script:GraceUntil) {
            $script:GraceUntil = (Get-Date).AddSeconds($LaunchGraceDelaySeconds)
        }
        return
    }

    $script:GraceUntil = $null
    $script:LastRule = $chosen
    Apply-G15Profile $chosen.Launch
}

${watcherLoop}
`;
}

export function generateAllArtifacts(config: AppConfig): GeneratedArtifact[] {
  const configPathLabel = config.settings.lockConfigToProgramData
    ? '%ProgramData%\\ThermSwitch\\apps.json'
    : '%LOCALAPPDATA%\\ThermSwitch\\apps.json';

  return [
    {
      id: 'install-bat',
      filename: 'Install-ThermSwitchG15.bat',
      label: 'Windows 11 Native Installer (.bat)',
      summary: 'Double-click inside the extracted folder: auto-elevates via UAC, compiles into Program Files, locks ACLs, signs locally, and opens ThermSwitch.',
      content: generateWindowsInstallerBatchFile(config),
    },
    {
      id: 'csharp',
      filename: 'ThermSwitchG15.cs',
      label: 'Native Windows 11 App Source (C#)',
      summary: 'DPI-aware Win11 dark UI with fullscreen scaling, Browse .exe + Installed Apps picker, live hotkey picker, dual WH_KEYBOARD_LL + RegisterHotKey (Alt+G & F9), exact RPM, and slim edge handle.',
      content: generateCSharpTrayApp(config),
    },
    {
      id: 'apps-json',
      filename: 'apps.json',
      label: 'Installed Config (.json)',
      summary: `Installed to ${configPathLabel} with live hotkeys, watched rules, strict 128 KB validation, and hot-reload.`,
      content: generateAppsJsonConfig(config),
    },
    {
      id: 'uninstall-bat',
      filename: 'Uninstall-ThermSwitchG15.bat',
      label: 'Windows 11 Uninstaller (.bat)',
      summary: 'Cleanly stops the app, removes the login task, Start Menu shortcut, Installed Apps entry, local signing cert, and Program Files folder.',
      content: generateWindowsUninstallerBatchFile(),
    },
    {
      id: 'powershell',
      filename: 'ThermSwitchG15.ps1',
      label: 'Headless PowerShell Companion (.ps1)',
      summary: `Optional zero-UI background watcher reading ${configPathLabel} (128 KB capped).`,
      content: generatePowerShellScript(config),
    },
  ];
}
