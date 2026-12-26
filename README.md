<div align="center">

  <img src="Screenshots/thermswitch-logo.png" alt="ThermSwitch Logo" width="84" height="84" />

  <h1>ThermSwitch</h1>

  <p><strong>Standalone Dell G15 5511 Thermal Profile Manager for Windows 11</strong></p>

  <p>Native BIOS profiles · Automatic profile switching · Floating overlay · Animated OSD</p>

  <p>
    <a href="https://github.com/Mr-A9667/Therm_Switcher/releases/latest"><img src="https://img.shields.io/github/v/release/Mr-A9667/Therm_Switcher?style=flat-square&color=2563EB&label=Release" alt="Latest Release" /></a>
    <a href="https://github.com/Mr-A9667/Therm_Switcher/releases"><img src="https://img.shields.io/github/downloads/Mr-A9667/Therm_Switcher/total?style=flat-square&color=10B981" alt="Downloads" /></a>
    <img src="https://img.shields.io/badge/Target-Dell%20G15%205511-1E293B?style=flat-square" alt="Target" />
    <img src="https://img.shields.io/badge/OS-Windows%2011%20x64-1E293B?style=flat-square" alt="OS" />
    <img src="https://img.shields.io/badge/Telemetry-None-10B981?style=flat-square" alt="Telemetry" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3B82F6?style=flat-square" alt="License" /></a>
  </p>

  <p>
    <a href="#installation"><strong>Download &amp; Install</strong></a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#key-features">Features</a> ·
    <a href="#default-hotkeys">Hotkeys</a> ·
    <a href="#faq">FAQ</a> ·
    <a href="#security--privacy">Security</a>
  </p>

</div>

---

> [!IMPORTANT]
> **ThermSwitch is developed and tested specifically for the Dell G15 5511 running Windows 11 x64.**
>
> Download the standalone Windows installer from the [Latest Release](https://github.com/Mr-A9667/Therm_Switcher/releases/latest).
>
> Existing users of the older batch-based installer should read the [migration instructions](#upgrading-from-the-legacy-batch-installer) before installing.

## About

ThermSwitch is a lightweight, open-source alternative for managing Dell's native thermal profiles without requiring Alienware Command Center (AWCC).

I originally built ThermSwitch for personal use on my Dell G15 5511 because I wanted a simple utility that could manage thermal profiles automatically, stay out of the way and consume minimal background resources.

ThermSwitch communicates with Dell's existing firmware through its ACPI/WMI interface (`AWCCWmiMethodFunction`). It uses the thermal profiles already provided by Dell and leaves fan-speed management to the firmware.

| Specification | Details |
|:---|:---|
| Supported laptop | Dell G15 5511 |
| Operating system | Windows 11 x64 |
| Tested BIOS | 1.47.0 |
| Application | Native C# / .NET Framework |
| Installer | Inno Setup |
| Observed idle memory | Approximately 16–17 MB |
| Observed idle CPU | 0–0.1% |
| Additional kernel drivers | None |
| AWCC dependency | None |
| Telemetry | None |
| Custom fan curves | None |
| Overclocking | None |

Resource consumption figures are observations from the development laptop and may vary depending on configuration, monitoring activity and open windows.

---

## What's New in v1.6.0

This release focuses on installation simplicity, firmware communication, automation reliability and everyday stability.

### New Windows Installer

- Replaced the previous batch-based installation system with Inno Setup.
- Precompiled standalone Windows application.
- Standard Windows Installed Apps integration.
- Optional automatic elevated startup through Task Scheduler.
- Existing configuration preservation during supported updates.
- Removed automatic self-signed certificate creation and certificate-store modification.
- Removed automatic firmware reset operations from the installer and uninstaller.

### BIOS Communication & Sensor Reliability

- Improved read-only BIOS capability discovery.
- Preserves valid profile identifiers when firmware discovery is interrupted.
- Corrected Performance profile resolution on the Dell G15 5511.
- Serialized profile-switching requests.
- Mandatory firmware status and active-profile readback verification.
- Delayed G-Mode confirmation without repeated control writes.
- Independent sensor validity and freshness tracking.
- Improved recovery from temporary WMI communication failures.
- Periodic detection of external profile changes.
- Prevention of redundant BIOS profile writes.

### Smarter Automation

- Manual profile selections survive routine polling and unrelated application events.
- Improved application launch and exit handling.
- Corrected stale profile restoration after charger reconnection.
- Improved coordination between battery restrictions, lock-screen cooling and temperature automation.
- Independent configurable battery safeguards.
- More reliable synchronization after sleep and hibernation.

### Security & Configuration

- Authenticode signature verification for publisher-restricted application rules.
- Exact publisher identity matching.
- Improved executable path and directory-boundary validation.
- Preservation of malformed application rules without silently weakening their restrictions.
- Improved configuration saving and verified backup recovery.
- UTF-8 configuration size validation.
- Support for valid manual configuration edits in LocalAppData.

### Stability & User Interface

- Fixed a dropdown disposal crash during application-rule management.
- Improved cleanup of Windows handles, WMI subscriptions and UI resources.
- Improved shutdown and session-ending behavior.
- Neutral profile-switching status while awaiting BIOS confirmation.
- Expanded diagnostic logging with profile-switch reasons.
- Improved consistency between requested and confirmed thermal profiles.

---

## Screenshots

<div align="center">

  <table>
    <tr>
      <th>Overview Dashboard</th>
      <th>Application Rules</th>
    </tr>
    <tr>
      <td><img src="Screenshots/overview.png" alt="Overview Dashboard" width="410" /></td>
      <td><img src="Screenshots/app-rules.png" alt="Application Rules" width="410" /></td>
    </tr>
  </table>

  <table>
    <tr>
      <th>Settings &amp; Live Hotkeys</th>
    </tr>
    <tr>
      <td><img src="Screenshots/Settings.png" alt="Settings" width="820" /></td>
    </tr>
  </table>

  <table>
    <tr>
      <th>BIOS / G-Mode Health Check</th>
    </tr>
    <tr>
      <td><img src="Screenshots/health-check.png" alt="Health Check" width="820" /></td>
    </tr>
  </table>

  <table>
    <tr>
      <th>Floating Overlay — Alt+G</th>
    </tr>
    <tr>
      <td><img src="Screenshots/overlay.png" alt="Floating Overlay" width="420" /></td>
    </tr>
  </table>

### Animated Profile OSD

  <table>
    <tr>
      <th>Quiet</th>
      <th>Balanced</th>
    </tr>
    <tr>
      <td><img src="Screenshots/osd-quiet.gif" alt="Quiet OSD" width="284" /></td>
      <td><img src="Screenshots/osd-balanced.gif" alt="Balanced OSD" width="284" /></td>
    </tr>
    <tr>
      <th>Performance</th>
      <th>G-Mode</th>
    </tr>
    <tr>
      <td><img src="Screenshots/osd-performance.gif" alt="Performance OSD" width="284" /></td>
      <td><img src="Screenshots/osd-gmode1.gif" alt="G-Mode OSD" width="284" /></td>
    </tr>
  </table>

</div>

Some screenshots were captured during earlier development builds. Minor visual differences may exist in the current release.

---

## Key Features

### Native Dell Thermal Profiles

Switch between four existing Dell firmware profiles.

| Profile | Shortcut | Observed BIOS identifier |
|:---|:---|:---|
| Quiet | `Alt+1` | `0xA3` |
| Balanced | `Alt+2` | `0xA0` |
| Performance | `Alt+3` | `0xA1` |
| G-Mode | `Alt+4` | `0xAB` |

The identifiers above were observed on the development Dell G15 5511. Firmware capabilities may vary between BIOS revisions.

ThermSwitch verifies profile changes through firmware readback before confirming their activation.

### Automatic Application Rules

- Assign thermal profiles to individual games and applications.
- Add applications using executable browsing or running-process detection.
- Configure independent launch and exit behavior.
- Optional exact directory and verified publisher restrictions.
- Configurable launch grace and exit cooldown.
- Overlap protection for multiple active application rules.
- Automatic restoration based on current conditions.

### Temperature Auto-Boost

Optionally activate Performance or G-Mode when sustained temperatures exceed configured thresholds on AC power.

Default configurable thresholds:

| Parameter | Default |
|:---|:---|
| CPU temperature | 85°C |
| GPU temperature | 75°C |
| Sustained duration | 10 seconds |
| Boost profile | Performance |

Temperature Auto-Boost uses sustained readings, hysteresis and cooldown handling to reduce unnecessary profile switching.

Unavailable or stale temperature readings cannot incorrectly advance cooling timers.

### Software Thermal Safeguard

ThermSwitch includes an independent configurable software safeguard that restricts Quiet mode when reported temperatures reach:

- **CPU:** 95°C
- **GPU:** 85°C

These are ThermSwitch's software thresholds. They do not replace Dell's built-in firmware protections and should not be treated as guaranteed hardware temperature limits.

### Battery & Power Management

- Instant AC connection and disconnection detection.
- Independent battery restrictions for Performance and G-Mode.
- Separate AC and battery idle profiles.
- Automatic reevaluation when AC power returns.
- Optional Windows power-mode synchronization.

### Lock-Screen Auto-Quiet

ThermSwitch can automatically select Quiet when Windows is locked and temperatures are sufficiently low.

| Condition | CPU | GPU |
|:---|:---|:---|
| Eligible for Quiet | ≤65°C | ≤58°C |
| Restore active cooling | ≥75°C | ≥68°C |

Current application activity, manual selections and safety restrictions are considered when selecting a profile.

### Sleep & Resume Handling

- Invalidates previous sensor readings after suspension.
- Allows firmware communication to settle after waking.
- Reads the current BIOS profile and power source.
- Reinitializes application watchers and keyboard hooks.
- Reconciles automation against current system conditions.

### Floating Overlay & Animated OSD

- Live CPU and GPU temperatures.
- Fan RPM monitoring.
- Active thermal profile indication.
- AC and battery status.
- Configurable overlay position.
- Automatic slim-edge handle.
- Animated profile-switch notifications.
- Focus-free native Windows overlay.

### BIOS Health Check

A read-only diagnostic tool displays available information about:

- BIOS thermal table.
- Supported thermal profile identifiers.
- Active firmware profile.
- Detected fan and sensor identifiers.
- G-Mode method availability.
- Administrator privileges.
- Configuration status.

Sensor indicators:

| Display | Meaning |
|:---|:---|
| `52°C` | Current valid reading |
| `~52°C` | Temporarily retained previous reading |
| `--` | Reading unavailable |
| `0 RPM` | Valid stopped-fan reading |

---

## Default Hotkeys

| Shortcut | Action |
|:---|:---|
| `Alt + G` | Toggle floating overlay |
| `Alt + 1` | Quiet |
| `Alt + 2` | Balanced |
| `Alt + 3` | Performance |
| `Alt + 4` | G-Mode |
| `F9` | Default G-Mode toggle |
| `Dell G-Key` | Optional hardware G-Mode binding |

Profile shortcuts work globally without requiring the overlay to be expanded.

By default, both F9 and the Dell hardware G-Key can toggle G-Mode.
The keyboard shortcut can be changed in Settings. Selecting the
Dell G-Key-only binding disables the additional keyboard shortcut.

---

## Installation

### Requirements

- Dell G15 5511.
- Windows 11 x64.
- Administrator privileges.
- Compatible Dell ACPI/WMI firmware interface.

No Node.js, Inno Setup or additional development tools are required to use the precompiled installer.

### Fresh Installation

1. Open the [Latest Release](https://github.com/Mr-A9667/Therm_Switcher/releases/latest).
2. Download `ThermSwitch-v1.6.0-DellG15-5511-Setup.exe`.
3. Run the installer.
4. Approve the administrator prompt after verifying the download.
5. Select automatic startup if desired.
6. Complete installation and launch ThermSwitch from the Start Menu.
7. Run the BIOS Health Check before configuring automation.

Default installation directory:

```text
C:\Program Files\ThermSwitch
```

Default configuration directory:

```text
%LOCALAPPDATA%\ThermSwitch
```

> [!NOTE]
> The application and installer are unsigned. Windows SmartScreen or organizational security policies may restrict execution. Review the source and download only from the official repository. Keep Windows security protections enabled.

### Updating an Inno Setup Installation

1. Select Balanced and disable G-Mode.
2. Exit ThermSwitch using its system tray menu.
3. Run the newer installer using the same Windows account.
4. Retain the existing configuration location.
5. Verify your saved settings and application rules.

A separate uninstall is normally unnecessary for installations using the new Inno Setup system.

### Upgrading from the Legacy Batch Installer

> [!WARNING]
> Older releases used a different installation system. Do not execute the historical batch uninstaller or its associated Installed Apps uninstall action without reviewing its behavior. It can modify firmware settings, remove certificates and delete the application directory.

A one-time manual migration is required.

1. Select Balanced, disable G-Mode and exit ThermSwitch.
2. Back up the existing installation and configuration directories.
3. Export the existing `ThermSwitchG15` scheduled task and remove it only after verifying that it belongs to the historical ThermSwitch installation.
4. Export the following legacy registry key:

   ```text
   HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\ThermSwitchG15
   ```

5. Verify its display name, installation location and uninstall command before removing only that legacy registry key. Do not remove the parent key or an existing Inno Setup `_is1` entry.
6. Move the verified legacy executable, icon and batch uninstaller into your backup.
7. Remove the old ThermSwitch Start Menu shortcut after confirming its target.
8. Leave configuration directories and existing certificates untouched.
9. Install the new version using the same Windows account and configuration location.

If you cannot establish ownership of an existing file, scheduled task or registry entry, stop before removing it.

---

## Configuration & Recovery

ThermSwitch stores application rules and configuration separately from its executable.

Default configuration files include:

| File | Purpose |
|:---|:---|
| `apps.json` | Application rules and preferences |
| `apps.json.sha256` | Configuration checksum |
| `apps.json.bak` | Previous configuration backup |
| `apps.json.bak.sha256` | Backup checksum |
| `thermswitch.log` | Diagnostic and profile-switch history |

With configuration backups enabled:

- Valid LocalAppData configuration edits are accepted.
- Integrity metadata can be refreshed after valid edits.
- Malformed live edits preserve the running configuration.
- Verified backups can be used during startup recovery.
- Damaged original files are preserved for manual correction.

The optional locked ProgramData configuration uses stricter integrity checks.

Configuration files are limited to 128 KiB of encoded UTF-8 data.

---

## Security & Privacy

ThermSwitch uses standard Windows interfaces and Dell's existing firmware methods.

- No additional kernel drivers.
- No WinRing0 dependency.
- No direct embedded-controller register writes.
- No custom fan curves.
- No overclocking or undervolting.
- No game-memory access or process injection.
- No telemetry or analytics in the native application.
- No automatic certificate creation or trust-store enrollment.
- No background updater.
- Optional Authenticode publisher verification for application rules.

The application requires administrator privileges for firmware access.

ThermSwitch does not guarantee compatibility with every third-party anti-cheat system.

See [SECURITY.md](SECURITY.md) for additional information.

---

## Testing & Validation

The updated native application was developed and practically tested on:

| Component | Development system |
|:---|:---|
| Laptop | Dell G15 5511 |
| Processor | Intel Core i5-11260H |
| Graphics | NVIDIA GeForce RTX 3050 |
| Memory | 16 GB |
| Operating system | Windows 11 |
| BIOS | 1.47.0 |

Development verification included:

- 66 passing automated regression tests before final release preparation.
- Native C# compilation.
- TypeScript validation.
- Production configurator build.
- Inno Setup compilation.
- Real BIOS profile switching.
- Automatic startup following Windows restart.
- Application-based profile switching and restoration.
- Battery connection and disconnection.
- Sleep and resume behavior.
- G-Key, overlay and OSD functionality.
- More than five days of consistent personal usage.

Testing on a single machine cannot guarantee identical behavior across every firmware revision or hardware configuration.

---

## FAQ

<details>
<summary><strong>Do I need Alienware Command Center?</strong></summary>

No. ThermSwitch communicates with Dell's existing firmware interface without requiring AWCC to be installed.

Avoid running multiple thermal-management applications simultaneously, as they may issue conflicting profile requests.

</details>

<details>
<summary><strong>Why do temperatures differ from HWiNFO or GPU-Z?</strong></summary>

ThermSwitch reads temperature values exposed through Dell's firmware WMI interface.

Other monitoring applications may read different sensors, including direct CPU or GPU die measurements, at different sampling intervals.

Brief temperature spikes and small differences between readings are therefore possible.

</details>

<details>
<summary><strong>Does ThermSwitch support the Dell G5 SE or other Dell laptops?</strong></summary>

ThermSwitch is developed specifically for the Dell G15 5511.

A community member tested an earlier release on a Dell G5 SE 5505 and reported working Balanced and Performance switching, temperature monitoring and fan RPM readings.

However, Quiet mode was unavailable and G-Mode did not produce the expected fan response.

This is an individual compatibility report. ThermSwitch does not officially support other laptop models.

</details>

<details>
<summary><strong>Why does the overlay not appear in certain games?</strong></summary>

Some exclusive-fullscreen games can prevent external Windows overlays from appearing or intercept global keyboard shortcuts.

During testing, Sekiro exhibited this behavior in fullscreen mode. Switching to windowed mode restored overlay functionality.

Try windowed or borderless-windowed mode where available.

ThermSwitch does not inject an overlay into game processes.

</details>

<details>
<summary><strong>Why does Windows SmartScreen display a warning?</strong></summary>

ThermSwitch is an independently developed, unsigned application.

The installation system no longer automatically creates or installs self-signed certificates.

Download from the official repository, verify the supplied checksum and review the source before installing if concerned.

</details>

<details>
<summary><strong>What happens if ThermSwitch crashes?</strong></summary>

Dell's firmware continues managing the laptop's fans and built-in thermal protections.

The last selected thermal profile may remain active after an unexpected termination. ThermSwitch cannot guarantee profile restoration if Windows or the firmware becomes unresponsive.

</details>

<details>
<summary><strong>Does ThermSwitch modify my BIOS?</strong></summary>

ThermSwitch requests existing Dell thermal profiles through firmware-supported WMI methods.

It does not flash BIOS firmware, install custom firmware or implement custom fan-speed curves.

</details>

<details>
<summary><strong>Can I use the PowerShell companion instead?</strong></summary>

The optional PowerShell companion remains available through the configurator.

The native application is recommended for normal use. On certain firmware implementations without the optional SetGMode method, the PowerShell companion may fail to exit G-Mode correctly.

</details>

---

## Uninstallation

1. Select Balanced.
2. Disable G-Mode.
3. Exit ThermSwitch from the system tray.
4. Open Windows Settings → Apps → Installed Apps.
5. Locate ThermSwitch and select Uninstall.

The Inno Setup uninstaller removes the installed application and recognized Windows integrations.

Configuration files, backups, diagnostic logs and existing certificates are preserved.

The uninstaller does not automatically reset firmware profiles.

---

## Building from Source

### Development requirements

- Node.js and npm.
- Windows .NET Framework 4.x C# compiler.
- Inno Setup 7.
- Windows 11 x64.

### Start the configurator

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the local address displayed by Vite.

### Build a customized installer

1. Configure application rules and settings.
2. Select **Windows build → Download Build Package**.
3. Extract the downloaded ZIP into the repository root.
4. Run:

```powershell
node installer/build.mjs .\ThermSwitch-DellG15-5511
```

The generated installer will be available in:

```text
installer\build\ThermSwitch-Setup.exe
```

The build package embeds your selected application rules and preferences. Review them before distributing a customized installer.

### Verification

```powershell
npx.cmd tsx --test src/utils/*.test.ts
npm.cmd run lint
npm.cmd run build
```

---

## Security & Community

- [Report a Bug](https://github.com/Mr-A9667/Therm_Switcher/issues)
- [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)

Community testing reports are welcome, particularly when accompanied by BIOS versions, Health Check results and reproducible steps.

---

## Disclaimer

ThermSwitch is an independent personal project and is not affiliated with or endorsed by Dell Technologies or Alienware.

Firmware behavior may vary across BIOS revisions. Use the application at your own discretion.

---

## License

MIT License — see [LICENSE](LICENSE) for details.
