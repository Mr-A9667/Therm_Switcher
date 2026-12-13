# ThermSwitch (Dell G15 5511)

> [!IMPORTANT]
> **Looking to install or update ThermSwitch on your laptop?**
> Download [**`ThermSwitch-DellG15-5511-Win11.zip`**](https://github.com/Mr-A9667/Therm_Switcher/releases/latest/download/ThermSwitch-DellG15-5511-Win11.zip) directly (or view all versions on [**Releases**](https://github.com/Mr-A9667/Therm_Switcher/releases)) — do **not** clone `main`, as this branch holds the web Configurator source code. Upgrading over an existing install updates all files in place and keeps your saved `apps.json` rules intact.

A lightweight, standalone Windows 11 thermal profile switcher, per-app automation watcher, and focus-free in-game overlay built specifically for the **Dell G15 5511** — with **zero Alienware Command Center (AWCC) bloat**, **zero kernel drivers**, and **zero telemetry**.

ThermSwitch talks directly to Dell's motherboard BIOS ACPI/WMI bridge (`root\wmi` → `AWCCWmiMethodFunction`) so your laptop uses Dell's native stock Embedded Controller (EC) thermal & fan curves safely while switching automatically per app, temperature, lock state, hotkey, or power source.

> **Latest Release:** [`v1.5.0`](https://github.com/Mr-A9667/Therm_Switcher/releases/latest) · **Direct Download:** [`ThermSwitch-DellG15-5511-Win11.zip`](https://github.com/Mr-A9667/Therm_Switcher/releases/latest/download/ThermSwitch-DellG15-5511-Win11.zip) · **Target:** Dell G15 5511 (`Windows 11`) · **Idle Footprint:** ~8–11 MB RAM, 0.0% idle CPU · **Anti-Cheat Safe:** No `WinRing0`, no direct EC pokes

---

## Screenshots

| Overview Dashboard | App Rules & Anti-Spoofing |
| :---: | :---: |
| ![Overview Dashboard](Screenshots/overview.png) | ![App Rules](Screenshots/app-rules.png) |

| Settings & Live Hotkeys |
| :---: |
| ![Settings](Screenshots/Settings.png) |

| BIOS / G-Mode Health Check |
| :---: |
| ![BIOS Health Check](Screenshots/health-check.png) |

### Focus-Free In-Game Overlay & Animated Preset OSD Capsules

| Floating Overlay (`Alt+G`) |
| :---: |
| ![In-Game Overlay](Screenshots/overlay.png) |

| Quiet (`Alt+1` · `0xA3`) | Balanced (`Alt+2` · `0xA0`) |
| :---: | :---: |
| ![Quiet OSD](Screenshots/osd-quiet.gif) | ![Balanced OSD](Screenshots/osd-balanced.gif) |

| Performance (`Alt+3` · `0xA1` / `0xA4`) | G-Mode (`Alt+4` / `F9` · `0xAB`) |
| :---: | :---: |
| ![Performance OSD](Screenshots/osd-performance.gif) | ![G-Mode OSD](Screenshots/osd-gmode1.gif) |

---

## Key Features

### Direct Dell BIOS ACPI Thermal Profiles & Fast WMI Engine
* **4 Native Stock Presets:**
  * **Quiet** (`0xA3` USTT / `0x96` Legacy) — `Alt+1`
  * **Balanced** (`0xA0` USTT / `0x97` Legacy) — `Alt+2`
  * **Performance** (auto-probed `0xA4` → `0xA1` → `0x99` → `0x98`, resolving cleanly to `0xA1` on G15 5511 BIOSes exposing `0xA0–0xA3`) — `Alt+3`
  * **G-Mode** (`0xAB` via `Thermal_Control` + `SetGMode(1/0)`) — `Alt+4`, `F9`, or hardware `Dell G-Key`
* **Cached WMI Fast Path & Non-Blocking I/O:** Reuses the Dell BIOS ACPI handle with automatic transport-fault recovery, sleep/wake cache reset, background sensor polling, and non-blocking profile writes so rapid toggles never stall the UI or lose your previous profile.
* **Auto-Discovered BIOS Tables:** Reads `Thermal_Information(0x02)` / `(0x03)` descriptor counts, verifies active profile changes via both `0x0C` and `0x0B`, and leaves Dell's stock EC temperature-dependent fan curves untouched.
* **Exact Live Telemetry & Thermal Gauges:** Displays real CPU/GPU temperatures (`°C`), color-coded live thermal meter strips, and exact BIOS fan speeds (`RPM`) with zero estimated percentages.

### Smart Automation, Thermal Protection & Power Resilience
* **Flexible Per-App Rule Matching:** Add any app via **Browse `.exe`**, currently open apps, or installed Windows applications with native `.exe` icons and independent **On Launch** / **On Exit** presets (`Default Idle`, `Quiet`, `Balanced`, or `Keep Current`).
* **Temperature-Gated Lock-Screen Auto-Quiet (`Win+L`):** Steps down to **Quiet** when Windows is locked *only* if temperatures are cool (`≤ 65°C` CPU and `≤ 58°C` GPU). If locked while still hot after gaming—or if background load heats the laptop to `75°C` CPU / `68°C` GPU while locked—active cooling stays on or wakes immediately, and unlocking restores your pre-lock profile.
* **Optional Temperature-Triggered Preset Auto-Boost (AC Only):** Automatically boosts unlisted heavy apps or games to stock Dell **Performance** or **G-Mode** after sustained high temperatures, then reverts cleanly after hysteresis cool-down—with adaptive 2s/5s sensor polling and zero custom fan curves.
* **Dedicated AC Idle & On-Battery Idle Profiles:** Run separate desktop idle profiles on AC (e.g., `Balanced`) vs. Battery (e.g., `Quiet`), plus instant `Performance`/`G-Mode` drop-down on AC unplug and automatic restore when plugged back in.
* **Launch Grace, Exit Cooldown & Overlap Protection:** Prevents fan spikes on brief launchers/updaters (`Launch Grace Delay`), smooths quick app restarts (`Exit Cooldown Delay`), and holds the highest active thermal rank while multiple watched apps run.
* **Sleep / Wake Resync & Windows Power Mode Sync:** Re-applies your active BIOS profile after Modern Standby / Sleep and optionally syncs Windows 11 Power Mode (`Best Power Efficiency` / `Balanced` / `Best Performance`).
* **BIOS Thermal Fail-Safe:** Blocks `Quiet` mode and restores `Balanced` if CPU reaches `>= 95°C` or GPU reaches `>= 85°C`.

### Windows 11 Native Polish, Focus-Free Overlay & Anytime Hotkeys
* **Native Windows 11 Dark UI:** DWM Mica backdrop, profile-tinted accent glow on the active card, live thermal meter strips, native app icons, and a compact sidebar status footer showing live power state, active BIOS hex, and Temp Auto-Boost / Fail-Safe status.
* **Global Hotkeys Anywhere:** `Alt+G` toggles the overlay, `Alt+1..4` switch thermal presets anytime (even while the overlay is hidden or tucked), and `F9` / `Dell G-Key` (`VK_F17` + `AWCCWmiEvent`) toggles **G-Mode**.
* **Focus-Free (`WS_EX_NOACTIVATE`):** Check temps/RPM or switch modes without minimizing or alt-tabbing fullscreen games.
* **Slim Edge Handle Auto-Tuck:** Automatically collapses to a slim `9px` edge pill in your chosen screen corner after inactivity.
* **Animated 1.5s Focus-Free OSD Capsule & Live Settings Preview:** Glassmorphic profile-colored toast with a draining progress bar whenever presets or G-Mode switch, plus **Preview OSD Toast** and **Toggle Overlay** buttons right inside Settings to test any screen corner live.
* **Live Hotkey Picker & Hardware Key Detector:** Rebind overlay and G-Mode keys live and inspect raw `HOOK` / `ACPI` key events in real time.

### Security Hardening & Diagnostics
* **One-Click BIOS / G-Mode Health Check:** Read-only diagnostic displaying BIOS table mode, active mode register (`0x0C`/`0x0B`), supported mode hex codes, discovered `Fans` & `Sensors` IDs, `GetGMode` status, live temps/RPM, Admin elevation, install-path status, and SHA-256 config integrity.
* **Anti-Spoofing App Lock:** Optional **Exact Executable Path** and **Authenticode Publisher CN** lock per rule.
* **Hardened Native Install:**
  * Compiles cleanly into ACL-locked `C:\Program Files\ThermSwitch` (`SYSTEM` + `Administrators` full, `Users` read/execute).
  * `SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32)` prevents DLL preloading/hijacking.
  * Local Authenticode self-signing (`CN=ThermSwitch Local Code Signing`).
  * Automatic `apps.json.bak` + `.sha256` backup and tamper recovery.
* **Seamless Elevation:** Manual launches request Administrator access cleanly via UAC (`requireAdministrator`), while Windows login startup runs elevated silently via Task Scheduler (`/RL HIGHEST --tray`).

---

## Requirements
* **Laptop:** Dell G15 5511 (or compatible Dell G-Series / Alienware `AWCCWmiMethodFunction` ACPI BIOS)
* **OS:** Windows 11 (x64)
* **Compiler:** Built-in Windows `.NET Framework 4.x` (`csc.exe`) — already included in Windows 11; zero external downloads or SDKs needed

---

## Installation & Updating

1. Download [**`ThermSwitch-DellG15-5511-Win11.zip`**](https://github.com/Mr-A9667/Therm_Switcher/releases/latest/download/ThermSwitch-DellG15-5511-Win11.zip) (or grab it from [**Releases**](https://github.com/Mr-A9667/Therm_Switcher/releases)) and extract it into one folder (`ThermSwitch-DellG15-5511\`).
2. Double-click **`Install-ThermSwitchG15.bat`** and click **Yes** on the Windows UAC prompt.

The installer stops any running instance, compiles `ThermSwitchG15.cs` natively with `csc.exe`, overwrites the files cleanly in `C:\Program Files\ThermSwitch` (reusing your existing local signing certificate and deleting temp build files so no extra storage is left behind), refreshes the Start Menu shortcut, **Installed Apps** entry, and silent elevated logon task (`--tray`), and preserves your existing `apps.json` rules and settings.

---

## Package Files (`ThermSwitch-DellG15-5511-Win11.zip`)

| File | Description |
| :--- | :--- |
| `Install-ThermSwitchG15.bat` | Self-elevating 1-click native Windows 11 compiler & in-place installer/updater |
| `ThermSwitchG15.cs` | Complete standalone C# WinForms tray, overlay, hotkey & BIOS WMI app |
| `apps.json` | Watched apps & settings configuration |
| `Uninstall-ThermSwitchG15.bat` | Stops app, resets BIOS (`G-Mode OFF`, `Balanced 0xA0/0x97`), removes task/certs/files |
| `ThermSwitchG15.ps1` | Optional headless PowerShell watcher companion script |
| `README.txt` | Offline hotkey & install quick reference |

---

## Default Hotkeys

| Shortcut | Action |
| :--- | :--- |
| `F9` / `Dell G-Key` | Toggle **G-Mode** (`0xAB` + `SetGMode`) |
| `Alt + G` | Toggle In-Game Overlay / expand from Slim Edge Handle |
| `Alt + 1` | Switch to **Quiet** |
| `Alt + 2` | Switch to **Balanced** |
| `Alt + 3` | Switch to **Performance** |
| `Alt + 4` | Switch to **G-Mode** |

---

## Uninstallation

Uninstall via **Windows Settings → Apps → Installed Apps → ThermSwitch (Dell G15 5511)**, or run:

```bat
C:\Program Files\ThermSwitch\Uninstall-ThermSwitchG15.bat
```

The uninstaller stops `ThermSwitchG15.exe`, resets Dell BIOS G-Mode OFF and Balanced (`0xA0` / `0x97`), removes the scheduled login task, deletes the local signing certificates (`My`, `Root`, `TrustedPublisher`), removes `C:\Program Files\ThermSwitch`, and prints a `[VERIFIED]` cleanup summary while keeping your `apps.json` rules intact.

---

## Repository Structure (For Developers)

* **Releases (`ThermSwitch-DellG15-5511-Win11.zip`):** Ready-to-install Windows 11 C# / `.bat` package for end users.
* **`src/` (Web Configurator):** React + TypeScript configurator UI used to customize default app rules, hotkeys, and timings and generate `ThermSwitch-DellG15-5511-Win11.zip` locally:
  ```bash
  npm install
  npm run dev
  ```

---

## License

MIT License — see [LICENSE](LICENSE) for details.
