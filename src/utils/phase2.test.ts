import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../types';
import { generateCSharpTrayApp } from './scriptGenerator';

// Compile only the generated automation, sensor, BIOS and request logic. No System.Management,
// Forms, app entry point or real timers are linked into this executable.
function harness() {
  const cs = generateCSharpTrayApp({ settings: DEFAULT_SETTINGS, rules: [] });
  function part(start: string, end: string) {
    const i = cs.indexOf(start), j = cs.indexOf(end, i + 1);
    assert.ok(i >= 0 && j > i, start);
    return cs.slice(i, j);
  }
  assert.match(cs, /LoadExternalConfig\(false\);[\s\S]*?RunStartupBiosSelfCheck\(\);[\s\S]*?EvaluateProcesses\(\);/);
  assert.ok(cs.includes('if (evaluateRules) RecheckSettings(previousIdle, previousGuard);'));
  const apply = part('private bool ApplyPreset(string preset, bool forceBiosWrite, bool showOsdIfHidden, Action', 'private void UpdateTrayMenuChecks')
    .replace('ThreadPool.QueueUserWorkItem', 'jobs.Enqueue')
    .replace(/UpdateTrayMenuChecks\(\);[\s\S]*?return;\s*}/, 'return; }')
    .replace(/AppendDiagLog\("BIOS switch ->[\s\S]*?UpdateTrayTooltip\(\);/, '');
  return `
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using Bios = DellBiosAcpi;
${part('struct SensorSample', 'static class WindowsPowerOverlay')}
class ManagementObject {}
${part('static class DellBiosAcpi', 'private static ManagementObject _cachedWmiObj')}
    private static bool _lastInvokeTransportFault;
    static ManagementObject GetOrOpenWmiObjectLocked(bool force) { return new ManagementObject(); }
    public static Func<string,uint,int> Invoke;
    private static bool InvokeAllowlistedRaw(ManagementObject obj, string methodName, uint arg, out uint result)
    {
        int value = Invoke(methodName, arg);
        if (value == -3 && methodName == "GetGMode") _getGModeSupport = 0;
        if (value == -3 && methodName == "SetGMode") _setGModeSupport = 0;
        _lastInvokeTransportFault = value == -2;
        result = unchecked((uint)value);
        return value >= 0;
    }
    public static Action<int> Delay = ms => {};
${part('private static bool InvokeQueryUint', 'private static string FormatHexList').replaceAll('Thread.Sleep(', 'Delay(')}
${part('private static SensorSample QueryThermalInfo', 'sealed class DarkGameOverlay')}
enum PowerLineStatus { Online, Offline, Unknown }
class FakeTimer {
    public bool Enabled;
    public int Interval, Starts;
    public void Start() { Enabled = true; Starts++; }
    public void Stop() { Enabled = false; }
}
class AppRuleConfig {
    public string Executable = "game.exe", LaunchPreset = "performance", ExitPreset = "default";
    public string MatchPath, ExpectedPublisher;
    public bool RequireExactPath;
}
class Driver {
    ${part('private const int CpuFailSafeC', 'private string _overlayHotkey')}
    ${part('private string _manualPreset', 'private static readonly string[] QuickPresetOrder')}
    ${part('private readonly Dictionary<string, uint> _dellThermalCodes', 'private List<AppRuleConfig> _watchedRules')}
    ${part('private static readonly Dictionary<string, int> PresetRank', 'private static readonly Dictionary<string, string> PresetLabels')}
    ${part('private string _exitChoice;', 'private long _lastGModeToggleTick')}
    bool _paused, _isShuttingDown;
    string _activePreset = "balanced", _lastBiosError;
    FakeTimer _launchGraceTimer = new FakeTimer(), _cooldownTimer = new FakeTimer();
    AppRuleConfig winner;
    AppRuleConfig FindWinningRule() { return winner; }
    void RefreshSensors() {}
    long _lastGModeToggleTick;
    bool _showGModeOsdToast;
    class Toast { public void ShowToast(string title,string detail,bool g) {} }
    Toast _osdToast = new Toast();
    ${part('private void ToggleHardwareGModeKey()', 'private void ToggleOverlay()').replace('Environment.TickCount & Int32.MaxValue', '_lastGModeToggleTick + 1000')}
    Queue<WaitCallback> jobs = new Queue<WaitCallback>();
    void Run() { jobs.Dequeue()(null); }
    void BeginInvokeSafe(Action action) { action(); }
    void UpdateSensorPollingCadence() {}
    void PushLiveUiUpdate() {}
    ${part('private void RunStartupBiosSelfCheck()', 'private void PopulateRunningAppsMenu')}
    ${part('private void ResetTempAutoBoostState()', 'private void UpdateSensorPollingCadence')}
    ${part('private void EvaluateTempAutoBoostOnSensors', 'private AppRuleConfig FindWinningRule()')}
    ${part('private static bool SameRule(', 'private void AppendDiagLog(')}
    ${part('public void SelectPresetFromUi(string preset, bool', 'public void TogglePauseFromUi()')}
    ${part('private bool UpdateLockQuiet', 'private void HandlePowerLineChange()')}
    ${part('private void UpdatePowerSource', '// ALWAYS posts asynchronously')}
    ${apply}
    static void Check(bool ok, string why) { if (!ok) throw new Exception(why); }
    void Sensors() {
        var args = new List<uint>();
        var values = new Queue<int>(new [] { 90, 0, 0, -2, 3000, -1, 5000, 65535, 0, 0, 151, 0, 0 });
        Bios.Invoke = (name,arg) => { args.Add(arg); return values.Dequeue(); };
        var first = Bios.ReadSensors();
        Check(String.Join(",",args) == "260,1540,12805,13061,13061", "sensor addressing or retry");
        Check(first.CpuTempC == 90 && first.Gpu.Display(false) == "Sleep" &&
              first.CpuFan.Current == 0 && first.VideoFan.Current == 3000, "sleep or RPM");
        var fault = Bios.ReadSensors();
        fault.RetainDisplay(first);
        Check(fault.CpuTempC == -1 && fault.Cpu.Display(false).StartsWith("~90") &&
              fault.GpuTempC == -1 && fault.CpuFan.Current == -1, "invalid sample");
        var bad = Bios.ReadSensors();
        Check(bad.CpuTempC == -1 && bad.GpuTempC == -1, "out of range");
        var old = new SensorSample(40, Stopwatch.GetTimestamp() - 9 * Stopwatch.Frequency);
        Check(old.Current == -1 && old.Display(false).StartsWith("--"), "expiry");
        int calls = 0;
        Bios.Invoke = (name,arg) => { calls++; return -2; };
        Bios.ReadSensors();
        Check(calls == 2, "transport failure retry bound");
    }
    void Cooling() {
        _tempAutoBoostEnabled = _tempAutoBoostActive = true;
        _activePreset = _tempAutoBoostPreset = "performance";
        long now = Stopwatch.GetTimestamp();
        var sample = new ThermalSensors { Cpu = new SensorSample(35,now), Gpu = new SensorSample(0,now) };
        EvaluateTempAutoBoostOnSensors(sample);
        Check(_tempCoolSince != 0, "valid sleep");
        _tempCoolSince -= (TempBoostCooldownSeconds + 1) * Stopwatch.Frequency;
        sample.Cpu = new SensorSample();
        EvaluateTempAutoBoostOnSensors(sample);
        Check(_tempCoolSince == 0 && _tempAutoBoostActive && jobs.Count == 0, "missing CPU caused cooling");
        sample.Cpu = new SensorSample(35,now);
        sample.Gpu = new SensorSample(30,now - 10 * Stopwatch.Frequency);
        Check(!sample.BothCool(55,55), "stale GPU");
        _tempAutoBoostActive = false;
        _activePreset = "balanced";
        sample.Cpu = new SensorSample(105,now);
        EvaluateTempAutoBoostOnSensors(sample);
        Check(_tempHotSince != 0, "valid hot CPU ignored");
    }
    void Probe() {
        int[] table = { 0x33,0x32,0x106,0x101,0x1A4,0xA0,0xA1,0xA2,0xA3,0 };
        int count = 0;
        Bios.Invoke = (method,arg) => {
            Check(method == "Thermal_Information" && (arg & 255) == 3, "unexpected probe");
            count++; return table[arg >> 8];
        };
        _autoDetectBiosTable = true;
        RunStartupBiosSelfCheck();
        RunStartupBiosSelfCheck();
        Check(count == table.Length && _dellThermalCodes["performance"] == 0xA1 &&
              Bios.CpuFanId == 0x32 && Bios.CpuTempSensorId == 1 && Bios.DiscoveredSensorIds.Contains(6), "table");
    }
    int mode = 0xA0, writes, status;
    bool ignore;
    int Respond(string name,uint arg) {
        if (name == "GetGMode" || name == "SetGMode") return -3;
        if (name == "Thermal_Information") { Check(arg == 11, "wrong register"); return mode; }
        Check(name == "Thermal_Control" && (arg & 255) == 1, "wrong write");
        writes++;
        if (!ignore) mode = (int)(arg >> 8);
        return status;
    }
    void Verify() {
        Bios.Invoke = Respond;
        Check(Bios.ApplyProfileVerified("balanced",0xA0) && writes == 0, "redundant write");
        status = 1;
        Check(!Bios.ApplyProfileVerified("quiet",0xA3) && writes == 1, "status ignored");
        status = 0; ignore = true;
        Check(!Bios.ApplyProfileVerified("balanced",0xA0) && writes == 2, "mismatch");
        Bios.Delay = ms => mode = -1;
        Check(!Bios.ApplyProfileVerified("balanced",0xA0) && writes == 3, "missing readback");
        Check(!Bios.ApplyProfileVerified("quiet",0xA3) && writes == 3, "blind retry");
        mode = 0xA0;
        int elapsed = 0;
        Bios.Delay = ms => { elapsed += ms; if (elapsed >= 1200) mode = 0xAB; };
        Check(Bios.ApplyProfileVerified("g_mode",0xAB) && writes == 4, "delayed G");
    }
    void GameMode() {
        int g = 0;
        var events = new List<string>();
        Bios.Invoke = (name,arg) => {
            if (name == "GetGMode") return g;
            if (name == "SetGMode") { events.Add("G" + arg); g = (int)arg; return 0; }
            if (name == "Thermal_Control") events.Add("T" + (arg >> 8));
            return Respond(name,arg);
        };
        Check(Bios.ApplyProfileVerified("g_mode",0xAB), "G on");
        Check(Bios.ApplyProfileVerified("balanced",0xA0), "G off");
        Check(String.Join(",",events) == "T171,G1,G0,T160", "transition ordering");
        Bios.Invoke = (name,arg) => name == "GetGMode" || name == "SetGMode" ? 0 : Respond(name,arg);
        Check(!Bios.ApplyProfileVerified("g_mode",0xAB), "contradictory G state");
        Check(Bios.ReadObservedProfile() == -1 && writes == 3, "drift check accepted contradictory state");
    }
    void Requests() {
        Bios.Invoke = Respond;
        int failed = 0, done = 0;
        Action<bool> complete = ok => { if (ok) done++; else failed++; };
        ApplyPreset("quiet",true,false,complete);
        ApplyPreset("quiet",true,false,complete);
        Check(done == 0 && jobs.Count == 1 && _activePreset == "balanced", "premature success");
        ApplyPreset("g_mode",true,false,complete);
        Run();
        Check(failed == 2 && writes == 0, "stale worker");
        ignore = true;
        int elapsed = 0;
        Bios.Delay = ms => {
            if (elapsed == 0) ApplyPreset("balanced",true,false,complete);
            elapsed += ms;
            if (elapsed >= 1200) mode = 0xAB;
        };
        Run();
        Check(failed == 3 && _pendingPreset == "balanced" && mode == 0xAB, "superseded in flight");
        ignore = false;
        Bios.Delay = ms => {};
        Run();
        Check(done == 1 && writes == 2 && mode == 0xA0 && _pendingPreset == null, "latest request");
        ignore = true;
        ApplyPreset("quiet",false,false,complete);
        Run();
        ApplyPreset("quiet",false,false,complete);
        Check(_activePreset == "unknown" && failed == 5 && jobs.Count == 0, "failed request throttle");
    }
    void Setup() {
        Bios.Invoke = Respond;
        _launchGraceDelaySeconds = _exitCooldownSeconds = 0;
        _instantAcPowerReaction = _skipOnBattery = _autoRevertOnExit = true;
        _defaultExitPreset = _batteryFallbackPreset = "balanced";
        _batteryIdlePreset = "quiet";
        _lockScreenAutoQuiet = _tempAutoBoostEnabled = _biosFailSafeGuard = true;
    }
    void Expect(string profile) {
        while (jobs.Count != 0) Run();
        Check(_activePreset == profile, "expected " + profile + ", got " + _activePreset);
    }
    void Sample(int cpu) {
        long now = Stopwatch.GetTimestamp();
        _lastSensors = new ThermalSensors { Cpu = new SensorSample(cpu,now), Gpu = new SensorSample(38,now) };
        EvaluateTempAutoBoostOnSensors(_lastSensors);
        EvaluateLockScreenAutoQuiet(_lastSensors);
    }
    void Manual() {
        Setup();
        winner = new AppRuleConfig();
        EvaluateProcesses(); Expect("performance");
        SelectPresetFromUi("balanced",false); Expect("balanced");
        winner = new AppRuleConfig();
        EvaluateProcesses();
        _isSessionLocked = true;
        Sample(40); Sample(92);
        Check(jobs.Count == 0 && _tempHotSince == 0 && !_lockQuietActive, "manual lost");
        winner = new AppRuleConfig { MatchPath = "another" };
        EvaluateProcesses(); Expect("performance");
        SelectPresetFromUi("g_mode",false); Expect("g_mode");
        winner = null;
        EvaluateProcesses(); Expect("balanced");
        Check(_manualPreset == null, "manual G survived exit");
    }
    void Battery() {
        Setup();
        winner = new AppRuleConfig();
        EvaluateProcesses(); Expect("performance");
        UpdatePowerSource(PowerLineStatus.Offline,false); Expect("balanced");
        UpdatePowerSource(PowerLineStatus.Unknown,false);
        UpdatePowerSource(PowerLineStatus.Offline,false);
        Check(jobs.Count == 0 && writes == 2, "duplicate power event");
        winner = null;
        EvaluateProcesses(); Expect("quiet");
        UpdatePowerSource(PowerLineStatus.Online,false); Expect("balanced");
        UpdatePowerSource(PowerLineStatus.Offline,false);
        winner = new AppRuleConfig();
        UpdatePowerSource(PowerLineStatus.Online,false); Expect("performance");
        Check(_lastMatchedRule == winner, "AC return used stale idle");
    }
    void Locks() {
        Setup();
        _batteryIdlePreset = "balanced";
        _isSessionLocked = true; Sample(40); Expect("quiet");
        UpdatePowerSource(PowerLineStatus.Offline,false);
        Check(jobs.Count == 0 && _lockQuietActive, "unplug woke cool lock");
        Sample(80); Expect("balanced");
        Sample(40); Expect("quiet");
        _isSessionLocked = false;
        winner = new AppRuleConfig();
        EvaluateProcesses(true,true); Expect("balanced");
        UpdatePowerSource(PowerLineStatus.Online,false); Expect("performance");
    }
    void Timers() {
        Setup();
        _launchGraceDelaySeconds = 2;
        _exitCooldownSeconds = 3;
        winner = new AppRuleConfig();
        EvaluateProcesses(); EvaluateProcesses();
        Check(_launchGraceTimer.Starts == 1 && jobs.Count == 0, "launch grace restarted");
        EvaluateProcesses(false); Expect("performance");
        winner = null;
        EvaluateProcesses(); EvaluateProcesses();
        Check(_cooldownTimer.Starts == 1 && jobs.Count == 0, "exit delay restarted");
        UpdatePowerSource(PowerLineStatus.Offline,false); Expect("balanced");
        _cooldownTimer.Stop(); EvaluateProcesses(false,true); Expect("quiet");
        UpdatePowerSource(PowerLineStatus.Online,false); Expect("balanced");
        winner = new AppRuleConfig(); EvaluateProcesses(false); Expect("performance");
        winner = null; EvaluateProcesses();
        winner = new AppRuleConfig { LaunchPreset = "quiet" };
        EvaluateProcesses(); Expect("quiet");
        Check(!_cooldownTimer.Enabled && !_launchGraceTimer.Enabled, "restart lost to stale timer");
    }
    void Guards() {
        Setup();
        _instantAcPowerReaction = false;
        SelectPresetFromUi("performance",false); Expect("performance");
        UpdatePowerSource(PowerLineStatus.Offline,false); Expect("balanced");
        EvaluateProcesses(); Expect("balanced");
        _skipOnBattery = false;
        RecheckSettings("balanced",true); Expect("performance");
        _instantAcPowerReaction = true;
        RecheckSettings("balanced",false); Expect("balanced");
        _lastSensors.Cpu = new SensorSample(99,Stopwatch.GetTimestamp());
        SelectPresetFromUi("quiet",false); Expect("balanced");
        Check(writes == 4, "guard allowed unnecessary switch");
    }
    void Boost() {
        Setup();
        _isSessionLocked = true;
        _tempAutoBoostPreset = "performance";
        Sample(40); Expect("quiet");
        Sample(92); Expect("balanced");
        _tempHotSince -= (_tempAutoBoostHoldSeconds + 1) * Stopwatch.Frequency;
        Sample(92); Expect("performance");
        Sample(40); Expect("performance");
        _tempCoolSince -= (TempBoostCooldownSeconds + 1) * Stopwatch.Frequency;
        Sample(40); Expect("quiet");
        Check(!_tempAutoBoostActive && _lockQuietActive, "cooldown ignored lock");
        _isSessionLocked = false;
        EvaluateProcesses(true,true); Expect("balanced");
        Sample(92);
        _tempHotSince -= (_tempAutoBoostHoldSeconds + 1) * Stopwatch.Frequency;
        Sample(92); Expect("performance");
        UpdatePowerSource(PowerLineStatus.Offline,false); Expect("quiet");
        UpdatePowerSource(PowerLineStatus.Online,false); Expect("balanced");
        Check(!_tempAutoBoostActive, "boost returned on AC");
    }
    void GraceAndGKey() {
        Setup();
        _launchGraceDelaySeconds = 2;
        SelectPresetFromUi("quiet",false); Expect("quiet");
        winner = new AppRuleConfig();
        EvaluateProcesses();
        winner = null;
        EvaluateProcesses();
        Check(_manualPreset == "quiet" && !_launchGraceTimer.Enabled, "short launcher cancelled manual");
        ToggleHardwareGModeKey(); Expect("g_mode");
        ToggleHardwareGModeKey(); Expect("quiet");
        winner = new AppRuleConfig { ExitPreset = "keep" };
        _exitCooldownSeconds = 5;
        EvaluateProcesses(false); Expect("performance");
        ToggleHardwareGModeKey(); Expect("g_mode");
        winner = null;
        ToggleHardwareGModeKey(); Expect("balanced");
        Check(_manualPreset == null && !_cooldownTimer.Enabled, "G off delayed or created manual idle");
        UpdatePowerSource(PowerLineStatus.Offline,false); Expect("quiet");
        ToggleHardwareGModeKey();
        Check(_manualPreset == null && jobs.Count == 0, "blocked key changed state");
    }
    void ExitChoices() {
        Setup();
        winner = new AppRuleConfig { ExitPreset = "quiet" };
        EvaluateProcesses(); Expect("performance");
        winner = null; EvaluateProcesses(); Expect("quiet");
        winner = new AppRuleConfig { ExitPreset = "keep" };
        EvaluateProcesses(); Expect("performance");
        winner = null; EvaluateProcesses(); Expect("performance");
        Check(_lastMatchedRule == null && jobs.Count == 0, "keep retained obsolete winner");
        _autoRevertOnExit = false;
        winner = new AppRuleConfig { LaunchPreset = "quiet" };
        EvaluateProcesses(); Expect("quiet");
        winner = null; EvaluateProcesses(); Expect("quiet");
        Check(_lastMatchedRule == null, "disabled auto revert retained obsolete winner");
    }
    static void Main(string[] args) {
        var d = new Driver();
        switch (args[0]) {
            case "sensors": d.Sensors(); break;
            case "cooling": d.Cooling(); break;
            case "probe": d.Probe(); break;
            case "verification": d.Verify(); break;
            case "g-mode": d.GameMode(); break;
            case "requests": d.Requests(); break;
            case "manual": d.Manual(); break;
            case "battery": d.Battery(); break;
            case "locks": d.Locks(); break;
            case "timers": d.Timers(); break;
            case "guards": d.Guards(); break;
            case "boost": d.Boost(); break;
            case "grace and G-key": d.GraceAndGKey(); break;
            case "exit choices": d.ExitChoices(); break;
            default: throw new Exception();
        }
    }
}`;
}

const windows = process.platform === 'win32';
let dir: string;
before(() => {
  if (!windows) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-bios-'));
  fs.writeFileSync(path.join(dir, 'driver.cs'), harness());
  const csc = path.join(process.env.SystemRoot!, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  execFileSync(csc, ['/nologo', '/langversion:5', '/warn:0', 'driver.cs'], { cwd: dir, stdio: 'inherit' });
});
after(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

for (const scenario of ['sensors', 'cooling', 'probe', 'verification', 'g-mode', 'requests',
  'manual', 'battery', 'locks', 'timers', 'guards', 'boost', 'grace and G-key', 'exit choices']) {
  test('Generated C# with simulated WMI - ' + scenario, { skip: !windows }, () => {
    execFileSync(path.join(dir, 'driver.exe'), [scenario], { timeout: 10000 });
  });
}
