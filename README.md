# ThermSwitch ⚡
### Ultra-Lightweight Thermal Preset Switcher & Focus-Free Game Overlay for Dell G15 5511 (Windows 11)

[![Platform: Windows 11](https://img.shields.io/badge/Platform-Windows%2011%20%7C%2010-0078D4?logo=windows&logoColor=white)](https://microsoft.com/windows)
[![Target Hardware: Dell G15 5511](https://img.shields.io/badge/Target-Dell%20G15%205511-007DB8?logo=dell&logoColor=white)](https://dell.com)
[![RAM Usage: ~8--11 MB](https://img.shields.io/badge/RAM%20Usage-~8--11%20MB-brightgreen)](#performance--footprint)
[![Idle CPU: 0.0%](https://img.shields.io/badge/Idle%20CPU-0.0%25-brightgreen)](#performance--footprint)
[![Telemetry: None](https://img.shields.io/badge/Telemetry-Zero%20(100%25%20Offline)-success)](#privacy--security)
[![Anti-Cheat Safe](https://img.shields.io/badge/Anti--Cheat-Safe%20(No%20Kernel%20Drivers)-blue)](#safety--anti-cheat-compatibility)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**ThermSwitch** is a high-performance, open-source replacement for Alienware Command Center (AWCC) specifically built for the **Dell G15 5511** gaming laptop (Intel Core i5-11260H / RTX 3050 4 GB / Windows 11).

It talks directly to Dell's stock motherboard BIOS ACPI WMI interface (`AWCCWmiMethodFunction`) to trigger true hardware **G-Mode** and official thermal profiles without running bloated background services, telemetry, or kernel drivers.

---

## 📸 Screenshots

> Upload your screenshots to `docs/screenshots/` (using the exact filenames below) or replace these paths directly in GitHub's editor.

| Overview Dashboard | Focus-Free In-Game Overlay |
| :---: | :---: |
| ![ThermSwitch Overview](docs/screenshots/overview.png) | ![ThermSwitch In-Game Overlay](docs/screenshots/ingame-overlay.png) |

| Smart App Rules & Anti-Spoofing | Live Hotkey Picker & BIOS Health Check |
| :---: | :---: |
| ![ThermSwitch App Rules](docs/screenshots/app-rules.png) | ![ThermSwitch Settings](docs/screenshots/settings-hotkey-health.png) |

---

## 🚀 Why ThermSwitch?

Alienware Command Center (AWCC) is notoriously heavy: it consumes **500 MB – 1 GB+ of RAM**, runs 6+ background services, phones home constantly, delays game launches, and frequently breaks after Windows updates.

Other community tools like AlienFX-Tools are powerful but primarily focused on RGB LED lighting, or require third-party kernel drivers that trigger modern multiplayer anti-cheat engines (Vanguard, Easy Anti-Cheat, BattlEye).

**ThermSwitch solves this by providing:**
- **~8–11 MB RAM footprint** (over 98% reduction compared to AWCC).
- **0.0% idle CPU utilization** with event-driven WMI monitoring or low-impact interval polling.
- **Zero background telemetry or network calls** — 100% local and offline.
- **Real hardware G-Mode integration**: Dispatches Dell's dedicated BIOS WMI `SetGMode(1/0)` alongside `Thermal_Control(0xAB/0xA0)` with automatic EC settle delays and hardware state verification.
- **Zero kernel drivers**: Uses only standard Windows Win32 and ACPI WMI APIs. 100% safe with all competitive anti-cheats.
- **Focus-free game overlay**: Never minimizes fullscreen games or steals keyboard focus (`WS_EX_NOACTIVATE`), and auto-tucks into a 9px edge handle inspired by the Samsung Edge Panel.
- **Exact fan RPM readings**: Direct thermal sensor reporting (no estimated percentages).

---

## 📊 Feature Comparison

| Feature | Alienware Command Center (AWCC) | AlienFX-Tools | **ThermSwitch** |
| :--- | :---: | :---: | :---: |
| **RAM Footprint** | 500 MB – 1.2 GB | ~30 – 60 MB | **~8 – 11 MB** |
| **Background Services** | 5 – 8 services | 1 – 2 services | **0 services** (Single tray app / scheduled task) |
| **Idle CPU Usage** | 0.5% – 3.0% | < 0.5% | **0.0%** |
| **Telemetry & Tracking** | Heavy (SupportAssist, telemetry) | None | **Zero (100% Offline)** |
| **Hardware G-Mode Toggle (F9 / G-Key)** | Often buggy / delayed | Limited / manual | **Native BIOS `SetGMode(1/0)` + debounced hook** |
| **Kernel Driver Required** | Yes | Yes (WinRing0) | **No (Stock Windows WMI only)** |
| **Anti-Cheat Safe (Vanguard/EAC/BattlEye)**| Sometimes flagged | Can trigger bans | **100% Safe** |
| **Focus-Free In-Game Overlay** | Sluggish, steals focus | None | **Instant (`WS_EX_NOACTIVATE`), auto-tucking** |
| **Game Launch Auto-Switching** | Buggy / slow detection | Manual curves | **Instant auto-switch + launch grace delay** |
| **Anti-Spoofing & Publisher Lock** | None | None | **Exact `.exe` path + Authenticode CN lock** |
| **Config Tamper Recovery** | None (resets to defaults) | None | **Automatic `apps.json.bak` + SHA-256 recovery** |
| **Uninstaller Cleanliness** | Leaves registry & services behind| Manual cleanup | **Resets BIOS to Balanced + verified cleanup** |

---

## ✨ Features

### 1. Direct Dell BIOS ACPI WMI Engine
- **Stock Thermal Profiles**:
  - **Quiet**: `0xA3` (USTT) / `0x96` (Legacy) — low fan noise for office/media.
  - **Balanced**: `0xA0` (USTT) / `0x97` (Legacy) — daily multitasking & casual browsing.
  - **Performance**: `0xA4` (USTT) / `0x99` (Legacy) — unlocked power limits and elevated fan curves.
  - **G-Mode**: `0xAB` — maximum cooling capacity (`SetGMode(1)` + `Thermal_Control(0xAB)`).
- **Exact Fan Speeds**: Queries motherboard registers `0x32` (CPU fan) and `0x33` (Video fan) for authentic RPM readings.
- **Asynchronous COM Dispatch (`PostUiAsync`)**: Solves Windows low-level hook stalls (`RPC_E_CANTCALLOUT_ININPUTSYNCCALL`), ensuring instant keyboard response.
- **Fail-Safe Thermal Guard**: Automatically steps up to Balanced if temperatures exceed 95°C CPU or 85°C GPU while in Quiet mode.

### 2. Focus-Free Game Overlay (`Alt+G`)
- Utilizes `WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW` so clicking or opening the overlay never pulls focus from competitive games.
- **Auto-Tuck to Edge**: Tucks cleanly into an ultra-slim 9px vertical accent bar on your chosen screen edge (like the Samsung Edge Panel) after a configurable delay (default: 5s).
- **Pin Mode**: Click the **Pin** button to keep real-time CPU/GPU temperatures and exact fan RPMs pinned in any screen corner.
- **Quick Preset Shortcuts**: When expanded, press `Alt+1` (Quiet), `Alt+2` (Balanced), `Alt+3` (Perf), or `Alt+4` (G-Mode).

### 3. Hardware Key Detector & Live Hotkey Picker
- **Dell G-Key & F9 Dual Detection**: Seamlessly captures the physical Dell G-Key whether Fn-Lock is ON or OFF (registers both `VK_F17 0x80` and `F9 0x78` alongside `AWCCWmiEvent`).
- **Live Rebinding**: Change hotkeys in Settings without restarting the app or modifying code.
- **Live Key Detector**: Displays the detected Win32 virtual-key code in real time (e.g., `Alt+M (VK 0x4D)`).

### 4. Smart App Rules & Anti-Spoofing Security
- **Per-App Automation**: Configure custom profiles on game launch (e.g., `Cyberpunk2077.exe` -> G-Mode, `blender.exe` -> Performance) and custom restore profiles on exit (Balanced, Quiet, or Keep).
- **Browse .exe & Registry Auto-Discovery**: Select running games or browse installed desktop games from Windows Registry `App Paths` and `Uninstall` keys.
- **Exact Path Lock**: Prevents spoofed executables in temp or download folders from triggering profile changes.
- **Publisher Verification**: Checks Authenticode digital certificates to verify the binary author (e.g. `Riot Games, Inc.`, `CD PROJEKT S.A.`, `Valve Corp.`).
- **Launch Grace Delay**: Avoids unnecessary fan spin-ups during brief launches or accidental clicks.
- **Instant AC Unplug Reaction**: Immediately drops high-draw profiles to battery fallback (Balanced or Quiet) when unplugging the charger.

### 5. Windows 11 Native Architecture & Zero-Tear UI
- **Zero-Tear Tab Transitions**: Uses `WS_EX_COMPOSITED` and `WM_SETREDRAW` atomic frame transitions to prevent UI flicker when navigating between Overview, App Rules, and Settings.
- **DPI-Aware & Fullscreen-Responsive**: Scales cleanly on 100%, 125%, 150%, and 200% Windows display scaling.
- **Self-Healing Config**: Automatically creates `apps.json.bak` and verifies configuration files with SHA-256 hashes on startup. If corrupted or tampered with, it recovers cleanly.
- **Silent Uninstall Cleanup Verification**: Uninstaller resets BIOS to Balanced, stops all processes, removes scheduled tasks, deletes local code-signing certs, and verifies every step.

---

## 📥 Installation

ThermSwitch is distributed as a self-contained, all-in-one package with a one-click automated installer.

### Prerequisites
- **Laptop**: Dell G15 5511 (or compatible Dell G-Series / Alienware model with `AWCCWmiMethodFunction`).
- **Operating System**: Windows 11 (64-bit) or Windows 10 (21H2+).
- **Runtime**: Built-in Windows `.NET Framework 4.8` (installed by default on Windows 10 and 11). **No external SDK or compiler installation required.**

### Quick Install (30 Seconds)
1. Download the latest `ThermSwitch-DellG15-5511-Win11.zip` from [Releases](https://github.com).
2. Extract the folder to any location on your PC.
3. Right-click `Install-ThermSwitchG15.bat` and select **Run as administrator** (or double-click and accept the UAC prompt).
4. The installer will:
   - Compile `ThermSwitchG15.cs` natively into `C:\Program Files\ThermSwitch\ThermSwitchG15.exe` with an embedded `requireAdministrator` UAC manifest (so manual Start Menu relaunches still retain full BIOS WMI temp & profile permissions).
   - Lock NTFS permissions (ACLs) to Administrators and SYSTEM.
   - Self-sign the binary with a trusted machine certificate for clean Windows SmartScreen integration.
   - Register a silent, elevated logon task (`ThermSwitchG15`) so it runs automatically in your system tray on boot without UAC prompts.
   - Add a Start Menu shortcut and register ThermSwitch in Windows 11 **Installed Apps**.
   - Launch ThermSwitch immediately.

---

## 🎮 Default Hotkeys

| Hotkey | Action | Notes |
| :--- | :--- | :--- |
| **`F9`** or **Physical G-Key** | **Toggle G-Mode ON / OFF** | Activates stock Dell G-Mode (`SetGMode(1)` + `0xAB`). Press again to restore prior profile. |
| **`Alt + G`** | **Toggle Focus-Free Overlay** | Opens/closes the floating telemetry bar. Never minimizes games. |
| **`Alt + 1`** | **Select Quiet Profile** | Active while overlay is open. |
| **`Alt + 2`** | **Select Balanced Profile** | Active while overlay is open. |
| **`Alt + 3`** | **Select Performance Profile** | Active while overlay is open. |
| **`Alt + 4`** | **Select G-Mode Profile** | Active while overlay is open. |

*All hotkeys can be rebound live under **Settings > Live Hotkey Picker**.*

---

## ⚙️ Configuration (`apps.json`)

Your settings and app rules are saved to:
`%LOCALAPPDATA%\ThermSwitch\apps.json`
*(or `%ProgramData%\ThermSwitch\apps.json` if locked to ProgramData in settings)*

### Example `apps.json`:
```json
{
  "hardware": "Dell G15 5511",
  "os": "Windows 11 Home 64-bit",
  "settings": {
    "idlePreset": "balanced",
    "autoRevertOnExit": true,
    "defaultAppPreset": "performance",
    "launchGraceDelaySeconds": 5,
    "exitCooldownSeconds": 4,
    "instantAcPowerReaction": true,
    "batteryFallbackPreset": "quiet",
    "resyncOnWake": true,
    "syncWindowsPowerMode": true,
    "autoDetectBiosTable": true,
    "biosFailSafeGuard": true,
    "configIntegrityBackup": true,
    "verifyInstallPathOnStartup": true,
    "overlayHotkey": "Alt+G",
    "overlayCorner": "top-right",
    "overlayAutoTuckSeconds": 5,
    "showGModeOsdToast": true,
    "enableGModeKey": true,
    "gModeKeyBinding": "F9"
  },
  "apps": [
    {
      "name": "Cyberpunk 2077",
      "executable": "Cyberpunk2077.exe",
      "matchPath": "C:\\Games\\Cyberpunk 2077\\bin\\x64",
      "requireExactPath": true,
      "expectedPublisher": "CD PROJEKT S.A.",
      "targetPreset": "g_mode",
      "exitPreset": "balanced",
      "enabled": true
    },
    {
      "name": "Blender",
      "executable": "blender.exe",
      "matchPath": "C:\\Program Files\\Blender Foundation\\Blender 4.0",
      "requireExactPath": false,
      "targetPreset": "performance",
      "exitPreset": "quiet",
      "enabled": true
    }
  ]
}
```

---

## 🛡️ Safety & Anti-Cheat Compatibility

- **Anti-Cheat Safe**: Unlike overclocking or custom-curve utilities that bundle unsigned kernel drivers (`WinRing0.sys`), ThermSwitch uses **zero kernel drivers**. It communicates strictly via standard Windows ACPI WMI queries. Games protected by **Riot Vanguard (Valorant)**, **Easy Anti-Cheat (Apex Legends, Fortnite)**, and **BattlEye (Rainbow Six Siege)** run completely unhindered.
- **No NVRAM Flashing**: ThermSwitch never alters BIOS NVRAM tables or voltage offsets. It only invokes Dell's official runtime thermal profile codes.
- **Fail-Safe Protection**: If the CPU reaches 95°C or GPU reaches 85°C while in Quiet profile, ThermSwitch automatically overrides the profile to Balanced to maintain system safety.
- **Clean Uninstallation**: Running `Uninstall-ThermSwitchG15.bat` or uninstalling from Windows Settings sends a BIOS WMI reset command to return the laptop to Balanced mode (`0xA0`) before removing files and scheduled tasks.

---

## 🛠️ Building from Source

To compile the C# desktop app manually without using the batch installer:

```cmd
cd ThermSwitch-DellG15-5511
%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /optimize+ /out:ThermSwitchG15.exe /reference:System.Core.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Management.dll /reference:System.Web.Extensions.dll ThermSwitchG15.cs
```

To run the web preview and test suite locally:
```bash
npm install
npm run test    # Runs node:test suite across hotkeyParser, presetEngine, zipBuilder, and scriptGenerator
npm run build   # Compiles Vite web preview
npm run dev     # Starts local preview on port 3000
```

---

## 🤝 Contributing

Contributions, bug reports, and hardware testing on other Dell G-Series models (G15 5515, G15 5520, G16 7630) are welcome!
1. Fork the repository.
2. Create a feature branch (`git checkout -b feature/bios-enhancement`).
3. Commit your changes (`git commit -m 'Add support for USTT profile 0xA5'`).
4. Push to the branch (`git push origin feature/bios-enhancement`).
5. Open a Pull Request.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

*Disclaimer: ThermSwitch is an independent open-source project and is not affiliated with, endorsed by, or associated with Dell Technologies or Alienware. Dell, Alienware, and Dell G15 are trademarks of Dell Inc.*
