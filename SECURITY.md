# Security Policy

## Supported Versions

Security fixes and updates are provided for the latest release line of **ThermSwitch**:

| Version | Supported |
| ------- | --------- |
| `1.5.x` | :white_check_mark: Supported |
| `< 1.5.0` | :x: Not supported — please update to the latest release |

---

## Reporting a Vulnerability

If you discover a security issue in ThermSwitch (such as privilege escalation, unsafe file handling in the installer/uninstaller, script injection, or a vulnerability in the web configurator), **please do not open a public GitHub issue**.

Instead, report it privately using either option:

1. **GitHub Private Vulnerability Reporting (Preferred):** Use the **Security → Advisories → Report a vulnerability** button on the [Therm_Switcher repository](https://github.com/Mr-A9667/Therm_Switcher/security/advisories/new).
2. **Email:** Send details to **mra9667@gmail.com** with the subject line `[Security] ThermSwitch — <short summary>`.

### What to Include

- Affected component (`Install-ThermSwitchG15.bat`, `ThermSwitchG15.cs`, `Uninstall-ThermSwitchG15.bat`, or the web configurator) and version number
- Steps to reproduce the issue (or a minimal proof-of-concept)
- Potential impact and any suggested remediation, if known

### Response Expectations

- **Initial acknowledgment:** Within **72 hours**
- **Status update & triage:** Within **7 days**
- **Disclosure:** Once a fix is verified and released, we will coordinate public disclosure and credit you in the release notes (unless you prefer to remain anonymous).

---

## Security Design & Transparency

ThermSwitch is designed to be minimal, auditable, and strictly local:

- **Zero Telemetry & Fully Offline:** Neither the Windows 11 desktop utility nor the web configurator makes outbound network calls, collects analytics, or uses API keys.
- **Inspectable Source & Local Compilation:** The release installer embeds plain-text C# source (`ThermSwitchG15.cs`) and compiles `ThermSwitchG15.exe` locally on your machine using Windows' built-in `.NET Framework 4.x` compiler (`csc.exe`). You can inspect every line of the installer and generated source before running it.
- **Least-Scope Elevation:** Administrator privileges are required only to invoke Dell's local BIOS WMI thermal interface (`root\WMI` / `AWCCWmiMethodFunction`), read local temperature/power metrics, and register the optional Windows Task Scheduler logon task.
- **Local Configuration Only:** App rules and preferences are stored locally in `apps.json` (Windows utility) or browser `localStorage` (web configurator) and never leave your device.
- **Local Tamper Hardening (Not a Third-Party Audit):** Installing into ACL-locked `C:\Program Files\ThermSwitch` and signing locally (`CN=ThermSwitch Local Code Signing`) helps protect the compiled binary from unprivileged on-disk tampering, while `apps.json.sha256` / `.bak` guards config integrity. These measures are **not** a substitute for a commercial EV certificate or an independent security audit; trust rests on inspecting the un-obfuscated source before compiling locally.
- **Clean Removal:** Running `Uninstall-ThermSwitchG15.bat` stops the utility, removes the scheduled startup task, and cleans up installed program files.

---

## Non-Security / Expected Behavior

The following are expected behaviors rather than security vulnerabilities:

- **Windows SmartScreen / Antivirus Heuristic Prompts:** Because ThermSwitch is a free, open-source project distributed without a commercial code-signing certificate, Windows Defender SmartScreen may show an "Unknown publisher" warning when launching the `.bat` installer. Always verify you downloaded the ZIP from the official [GitHub Releases](https://github.com/Mr-A9667/Therm_Switcher/releases) page.
- **Dell BIOS / Firmware Behavior:** Firmware-level issues in Dell's BIOS or WMI implementation should be reported directly to Dell Product Security.
