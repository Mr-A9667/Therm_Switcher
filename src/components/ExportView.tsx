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
import { estimateFootprint } from '../utils/presetEngine';
import {
  checkInitialConfig,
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

const unsignedPolicy = 'The local build produces an unsigned app and installer. It does not create or trust certificates. Windows or your organization may block unsigned apps. Do not disable security protections.';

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
  const [selectedId, setSelectedId] = useState<GeneratedArtifact['id']>('csharp');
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
      {/* Windows build inputs */}
      <section className="rounded-lg border border-[#1F2937] bg-[#121826] p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Windows 11 build package for {DELL_G15_5511_HARDWARE.model}
            </h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Export customized C# source, apps.json, the optional PowerShell companion and build instructions.
            </p>
            <p className="mt-2 text-sm text-[#CBD5E1]">{unsignedPolicy}</p>
            <p className="mt-2 text-sm text-[#CBD5E1]">
              Build the installer from the repository using Node.js and Inno Setup 7. Existing rules take priority over new defaults.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] tabular-nums">
              <span>{activeRuleCount} watched apps</span>
              <span aria-hidden="true">·</span>
              <span>Overlay: {config.settings.overlayHotkey}</span>
              <span aria-hidden="true">·</span>
              <span>G-Mode: {config.settings.gModeKeyBinding === 'Dell-GKey' ? 'Dell ACPI G-Key' : `${config.settings.gModeKeyBinding} + ACPI`}</span>
              <span aria-hidden="true">·</span>
              <span>Unsigned · Local build</span>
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
              Download Build Package (.zip)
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
          Build and install ThermSwitch
        </h3>
        <ol className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-3">
          <li>
            <p className="text-sm font-semibold text-[#F1F5F9]">01. Download &amp; Extract One Folder</p>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Extract <span className="font-mono text-xs text-[#E2E8F0]">{PACKAGE_FOLDER_NAME}</span> into the repository root.
            </p>
          </li>
          <li>
            <p className="text-sm font-semibold text-[#F1F5F9]">02. Build from the repository root</p>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Run <code>node installer/build.mjs {PACKAGE_FOLDER_NAME}</code> in a normal terminal.
            </p>
          </li>
          <li>
            <p className="text-sm font-semibold text-[#F1F5F9]">03. Exit the tray app and install</p>
            <p className="mt-1 text-sm text-[#94A3B8]">
              For legacy installs, follow the README migration first. Run <code>installer/build/ThermSwitch-Setup.exe</code>, then open ThermSwitch from Start.
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}
