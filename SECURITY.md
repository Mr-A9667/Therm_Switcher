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

- Affected component (Inno Setup script, build helper, native app or web configurator) and version number
- Steps to reproduce the issue (or a minimal proof-of-concept)
- Potential impact and any suggested remediation, if known

### Response Expectations

- **Initial acknowledgment:** Within **72 hours**
- **Status update & triage:** Within **7 days**
- **Disclosure:** Once a fix is verified and released, we will coordinate public disclosure and credit you in the release notes (unless you prefer to remain anonymous).

---

## Security Design & Transparency

Build the installer only from trusted inputs on the development PC. The exported C# source is executable code. Review it and the build helper before compiling. The unsigned Inno package does not authenticate its publisher.

Setup installs into Program Files, uses the application's mutex to require manual exit and optionally registers a highest-privilege interactive logon task. Task changes are separate from file installation. Check Task Scheduler if registration or removal reports a warning. See the [manual migration instructions](README.md#one-time-migration-from-the-batch-installer) for legacy installations.

ThermSwitch is designed to be minimal, auditable, and strictly local:

- **Zero Telemetry & Fully Offline:** Neither the Windows 11 desktop utility nor the web configurator makes outbound network calls, collects analytics, or uses API keys.
- **Local compilation.** The build helper uses the .NET Framework C# compiler and Inno Setup. No compiler runs during installation.
- **Elevation.** Setup requires administrator access for machine-wide installation. The native app retains its administrator manifest for Dell hardware access.
- **Local Configuration Only:** App rules and preferences are stored locally in `apps.json` (Windows utility) or browser `localStorage` (web configurator) and never leave your device.
- **Unsigned executable.** No local signing key or trusted certificate is required.
- **Certificate stores.** The current installer and uninstaller leave existing certificates and trust settings untouched, including any added by older releases. App rules that specify a publisher still require a verified Authenticode signature on the watched application.
- **Removal.** Select Balanced, disable G-Mode and exit from the tray before uninstalling. The Inno uninstaller leaves configuration and logs in place and sends no firmware commands.

---

## Non-Security / Expected Behavior

The following are expected behaviors rather than security vulnerabilities:

- **Windows security prompts.** SmartScreen may warn about unsigned installers. Leave security protections enabled.
- **Dell BIOS / Firmware Behavior:** Firmware-level issues in Dell's BIOS or WMI implementation should be reported directly to Dell Product Security.
