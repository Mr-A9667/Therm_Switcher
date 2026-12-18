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
> **Build the Windows installer locally** using the [instructions below](#installation--updating). If you installed a previous batch release, complete the [one-time migration](#one-time-migration-from-the-batch-installer) first.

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
  * **G-Mode** (`0xAB` via `Thermal_Control` + optional `SetGMode(1/0)`) — `Alt+4`, `F9`, or hardware `Dell G-Key`
* **Cached WMI Fast Path & Non-Blocking I/O:** Reuses the Dell BIOS ACPI handle with automatic transport-fault recovery, sleep/wake cache reset, background sensor polling, and non-blocking profile writes so rapid toggles never stall the UI or lose your previous profile.
* **Auto-Discovered BIOS Tables:** Enumerates `Thermal_Information(0x03)` IDs and checks the active profile using `0x0B`. Dell’s stock fan curves remain untouched.
* **Exact Live Telemetry & Thermal Gauges:** Displays real CPU/GPU temperatures (`°C`), color-coded live thermal meter strips, and exact BIOS fan speeds (`RPM`) with zero estimated percentages.

### Smart Automation, Thermal Protection & Power Resilience
* **Flexible Per-App Rule Matching:** Add any app via **Browse `.exe`**, currently open apps, or installed Windows applications with native `.exe` icons and independent **On Launch** / **On Exit** presets (`Default Idle`, `Quiet`, `Balanced`, or `Keep Current`).
* **Temperature-Gated Lock-Screen Auto-Quiet (`Win+L`):** Steps down to **Quiet** when Windows is locked *only* if temperatures are cool (`≤ 65°C` CPU and `≤ 58°C` GPU). If locked while still hot after gaming—or if background load heats the laptop to `75°C` CPU / `68°C` GPU while locked—active cooling stays on or wakes immediately, and unlocking rechecks the current app and power source.
* **Optional Temperature-Triggered Preset Auto-Boost (AC Only):** Automatically boosts unlisted heavy apps or games to stock Dell **Performance** or **G-Mode** after sustained high temperatures, then reverts cleanly after hysteresis cool-down—with adaptive 2s/5s sensor polling and zero custom fan curves.
* **Manual profiles:** A manual selection holds through polling, unrelated app events and lock-screen or temperature automation. A change of controlling rule or toggling Pause releases it. The thermal fail-safe and battery limits still apply.
* **Battery settings:** Instant AC reaction selects Battery Idle when unplugged and blocks Performance/G-Mode. The separate battery safeguard keeps that block active even with instant reaction disabled. On AC return, ThermSwitch checks the current rule and manual selection before choosing a profile.
* **Launch Grace, Exit Cooldown & Overlap Protection:** Prevents fan spikes on brief launchers/updaters (`Launch Grace Delay`), smooths quick app restarts (`Exit Cooldown Delay`), and holds the highest active thermal rank while multiple watched apps run.
* **Sleep / Wake Resync & Windows Power Mode Sync:** After sleep or hibernation, ThermSwitch discards old readings and waits for a fresh BIOS profile and power source before reevaluating automation. Wake resync also reapplies the configured idle policy. ThermSwitch can sync Windows 11 Power Mode (`Best Power Efficiency` / `Balanced` / `Best Performance`).
* **BIOS Thermal Fail-Safe:** Blocks `Quiet` mode and restores `Balanced` if CPU reaches `>= 95°C` or GPU reaches `>= 85°C`.

### Windows 11 Native Polish, Focus-Free Overlay & Anytime Hotkeys
* **Native Windows 11 Dark UI:** DWM Mica backdrop, profile-tinted accent glow on the active card, live thermal meter strips, native app icons, and a compact sidebar status footer showing live power state, active BIOS hex, and Temp Auto-Boost / Fail-Safe status.
* **Global Hotkeys Anywhere:** `Alt+G` toggles the overlay, `Alt+1..4` switch thermal presets anytime (even while the overlay is hidden or tucked), and `F9` / `Dell G-Key` (`VK_F17` + `AWCCWmiEvent`) toggles **G-Mode**.
* **Focus-Free (`WS_EX_NOACTIVATE`):** Check temperatures and RPM or switch modes without taking focus. Exclusive fullscreen games such as Sekiro can block Alt+G or hide the overlay. Use Windowed mode in Sekiro.
* **Slim Edge Handle Auto-Tuck:** Automatically collapses to a slim `9px` edge pill in your chosen screen corner after inactivity.
* **Animated 1.5s Focus-Free OSD Capsule & Live Settings Preview:** Glassmorphic profile-colored toast with a draining progress bar whenever presets or G-Mode switch, plus **Preview OSD Toast** and **Toggle Overlay** buttons right inside Settings to test any screen corner live.
* **Live Hotkey Picker & Hardware Key Detector:** Rebind overlay and G-Mode keys live and inspect raw `HOOK` / `ACPI` key events in real time.

### Security Hardening & Diagnostics
* **One-Click BIOS / G-Mode Health Check:** Read-only diagnostic displaying BIOS table mode, active mode register (`0x0B`), supported mode hex codes, discovered `Fans` & `Sensors` IDs, `GetGMode` status, live temps/RPM, Admin elevation, install-path status, and whether the backup is in use.
* **Anti-Spoofing App Lock:** Optional **Exact Executable Path** and **Authenticode Publisher CN** lock per rule.
* **Native installation:**
  * The developer builds the customized C# application locally. Inno Setup installs the precompiled app in `C:\Program Files\ThermSwitch` with standard Program Files permissions.
  * `SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32)` prevents DLL preloading/hijacking.
  * The locally compiled executable is **unsigned**. The installer does not create certificates or add them to Windows trust stores.
  * With backups enabled, valid edits to `%LOCALAPPDATA%\ThermSwitch\apps.json` refresh the checksum. The checksum detects changes but cannot identify the editor. Locked ProgramData configurations enforce existing checksum metadata.
  * An invalid live edit leaves the current rules in place. On startup, ThermSwitch can load a checksum-verified `apps.json.bak` in memory without overwriting the original. Correct the file or restore the backup before saving again.
* **Seamless Elevation:** Manual launches request Administrator access cleanly via UAC (`requireAdministrator`), while Windows login startup runs elevated silently via Task Scheduler (`/RL HIGHEST --tray`).

---

## Requirements

* **Laptop:** **Dell G15 5511** (official support is limited to the 5511's `AWCCWmiMethodFunction` ACPI BIOS; other models are unsupported)
* **OS:** Windows 11 (`x64`)
* **Compiler:** Built-in Windows `.NET Framework 4.x` (`csc.exe`) — already included in Windows 11; zero external downloads or SDKs needed

---

## Installation & Updating

### Build the installer

Use a normal terminal on the development PC with Node.js, the Windows .NET Framework 4.x compiler and Inno Setup 7. Only build inputs you trust. The generated executable runs elevated.

1. In the configurator choose **Windows build → Download Build Package**. Extract the ZIP into the repository root. The folder contains customized C# source, `apps.json`, an optional PowerShell companion and a short guide.
2. From the repository root run

   ```powershell
   node installer/build.mjs .\ThermSwitch-DellG15-5511
   ```

   If Inno Setup is installed elsewhere, pass the full quoted path to `ISCC.exe` as the second argument. Use the output only after both compilers succeed.
3. The standalone installer is `installer\build\ThermSwitch-Setup.exe`. No development tools are needed on the destination laptop.

### One-time migration from the batch installer

**Do not run the legacy batch uninstaller or its Installed Apps entry.** It can kill processes by name, change firmware and certificate stores, and delete the entire application directory. Finish these manual steps before running the new installer.

1. Select Balanced, turn off G-Mode and use **Exit** in the tray. Back up the existing program folder and any ThermSwitch folders under `%LOCALAPPDATA%` and `%ProgramData%`, including rules, hashes, backups and logs. Leave the original data folders in place.
2. In Task Scheduler, check the root task `ThermSwitchG15`. Export it and remove it only if it is your logon task for `C:\Program Files\ThermSwitch\ThermSwitchG15.exe --tray`. Record whether it was enabled.
3. In Registry Editor export the legacy key `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\ThermSwitchG15`. Verify its display name, install location and uninstall command pointing to the old batch file. Remove only this verified legacy key. Leave the parent and any Inno `_is1` entry alone.
4. Move the verified legacy executable, icon and `Uninstall-ThermSwitchG15.bat` out of Program Files to your backup. Remove only the old ThermSwitch shortcut targeting that executable from the common Start Menu. Leave unrelated files and certificates untouched. If ownership is unclear, stop.
5. Install as below with the same account, configuration location and intended startup preference. Verify your rules before discarding backups.

### Install or update

Exit the running instance from its tray menu. Closing the window only hides it. Run the new setup as the same Windows administrator account and choose whether to register elevated tray startup. Open ThermSwitch manually from Start. For later updates, repeat these steps without uninstalling first.

The initial configuration is embedded in the app and seeded on first use only when no configuration, backup or hash files exist. Keep the same configuration location across builds. Changing the ProgramData option selects a different folder and does not migrate existing rules. The startup checkbox controls registration. If Task Manager disabled an existing registration, re-enable it there if desired.

---

## Default Hotkeys

| Shortcut | Action |
| :--- | :--- |
| `F9` / `Dell G-Key` | Toggle **G-Mode** (`0xAB` + optional `SetGMode`) |
| `Alt + G` | Toggle In-Game Overlay / expand from Slim Edge Handle |
| `Alt + 1` | Switch to **Quiet** |
| `Alt + 2` | Switch to **Balanced** |
| `Alt + 3` | Switch to **Performance** |
| `Alt + 4` | Switch to **G-Mode** |

---

## Uninstallation

Select **Balanced**, disable **G-Mode** and choose **Exit** from the tray menu. Then use **Windows Settings → Apps → Installed Apps → ThermSwitch** for the Inno installation. Uninstall removes the installed app, shortcut and recognized startup task. It leaves configuration, backups, diagnostic logs and certificates alone. It does not reset firmware, so the last selected profile may remain active.

---

## FAQ

<details>
<summary><strong>Why do both fans ramp up when the CPU hits ~85°C even if the GPU is cool (~30°C)?</strong></summary>

This is completely normal on the Dell G15 5511. The CPU and GPU share linked copper heatpipes, so Dell's Embedded Controller ramps up both blowers based on the hottest chip to clear heat across the entire thermal assembly faster. ThermSwitch only switches Dell's stock BIOS profiles and never overrides Dell's native fan curves.
</details>

<details>
<summary><strong>Why does Windows SmartScreen warn about ThermSwitch-Setup.exe?</strong></summary>

The locally built application and installer are unsigned. Review the inputs before building. If Windows policy blocks installation, leave security protections enabled.
</details>

<details>
<summary><strong>Do I need to uninstall the old version before updating?</strong></summary>

For Inno installations, exit from the tray and install the new build in place. Earlier batch installations require the manual migration above.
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

Your laptop stays protected by **Dell's stock BIOS/EC thermal hardware curves** — ThermSwitch never overrides fan tables, thermal throttling, or power limits. On tray exit or confirmed Windows session end, ThermSwitch briefly attempts to return a verified active G-Mode to Balanced. A busy provider or Windows shutdown can interrupt this step. If the process is force-killed unexpectedly, the last selected factory profile remains active (with Dell's native EC fan ramps still enforcing safe temperatures) until you reopen ThermSwitch, press the hardware G-Key, or reboot.
</details>

<details>
<summary><strong>How does ThermSwitch handle differences across Dell G15 5511 BIOS versions?</strong></summary>

With automatic detection enabled, startup reads the profile table without a trial write. ThermSwitch checks the current profile before switching and requires successful command status and matching `0x0B` readback. G-Mode allows extra time for readback. Optional `GetGMode` and `SetGMode` methods are skipped when unavailable. The read-only **BIOS / G-Mode Health Check** in Settings shows the table and current readings. A `~` marks a previous reading retained for display only. `--` means unavailable.
</details>

---

## Repository Structure (For Developers)

* **`installer/`:** Inno Setup script, build helper, administrator manifest and icon.
* **`src/` (Web Configurator):** React + TypeScript configurator for the customized build package.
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
