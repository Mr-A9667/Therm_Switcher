<div align="center">
  <img src="Screenshots/thermswitch-logo.png" alt="ThermSwitch Logo" width="84" height="84" />
  <h1>ThermSwitch</h1>
  <p><strong>Standalone Dell G15 5511 Thermal Switcher, Floating Overlay &amp; Animated OSD for Windows 11</strong></p>
  <p>Zero Alienware Command Center (AWCC) bloat · Zero kernel drivers · Zero telemetry</p>

  <p>
    <a href="https://github.com/Mr-A9667/Therm_Switcher/releases/latest"><img src="https://img.shields.io/github/v/release/Mr-A9667/Therm_Switcher?style=flat-square&color=2563EB&label=Release" alt="Latest Release" /></a>
    <a href="https://github.com/Mr-A9667/Therm_Switcher/releases"><img src="https://img.shields.io/github/downloads/Mr-A9667/Therm_Switcher/total?style=flat-square&color=0EA5E9&label=Downloads" alt="Total Downloads" /></a>
    <img src="https://img.shields.io/badge/Target-Dell%20G15%205511-1E293B?style=flat-square" alt="Target Dell G15 5511" />
    <img src="https://img.shields.io/badge/OS-Windows%2011%20x64-1E293B?style=flat-square" alt="Windows 11 x64" />
    <img src="https://img.shields.io/badge/Telemetry-Zero%20%2F%20100%25%20Offline-10B981?style=flat-square" alt="Zero Telemetry" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3B82F6?style=flat-square" alt="MIT License" /></a>
  </p>

  <p>
    <a href="#installation--updating"><strong>Download &amp; Install</strong></a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#key-features">Features</a> ·
    <a href="#default-hotkeys">Hotkeys</a> ·
    <a href="#faq">FAQ</a> ·
    <a href="#security--community">Security &amp; Contributing</a>
  </p>
</div>

> [!IMPORTANT]
> **Looking to install or update ThermSwitch on your laptop?**
> Download [**`ThermSwitch-DellG15-5511-Win11.zip`**](https://github.com/Mr-A9667/Therm_Switcher/releases/latest/download/ThermSwitch-DellG15-5511-Win11.zip) directly (or view all versions on [**Releases**](https://github.com/Mr-A9667/Therm_Switcher/releases)) — do **not** clone `main`, as this branch holds the web Configurator source code. Running the installer over an existing setup updates all files in place and keeps your saved `apps.json` rules intact.

ThermSwitch talks directly to Dell's motherboard BIOS ACPI/WMI bridge (`root\wmi` → `AWCCWmiMethodFunction`) so your laptop runs Dell's native stock Embedded Controller (EC) thermal and fan curves safely while switching automatically per app, temperature, lock state, hotkey, or power source.

| Metric | Specification |
| :--- | :--- |
| **Target Hardware** | **Dell G15 5511** (`AWCCWmiMethodFunction` ACPI BIOS; other Dell models unsupported) |
| **Idle Footprint** | ~8–11 MB RAM, 0.0% idle CPU |
| **Anti-Cheat Safety** | Kernel-free — no `WinRing0`, unsigned drivers, direct EC pokes, or game-memory access (not guaranteed with every anti-cheat policy) |
| **Network & Privacy** | 100% offline — zero network requests, zero API keys, zero analytics |

---

## Screenshots

<!--
  Scaled proportionally to native aspect ratios for GitHub's ~880px markdown container
  with zero upscaling beyond source pixels:
  - overview.png (1291×867, 1.49:1) & app-rules.png (1292×866, 1.49:1) -> 410px each (matched 275px height)
  - Settings.png (1290×866, 1.49:1) -> 820px full-width showcase (550px height)
  - health-check.png (947×130, 7.28:1) -> 820px aligned strip (113px height, below native 947px)
  - overlay.png (421×171, 2.46:1) -> 420px crisp 1:1 native display
  - osd-*.gif (278–286px × 66–74px) -> normalized 284px crisp 1:1 2×2 grid
-->

<div align="center">
  <table>
    <tr>
      <th align="center">Overview Dashboard</th>
      <th align="center">App Rules &amp; Anti-Spoofing</th>
    </tr>
    <tr>
      <td align="center"><img src="Screenshots/overview.png" alt="Overview Dashboard" width="410" /></td>
      <td align="center"><img src="Screenshots/app-rules.png" alt="App Rules and Anti-Spoofing" width="410" /></td>
    </tr>
  </table>

  <table>
    <tr>
      <th align="center">Settings &amp; Live Hotkeys</th>
    </tr>
    <tr>
      <td align="center"><img src="Screenshots/Settings.png" alt="Settings and Live Hotkeys" width="820" /></td>
    </tr>
  </table>

  <table>
    <tr>
      <th align="center">BIOS / G-Mode Health Check</th>
    </tr>
    <tr>
      <td align="center"><img src="Screenshots/health-check.png" alt="BIOS and G-Mode Health Check" width="820" /></td>
    </tr>
  </table>
</div>

### Focus-Free In-Game Overlay & Animated Preset OSD Capsules

<div align="center">
  <table>
    <tr>
      <th align="center">Floating Overlay (<code>Alt+G</code>)</th>
    </tr>
    <tr>
      <td align="center"><img src="Screenshots/overlay.png" alt="Floating In-Game Overlay" width="420" /></td>
    </tr>
  </table>

  <table>
    <tr>
      <th align="center">Quiet (<code>Alt+1</code> · <code>0xA3</code>)</th>
      <th align="center">Balanced (<code>Alt+2</code> · <code>0xA0</code>)</th>
    </tr>
    <tr>
      <td align="center"><img src="Screenshots/osd-quiet.gif" alt="Quiet OSD Animation" width="284" /></td>
      <td align="center"><img src="Screenshots/osd-balanced.gif" alt="Balanced OSD Animation" width="284" /></td>
    </tr>
    <tr>
      <th align="center">Performance (<code>Alt+3</code> · <code>0xA1</code> / <code>0xA4</code>)</th>
      <th align="center">G-Mode (<code>Alt+4</code> / <code>F9</code> · <code>0xAB</code>)</th>
    </tr>
    <tr>
      <td align="center"><img src="Screenshots/osd-performance.gif" alt="Performance OSD Animation" width="284" /></td>
      <td align="center"><img src="Screenshots/osd-gmode1.gif" alt="G-Mode OSD Animation" width="284" /></td>
    </tr>
  </table>
</div>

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
  * Compiles locally on your machine from readable C# source (`ThermSwitchG15.cs`) into ACL-locked `C:\Program Files\ThermSwitch` (`SYSTEM` + `Administrators` full, `Users` read/execute).
  * `SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32)` prevents DLL preloading/hijacking.
  * The locally compiled executable is **unsigned**. The installer does not create certificates or add them to Windows trust stores.
  * Automatic `apps.json.bak` + `.sha256` backup and tamper recovery.
* **Seamless Elevation:** Manual launches request Administrator access cleanly via UAC (`requireAdministrator`), while Windows login startup runs elevated silently via Task Scheduler (`/RL HIGHEST --tray`).

---

## Requirements

* **Laptop:** **Dell G15 5511** (official support is limited to the 5511's `AWCCWmiMethodFunction` ACPI BIOS; other models are unsupported)
* **OS:** Windows 11 (`x64`)
* **Compiler:** Built-in Windows `.NET Framework 4.x` (`csc.exe`) — already included in Windows 11; zero external downloads or SDKs needed

---

## Installation & Updating

The installer uses only its embedded application source, initial rules and uninstaller. The other files in the ZIP remain available for inspection and standalone use. Editing them does not change the installation. To customize a new installation, edit the rules in the configurator and export again. Initial `apps.json` must fit in 128 KiB including UTF-8 encoding and Windows line endings.

Use the downloaded batch file unchanged. Saving it with a text editor can invalidate its integrity checks. Run it locally and approve elevation with the same Windows account. If setup detects rules in a different configuration location, it stops without migrating them. Keep the original location when upgrading.

1. Download [**`ThermSwitch-DellG15-5511-Win11.zip`**](https://github.com/Mr-A9667/Therm_Switcher/releases/latest/download/ThermSwitch-DellG15-5511-Win11.zip) (or grab a specific release from [**Releases**](https://github.com/Mr-A9667/Therm_Switcher/releases)) and extract it into one folder (`ThermSwitch-DellG15-5511\`).
2. Double-click **`Install-ThermSwitchG15.bat`** and click **Yes** on the Windows UAC prompt.

**Updating an existing installation**

Run the new `Install-ThermSwitchG15.bat` directly. It compiles the unsigned executable before stopping the old app, refreshes the installed files and shortcuts, and keeps your existing `apps.json`. The new installer and uninstaller leave certificates from earlier versions untouched.

If your saved web configuration requested automatic signing, the export screen asks you to acknowledge the unsigned policy before generating an installer. Publisher locks on watched applications still use Authenticode verification.

---

## Package Files (`ThermSwitch-DellG15-5511-Win11.zip`)

| File | Description |
| :--- | :--- |
| `Install-ThermSwitchG15.bat` | Self-elevating 1-click native Windows 11 compiler & in-place installer/updater |
| `ThermSwitchG15.cs` | Complete standalone C# WinForms tray, overlay, hotkey & BIOS WMI app |
| `apps.json` | Watched apps & settings configuration |
| `Uninstall-ThermSwitchG15.bat` | Stops app, resets BIOS (`G-Mode OFF`, `Balanced 0xA0/0x97`), removes task and program files |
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

The uninstaller stops `ThermSwitchG15.exe`, requests G-Mode OFF and Balanced (`0xA0` / `0x97`), removes the scheduled login task and `C:\Program Files\ThermSwitch`, and prints a cleanup summary. It keeps `apps.json` and leaves existing certificates untouched.

---

## FAQ

<details>
<summary><strong>Why do both fans ramp up when the CPU hits ~85°C even if the GPU is cool (~30°C)?</strong></summary>

This is completely normal on the Dell G15 5511. The CPU and GPU share linked copper heatpipes, so Dell's Embedded Controller ramps up both blowers based on the hottest chip to clear heat across the entire thermal assembly faster. ThermSwitch only switches Dell's stock BIOS profiles and never overrides Dell's native fan curves.
</details>

<details>
<summary><strong>Why does Windows SmartScreen warn when running <code>Install-ThermSwitchG15.bat</code>?</strong></summary>

Windows SmartScreen may warn about the installer. Windows or organizational policies may also block the unsigned executable, even when compiled locally. Download the ZIP from [GitHub Releases](https://github.com/Mr-A9667/Therm_Switcher/releases) and review the batch file and embedded source before running it. If blocked, stop and consult your administrator. Do not disable security protections to install ThermSwitch.
</details>

<details>
<summary><strong>Do I need to uninstall the old version before updating?</strong></summary>

No. Running the new `Install-ThermSwitchG15.bat` replaces the installed files in place in `C:\Program Files\ThermSwitch`, leaves zero duplicate files behind, and keeps your saved `apps.json` app rules and settings intact.
</details>

<details>
<summary><strong>Why do CPU/GPU temperatures update slower or read slightly lower than GPU-Z / HWiNFO?</strong></summary>

ThermSwitch reads temperatures directly from Dell's **BIOS Embedded Controller (EC)** via ACPI WMI rather than using kernel drivers (`WinRing0` / MSR / SMU) to poll raw silicon die sensors. The BIOS EC intentionally smooths and averages temperatures so fans don't spike on brief 1-second load bursts, which means readings can lag slightly behind live die spikes shown in GPU-Z or HWiNFO. On older Dell laptops with Legacy EC firmware (such as the Dell G5 SE), this EC lag and offset is noticeably larger. The trade-off is **zero kernel drivers** (avoiding kernel-driver anti-cheat conflicts) and readings that match what Dell's own fan curve reacts to.
</details>

<details>
<summary><strong>Does ThermSwitch support other Dell laptops like the Dell G5 SE?</strong></summary>

No — **ThermSwitch is built and tested specifically for the Dell G15 5511**, and is not a multi-model utility. While someone has tested it on an older Dell G5 SE (`5505`) and basic BIOS profile switching worked, other models use different EC thermal tables, missing modes (for example, no `Quiet` mode), and slower/different BIOS EC sensor reporting, so behavior outside the Dell G15 5511 is unsupported.
</details>

<details>
<summary><strong>What happens if ThermSwitch crashes or is force-closed while a profile is active?</strong></summary>

Your laptop stays protected by **Dell's stock BIOS/EC thermal hardware curves** — ThermSwitch never overrides fan tables, thermal throttling, or power limits. On a normal exit, ThermSwitch automatically reverts `G-Mode` back to `Balanced` (`0xA0`). If the process is force-killed unexpectedly, the last selected factory profile remains active (with Dell's native EC fan ramps still enforcing safe temperatures) until you reopen ThermSwitch, press the hardware G-Key, or reboot.
</details>

<details>
<summary><strong>How does ThermSwitch handle differences across Dell G15 5511 BIOS versions?</strong></summary>

Instead of firing blind writes, `DiscoverCapabilities()` queries Dell's `Thermal_Information` ACPI table at startup to detect whether the BIOS uses newer **USTT** (`0xA0–0xAB`) or **Legacy** (`0x96–0xAB`) codes, probes `GetGMode` / `SetGMode` support once (`Thermal_Control`-only BIOSes skip unsupported `SetGMode` calls), and reads back the active register (`0x0C`/`0x0B`) when supported to verify switches. You can inspect your exact BIOS table and live WMI status anytime using the read-only **BIOS / G-Mode Health Check** in Settings.
</details>

---

## Repository Structure (For Developers)

* **Releases (`ThermSwitch-DellG15-5511-Win11.zip`):** Ready-to-install Windows 11 C# / `.bat` package for end users.
* **`src/` (Web Configurator):** React + TypeScript configurator UI used to customize default app rules, hotkeys, and timings and generate `ThermSwitch-DellG15-5511-Win11.zip` locally:
  ```bash
  npm install
  npm run dev
  ```
* **Verification Commands:**
  ```bash
  npx tsx --test src/utils/*.test.ts   # Run all unit & C# 5.0 syntax tests
  npm run lint                         # TypeScript type-check
  npm run build                        # Production Vite build
  ```

---

## Security & Community

* **Report a Bug:** Open a [Bug Report](https://github.com/Mr-A9667/Therm_Switcher/issues/new?template=bug_report.yml)
* **Suggest a Feature:** Open a [Feature Request](https://github.com/Mr-A9667/Therm_Switcher/issues/new?template=feature_request.yml)
* **Security Policy:** See [SECURITY.md](SECURITY.md) for supported versions, privilege scope, and private vulnerability reporting
* **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, C# 5.0 rules, and PR guidelines
* **Code of Conduct:** See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

---

## License

MIT License — see [LICENSE](LICENSE) for details.
