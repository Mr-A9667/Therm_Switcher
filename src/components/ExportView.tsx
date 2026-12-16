import { useMemo, useState } from 'react';
import { Check, Copy, Download, FolderArchive } from 'lucide-react';
import {
  AppConfig,
  DELL_G15_5511_HARDWARE,
  FAILSAFE_CPU_TEMP_C,
  FAILSAFE_GPU_TEMP_C,
  OVERLAY_CORNER_OPTIONS,
  PRESET_CATALOG,
} from '../types';
import { checkInitialConfig } from '../utils/installer/package';
import { estimateFootprint } from '../utils/presetEngine';
import {
  generateAllArtifacts,
  generateAppsJsonConfig,
  GeneratedArtifact,
  generatePackageZipBytes,
  PACKAGE_FOLDER_NAME,
  PACKAGE_ZIP_FILENAME,
} from '../utils/scriptGenerator';

interface ExportViewProps {
  config: AppConfig;
  onAcknowledge: () => void;
}

const unsignedPolicy = 'The installer compiles an unsigned executable locally. It does not create or trust certificates. Windows or your organization may block unsigned apps. Do not disable security protections.';

export function ExportView({ config, onAcknowledge }: ExportViewProps) {
  if (config.settings.signInstalledBinary) {
    return (
      <section className="space-y-3 rounded-lg border border-[#334155] bg-[#121826] p-6">
        <h2 className="font-semibold text-[#F8FAFC]">Installer signing has changed</h2>
        <p className="text-sm text-[#CBD5E1]">
          Your saved settings requested signing. ThermSwitch has discontinued automatic self-signing.
          Existing certificates will stay on your machine.
        </p>
        <p className="text-sm text-[#CBD5E1]">{unsignedPolicy}</p>
        <button type="button" onClick={onAcknowledge}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500">
          I understand. Continue with unsigned installation
        </button>
      </section>
    );
  }
  try {
    checkInitialConfig(generateAppsJsonConfig(config));
  } catch (error) {
    return <p role="alert" className="p-6 text-amber-300">{(error as Error).message}</p>;
  }
  return <PackageExport config={config} />;
}

function PackageExport({ config }: { config: AppConfig }) {
  const artifacts = useMemo(() => generateAllArtifacts(config), [config]);
  const [selectedId, setSelectedId] = useState<GeneratedArtifact['id']>('install-bat');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeArtifact =
    artifacts.find((item) => item.id === selectedId) ?? artifacts[0];
  const activeRuleCount = config.rules.filter((r) => r.enabled).length;
  const footprint = estimateFootprint(config.settings);
  const cornerLabel =
    OVERLAY_CORNER_OPTIONS.find((c) => c.id === config.settings.overlayCorner)?.label ??
    config.settings.overlayCorner;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeArtifact.content);
      setCopiedId(activeArtifact.id);
      setTimeout(() => setCopiedId((curr) => (curr === activeArtifact.id ? null : curr)), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = activeArtifact.content;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedId(activeArtifact.id);
      setTimeout(() => setCopiedId((curr) => (curr === activeArtifact.id ? null : curr)), 2000);
    }
  };

  const handleDownloadPackageZip = () => {
    const zipBytes = generatePackageZipBytes(config);
    const blob = new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = PACKAGE_ZIP_FILENAME;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSingleFile = (artifact: GeneratedArtifact) => {
    const windowsText = artifact.content.replace(/\r?\n/g, '\r\n');
    const blob = new Blob([windowsText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = artifact.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const lineCount = activeArtifact.content.split('\n').length;

  return (
    <div className="space-y-6">
      {/* One-Folder Windows 11 Installer Package */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826] p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              All-in-One Windows 11 Installer Folder for {DELL_G15_5511_HARDWARE.model}
            </h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Packages every file together inside one clean folder (<span className="font-mono text-xs text-[#CBD5E1]">{PACKAGE_FOLDER_NAME}\</span>). Extract once and double-click <span className="font-mono text-xs text-[#CBD5E1]">Install-ThermSwitchG15.bat</span> to install the DPI-scaled dark Windows 11 desktop app (fullscreen-ready, Browse <span className="font-mono text-xs text-[#CBD5E1]">.exe</span> + installed app picker, live hotkey picker, direct <span className="font-mono text-xs text-[#CBD5E1]">{config.settings.gModeKeyBinding === 'Dell-GKey' ? 'Dell G-Key' : config.settings.gModeKeyBinding}</span> G-Mode, and slim edge-tuck overlay).
            </p>
            <p className="mt-2 text-sm text-[#CBD5E1]">{unsignedPolicy}</p>
            <p className="mt-2 text-sm text-[#CBD5E1]">
              Installation uses the embedded package only. Editing adjacent files has no effect.
              Change rules here and export again to update the initial configuration.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] tabular-nums">
              <span>{activeRuleCount} watched apps</span>
              <span aria-hidden="true">·</span>
              <span>Overlay: {config.settings.overlayHotkey}</span>
              <span aria-hidden="true">·</span>
              <span>G-Mode: {config.settings.gModeKeyBinding === 'Dell-GKey' ? 'Dell ACPI G-Key' : `${config.settings.gModeKeyBinding} + ACPI`}</span>
              <span aria-hidden="true">·</span>
              <span>Unsigned · ACL Locked</span>
              <span aria-hidden="true">·</span>
              <span>
                Unplug → {PRESET_CATALOG[config.settings.batteryFallbackPreset].label}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Battery Idle: {PRESET_CATALOG[config.settings.batteryIdlePreset].label}
              </span>
              {config.settings.tempAutoBoostEnabled && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Temp Boost: {config.settings.tempAutoBoostCpuC}°C/{config.settings.tempAutoBoostGpuC}°C → {PRESET_CATALOG[config.settings.tempAutoBoostPreset].label}
                  </span>
                </>
              )}
              {config.settings.launchGraceDelaySeconds > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Launch Grace: {config.settings.launchGraceDelaySeconds}s</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                Corner: {cornerLabel.split(' (')[0]} · {config.settings.overlayAutoTuckSeconds > 0 ? `Tucks ${config.settings.overlayAutoTuckSeconds}s` : 'Stay open'}
              </span>
              {config.settings.biosFailSafeGuard && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Fail-Safe: {FAILSAFE_CPU_TEMP_C}°C / {FAILSAFE_GPU_TEMP_C}°C</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{footprint.estimatedRamMb} RAM</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="download-package-zip"
              onClick={handleDownloadPackageZip}
              className="inline-flex items-center gap-2 rounded-md bg-[#2563EB] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              <FolderArchive className="h-4 w-4" />
              Download Package (.zip)
            </button>
          </div>
        </div>
      </section>

      {/* Packaged Folder Contents Inspector */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826]">
        <div className="flex flex-col gap-3 border-b border-[#1F2937] px-6 py-4 2xl:flex-row 2xl:items-center 2xl:justify-between">
          <div
            role="tablist"
            aria-label="Files included in the Windows 11 package folder"
            className="flex max-w-full items-center gap-1 overflow-x-auto rounded-md border border-[#1F2937] bg-[#0B0F17] p-0.5"
          >
            {artifacts.map((artifact) => {
              const isSelected = artifact.id === activeArtifact.id;
              return (
                <button
                  key={artifact.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedId(artifact.id)}
                  className={`rounded px-2.5 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-[#1E293B] text-[#F8FAFC]'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {artifact.filename}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-xs text-[#64748B] tabular-nums">
              {lineCount} lines
            </span>
            <button
              type="button"
              onClick={() => handleDownloadSingleFile(activeArtifact)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#334155] bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              File Only
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#334155] bg-[#161E2E] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white whitespace-nowrap shrink-0"
            >
              {copiedId === activeArtifact.id ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Code
                </>
              )}
            </button>
          </div>
        </div>

        <div className="border-b border-[#1F2937] bg-[#0F1522] px-6 py-3 text-xs text-[#94A3B8]">
          <span className="font-medium text-[#F1F5F9]">{PACKAGE_FOLDER_NAME}\{activeArtifact.filename}</span>
          <span aria-hidden="true" className="mx-2 text-[#334155]">·</span>
          <span>{activeArtifact.summary}</span>
        </div>

        <div className="max-h-[460px] overflow-auto bg-[#080B12] p-5 text-[#E2E8F0]">
          <pre
            data-testid="generated-code-preview"
            className="font-mono text-xs leading-relaxed"
          >
            <code>{activeArtifact.content}</code>
          </pre>
        </div>
      </section>

      {/* Concise 3-step Windows 11 Native Install */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826] p-6">
        <h3 className="text-sm font-semibold text-[#F8FAFC]">
          Install Natively on Your Windows 11 Dell G15 5511
        </h3>
        <ol className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-3">
          <li>
            <p className="text-sm font-semibold text-[#F1F5F9]">01. Download &amp; Extract One Folder</p>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Click <span className="font-mono text-xs text-[#E2E8F0]">Download Package (.zip)</span> and extract <span className="font-mono text-xs text-[#E2E8F0]">{PACKAGE_FOLDER_NAME}</span>. All installer, source, config, and uninstaller files are packaged neatly in one folder.
            </p>
          </li>
          <li>
            <p className="text-sm font-semibold text-[#F1F5F9]">02. Double-Click Install-ThermSwitchG15.bat</p>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Open the extracted folder, double-click <span className="font-mono text-xs text-[#E2E8F0]">Install-ThermSwitchG15.bat</span>, and click <strong className="font-medium text-[#E2E8F0]">Yes</strong> on UAC. It compiles natively into <span className="font-mono text-xs text-[#E2E8F0]">Program Files\ThermSwitch</span> and keeps your existing rules.
            </p>
          </li>
          <li>
            <p className="text-sm font-semibold text-[#F1F5F9]">03. Use Overlay, F9 G-Mode &amp; App Rules</p>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Press <span className="font-mono text-xs text-[#E2E8F0]">{config.settings.overlayHotkey}</span> for the edge-tuck overlay (rebind anytime in Settings), press <span className="font-mono text-xs text-[#E2E8F0]">{config.settings.gModeKeyBinding === 'Dell-GKey' ? 'Dell G-Key' : config.settings.gModeKeyBinding}</span> directly for G-Mode, or add any app via Browse <span className="font-mono text-xs text-[#E2E8F0]">.exe</span>.
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}
