# Contributing to ThermSwitch

Thank you for your interest in contributing to **ThermSwitch**! Whether you're reporting a bug, suggesting a thermal automation improvement, or submitting a pull request, your help is appreciated.

By participating in this project, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md).

---

## Core Design Principles

Before making changes, keep these core rules in mind so every contribution fits the project:

- **100% Standalone & Zero Telemetry:** No outbound network calls, analytics, accounts, API keys, or OEM/AWCC service dependencies.
- **Safe Hardware Scope:** Only use standard Dell BIOS WMI thermal switching and Windows power plans — no unsigned kernel drivers, voltage/clock overclocking, or refresh-rate switching.
- **C# 5.0 Compatibility for Windows Output:** The Windows desktop utility (`ThermSwitchG15.cs`) is compiled locally on users' machines with Windows' built-in `.NET Framework 4.x` compiler (`csc.exe`). Avoid C# 6+ syntax (such as string interpolation `$""`, null-conditional `?.`, expression-bodied members `=>`, or `nameof(...)`) inside generated C# source.
- **Clean In-Place Updates:** Never overwrite an existing user's `apps.json` during an installer update.

---

## Ways to Contribute

- **Report a Bug:** Open a [Bug Report](https://github.com/Mr-A9667/Therm_Switcher/issues/new?template=bug_report.yml) with your ThermSwitch version, Dell G15 model/BIOS version, and steps to reproduce.
- **Suggest a Feature:** Open a [Feature Request](https://github.com/Mr-A9667/Therm_Switcher/issues/new?template=feature_request.yml) explaining the use case.
- **Report a Security Issue:** Please do **not** open a public issue — follow [SECURITY.md](SECURITY.md) to report it privately.
- **Submit Code or Documentation Improvements:** Fork the repository and open a Pull Request.

---

## Local Development Setup

### Prerequisites

- **Node.js 20+** (or **Bun**)
- **Windows 11** (optional — only needed when testing the generated `.bat` installer and compiled `ThermSwitchG15.exe` on hardware)

### Install & Run

```bash
# 1. Fork and clone the repository
git clone https://github.com/<your-username>/Therm_Switcher.git
cd Therm_Switcher

# 2. Install dependencies
npm install
# (or: bun install)

# 3. Start the web configurator locally
npm run dev
```

### Verify Before Opening a Pull Request

Run all three checks locally and make sure everything passes cleanly:

```bash
# Run unit tests (preset engine, hotkeys, ZIP builder, script & C# syntax checks)
npx tsx --test src/utils/*.test.ts

# TypeScript type-check
npm run lint

# Production build
npm run build
```

If you modified the generated Windows utility (`src/utils/scriptGenerator.ts`), also export the ZIP package from the web configurator and test `Install-ThermSwitchG15.bat` on Windows 11 to verify compilation with `csc.exe`, tray/OSD behavior, and clean removal via `Uninstall-ThermSwitchG15.bat`.

---

## Project Structure

```text
src/
  App.tsx                  # Main web configurator shell & view navigation
  types.ts                 # Shared thermal profile, rule, and settings types
  components/              # Overview, App Rules, Settings, Export, and Overlay UI
  utils/
    presetEngine.ts        # Thermal automation rules, fail-safe, auto-boost, lock-screen logic
    hotkeyParser.ts        # Global hotkey validation and Win32 VK mapping
    scriptGenerator.ts     # Generates ThermSwitchG15.cs, Install/Uninstall .bat, and scripts
    zipBuilder.ts          # Browser-side PKZIP package builder
    *.test.ts              # Unit test suites (run via tsx --test)
```

---

## Pull Request Guidelines

1. Create a focused branch from `main` (e.g., `fix/osd-animation` or `feat/custom-battery-rule`).
2. Keep PRs scoped to a single fix or feature.
3. Add or update unit tests in `src/utils/*.test.ts` when changing automation rules, hotkey parsing, or generated scripts.
4. Confirm `npx tsx --test src/utils/*.test.ts`, `npm run lint`, and `npm run build` all pass.
5. In your PR description, clearly explain **what** changed, **why**, and **how** you tested it (including screenshots/GIFs for UI or OSD changes).
