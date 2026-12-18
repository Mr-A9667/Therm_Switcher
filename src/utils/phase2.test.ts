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
  assert.match(cs, /LoadExternalConfig\(false\);[\s\S]*?RunStartupBiosSelfCheck\(\);[\s\S]*?EvaluateProcesses\(true, reason: "startup"\);/);
  assert.ok(cs.includes('if (evaluateRules) RecheckSettings(previousIdle, previousGuard);'));
  const apply = part('private bool ApplyPreset(string preset, bool forceBiosWrite, bool showOsdIfHidden, Action', 'private void UpdateTrayMenuChecks')
    .replace('ThreadPool.QueueUserWorkItem', 'jobs.Enqueue')
    .replace(/if \(_showGModeOsdToast\)[\s\S]*?PushLiveUiUpdate\(\);/, '')
    .replace(/if \(_syncWindowsPowerMode\)[\s\S]*?UpdateTrayTooltip\(\);/, '');
  return `
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using Bios = DellBiosAcpi;
${part('struct SensorSample', 'static class WindowsPowerOverlay')}
// Substitute the provider only. Exercise the generated parameter setup, dispatch and disposal.
class PropertyData {
    public string Name;
    public uint Value;
}
class Parameters : IDisposable {
    public static int live;
    public PropertyData[] Properties;
    public Parameters(string name, uint value) {
        Properties = new[] { new PropertyData { Name = name, Value = value } };
        live++;
    }
    public uint this[string key] { set { Properties[0].Value = value; } }
    public void Dispose() { live--; }
}
class ManagementObject {
    public static Action<string> preparing = name => {};
    public static Exception unexpected;
    public Parameters GetMethodParameters(string method) {
        var input = new Parameters("arg2", 0);
        preparing(method);
        return input;
    }
    public Parameters InvokeMethod(string method, Parameters input, object options) {
        int value;
        try { value = Bios.Invoke(method, input.Properties[0].Value); }
        catch (Exception ex) { unexpected = ex; throw; }
        if (value == -3) throw new NotImplementedException();
        if (value == -2) throw new InvalidOperationException("transport");
        return new Parameters("argr", unchecked((uint)value));
    }
}
${part('static class DellBiosAcpi', 'private static ManagementObject _cachedWmiObj')}
    public static int resets, disposals;
    public static void ResetWmiCache() { resets++; }
    public static void DisposeCache() { disposals++; }
    private static bool _lastInvokeTransportFault;
    static ManagementObject GetOrOpenWmiObjectLocked(bool force) { return new ManagementObject(); }
    public static Func<string,uint,int> Invoke;
    static bool IsMethodNotImplementedException(Exception ex) { return ex is NotImplementedException; }
    static void InvalidateWmiCacheLocked() { resets++; }
    public static Action<int> Delay = ms => {};
    public static bool g15 = true;
    static class SecuritySelfCheck { public static bool IsAdministrator() { return true; } }
${part('private static bool InvokeAllowlistedRaw', 'private static SensorSample QueryThermalInfo')
    .replaceAll('Thread.Sleep(', 'Delay(')
    .replace(/Microsoft\.Win32\.Registry\.GetValue\([\s\S]*?\) as string/, '(g15 ? "Dell G15 5511" : "Other")')}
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
    void RefreshSensors() {} // User actions in the non-lifecycle scenarios do not advance the clock.
    FakeTimer _sensorTimer = new FakeTimer();
    PowerLineStatus power = PowerLineStatus.Online;
    int subscriptions;
    long nowTicks;
    void RefreshWakeSubscriptions() { subscriptions++; }
    void UpdateTrayMenuChecks() {}
    void UpdateTrayIconBadge() {}
    void UpdateTrayTooltip() {}
    List<string> log = new List<string>();
    void AppendDiagLog(string msg) { log.Add(msg); }
    class Overlay { public bool Visible; public void UpdateView(string p, ThermalSensors t) {} }
    Overlay _overlay = new Overlay();
    ${part('private void CancelPendingWork()', 'private void RefreshWakeSubscriptions()')}
    ${part('private bool FinishResume(', 'private void OnSessionSwitch(')}
    ${part('private void RefreshSensors()', 'private void EvaluateTempAutoBoostOnSensors(')
      .replace('RefreshSensors()', 'Poll()').replace('ThreadPool.QueueUserWorkItem', 'jobs.Enqueue')
      .replace('long now = Stopwatch.GetTimestamp()', 'long now = nowTicks')
      .replace('SystemInformation.PowerStatus.PowerLineStatus', 'power')}
    // Exercise the actual shutdown decision, worker and bounded wait without any Windows objects.
    class ManagementEventWatcher {
        public static int disposed;
        public void Stop() { throw new InvalidOperationException("disconnected"); }
        public void Dispose() { disposed++; }
    }
    ManagementEventWatcher _startWatcher = new ManagementEventWatcher(), _stopWatcher = new ManagementEventWatcher(),
        _dellGKeyWatcher = new ManagementEventWatcher();
    ${part('private static void DisposeWatcher(', 'private void StartProcessDetection()')}
    ${part('private void Shutdown(bool windowsEnding)', 'SystemEvents.PowerModeChanged -=')}
    ${part('// WMI cancellation and even a read', '_pollTimer.Dispose();')}
    ${part('try { cleanup.Wait(', 'ExitThread();')}
    }
    class Msg { public int MsgId = 0x16; public IntPtr WParam, Result; }
    void SessionMessage(bool confirmed) {
        Action SessionEnded = () => Shutdown(true);
        var m = new Msg { WParam = new IntPtr(confirmed ? 1 : 0) };
        ${part('if (m.Msg == 0x0016)', 'if (m.Msg == WM_HOTKEY').replace('m.Msg', 'm.MsgId')}
    }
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
            if (method == "Thermal_Information" && arg == 2) return -1;
            Check(method == "Thermal_Information" && (arg & 255) == 3, "unexpected probe");
            count++; return table[arg >> 8];
        };
        _autoDetectBiosTable = true;
        RunStartupBiosSelfCheck();
        RunStartupBiosSelfCheck();
        Check(count == table.Length && _dellThermalCodes["performance"] == 0xA1 &&
              Bios.CpuFanId == 0x32 && Bios.CpuTempSensorId == 1 && Bios.DiscoveredSensorIds.Contains(6), "table");
    }
    void InterruptedProbe() {
        int[] table = { 0x32,0x33,0x101,0x108,0xA0,0xA1,0xA2,0xA3,-2 };
        Bios.Invoke = (method,arg) => {
            Check(method == "Thermal_Information", "probe wrote firmware");
            return arg == 2 ? 0x05000202 : table[arg >> 8];
        };
        RunStartupBiosSelfCheck();
        Check(_dellThermalCodes["performance"] == 0xA1, "partial results lost, compiled A4 still active");
        Bios.Invoke = (name,arg) => {
            Check((arg & 255) != 3 && name != "Thermal_Control", "health re-probed or wrote");
            return name == "GetGMode" ? -3 : arg == 11 ? 0xA0 : 40;
        };
        string health = Bios.RunHealthCheck(_dellThermalCodes,true,false);
        Check(health.Contains("partial") && health.Contains("Performance: 0xA1"), "stale diagnostics");
        Bios.Invoke = Respond;
        Check(Bios.ApplyProfileVerified("performance",_dellThermalCodes["performance"]) &&
              writes == 1 && mode == 0xA1, "expected one A101 command");
    }
    void Descriptor(bool g15) {
        Bios.g15 = g15;
        int calls = 0;
        Bios.Invoke = (method,arg) => {
            calls++;
            Check(method == "Thermal_Information", "unexpected control");
            if (arg == 2) return 0x02000000;
            if (arg == 3) return 0xA1;
            if (arg == 0x103) return g15 ? 0xA4 : 0xA0;
            throw new Exception("read past descriptor");
        };
        RunStartupBiosSelfCheck();
        Check(calls == 3 && Bios.DiscoveryStatus == "complete", "descriptor count");
        Check(_dellThermalCodes["performance"] == (g15 ? 0xA4 : 0), "model fallback or priority");
        if (!g15) Check(!Bios.ApplyProfileVerified("performance",_dellThermalCodes["performance"]) &&
            calls == 3, "unsupported command");
    }
    void Diagnostics() {
        Bios.Invoke = Respond;
        status = -1; ignore = true;
        Check(!Bios.ApplyProfileVerified("performance",0xA1) && writes == 1, "sentinel or replay");
        foreach (string key in new[]{"target=0xA1","arg2=0xA101","Thermal_Control=0xFFFFFFFF","readback=0xA0"})
            Check(Bios.LastWriteError.Contains(key), "missing " + key);
        status = 0;
        Check(!Bios.ApplyProfileVerified("performance",0xA1) && writes == 2 &&
            Bios.LastWriteError.Contains("Thermal_Control=0x0 ") && Bios.LastWriteError.Contains("readback=0xA0") &&
            !Bios.LastWriteError.Contains("FFFFFFFF"), "stale or mismatched readback");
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
    void CancelDuringPreparation() {
        bool cancelled = false;
        var controls = new List<string>();
        Bios.Invoke = (name,arg) => {
            if (name == "Thermal_Information") return mode;
            if (name == "GetGMode") return mode == 0xAB ? 1 : 0;
            controls.Add(name);
            return status;
        };
        ManagementObject.preparing = name => { if (name == "Thermal_Control") cancelled = true; };
        bool ok = Bios.ApplyProfileVerified("g_mode",0xAB,() => cancelled);
        Check(cancelled && !ok && controls.Count == 0, "thermal control issued after cancellation");
        ManagementObject.preparing = name => { if (name == "SetGMode") cancelled = true; };
        cancelled = false;
        ok = Bios.ApplyProfileVerified("g_mode",0xAB,() => cancelled);
        Check(cancelled && !ok && String.Join(",",controls) == "Thermal_Control", "G enable issued or thermal command replayed");
        cancelled = false; mode = 0xAB; controls.Clear();
        ok = Bios.ApplyProfileVerified("balanced",0xA0,() => cancelled);
        Check(cancelled && !ok && controls.Count == 0, "G disable or following control issued");
        Check(Parameters.live == 0 && Bios.resets == 0, "cancel leaked parameters or invalidated WMI");
        ManagementObject.preparing = name => {};
        status = -2; mode = 0xA0;
        Check(!Bios.ApplyProfileVerified("quiet",0xA3) && controls.Count == 1 &&
              Parameters.live == 0 && Bios.resets == 1, "failed dispatch leaked or replayed");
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
    void Reasons() {
        Setup();
        winner = new AppRuleConfig { Executable = "first.exe", MatchPath = "private" };
        EvaluateProcesses();
        SelectPresetFromUi("quiet",false);
        Expect("quiet");
        Check(log.Count == 1 && log[0].EndsWith("[manual]"), "superseded rule logged");
        winner = new AppRuleConfig { Executable = "second.exe", MatchPath = "private" };
        EvaluateProcesses();
        winner.Executable = "later.exe";
        Expect("performance");
        Check(log[1].EndsWith("[app rule second.exe]"), "trigger read from later state");
        _exitCooldownSeconds = 3;
        winner = null;
        EvaluateProcesses();
        _cooldownTimer.Stop(); EvaluateProcesses(false,true); Expect("balanced");
        Check(log[2].EndsWith("[app exit later.exe]"), "lost exit reason");
        ToggleHardwareGModeKey(); Expect("g_mode");
        ToggleHardwareGModeKey(); Expect("balanced");
        Check(log[3].EndsWith("[G-Key on]") && log[4].EndsWith("[G-Key off]"), "G-Key reason");
        UpdatePowerSource(PowerLineStatus.Offline,false); Expect("quiet");
        UpdatePowerSource(PowerLineStatus.Online,false); Expect("balanced");
        Check(log[5].EndsWith("[battery]") && log[6].EndsWith("[AC]"), "power reason");
        ignore = true;
        SelectPresetFromUi("performance",false); Expect("unknown");
        Check(log[7].Contains("FAILED -> performance [manual]") && !String.Join("",log).Contains("private"), "failure or privacy");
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
        Check(log.Exists(s => s.Contains("battery guard")) &&
              log[log.Count-1].EndsWith("[manual, thermal fail-safe]"), "missing guard trigger");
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
        Check(log[0].EndsWith("[lock quiet]") && log.Exists(s => s.EndsWith("[Auto-Boost]")) &&
              log[log.Count-1].EndsWith("[Auto-Boost ended]"), "lock and boost reasons");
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
    void Resume() {
        Setup();
        Bios.Invoke = (name,arg) => name == "Thermal_Information" && arg != 11 ? 40 : Respond(name,arg);
        _resyncOnWake = false;
        _lastSensors.Cpu = new SensorSample(99,Stopwatch.GetTimestamp());
        _tempCoolSince = _tempHotSince = 100;
        int cancelled = 0;
        ApplyPreset("performance",true,false,ok => { if (!ok) cancelled++; });
        BeginPowerTransition(true);
        Run();
        Check(cancelled == 1 && writes == 0 && !_sensorTimer.Enabled && _lastSensors.CpuTempC < 0 &&
            _activePreset == "unknown" && _tempCoolSince == 0 && _tempHotSince == 0, "suspend left stale state");
        BeginPowerTransition(false);
        nowTicks = _resumeAfter - 1;
        winner = new AppRuleConfig();
        EvaluateProcesses(); Poll();
        Check(jobs.Count == 0 && AutomationBlocked, "early automation");
        nowTicks++; mode = -1; Poll(); Run();
        Check(AutomationBlocked && writes == 0 && jobs.Count == 0 && _sensorTimer.Interval == 5000, "failed readback");
        nowTicks += 5 * Stopwatch.Frequency; mode = 0xA3; power = PowerLineStatus.Offline;
        Poll(); Run();
        Check(!AutomationBlocked && _activePreset == "quiet" && _pendingPreset == "balanced" &&
            _lastSensors.CpuTempC == 40 && Bios.resets == 2 && subscriptions == 1, "resume ignored current power or app");
        Expect("balanced");
    }
    void ResumeAgain() {
        Setup();
        SelectPresetFromUi("quiet",false); Expect("quiet");
        BeginPowerTransition(false);
        nowTicks = _resumeAfter; Poll();
        BeginPowerTransition(true); BeginPowerTransition(false); Run();
        Check(AutomationBlocked && subscriptions == 0 && _lastSensors.CpuTempC < 0, "old poll released new wake");
        Bios.Invoke = (name,arg) => name == "Thermal_Information" && arg != 11 ? 40 : Respond(name,arg);
        nowTicks = _resumeAfter; Poll(); Run();
        Check(!AutomationBlocked && _manualPreset == "quiet" && writes == 1 && jobs.Count == 0, "repeated resume wrote again");
    }
    void EndSession() {
        Setup();
        SessionMessage(false);
        Check(!_isShuttingDown, "cancelled logoff");
        mode = 0xAB; _activePreset = "g_mode";
        ApplyPreset("performance",true,false);
        SessionMessage(true); Run(); SessionMessage(true);
        Check(_isShuttingDown && writes == 1 && mode == 0xA0 && Bios.disposals == 1 &&
            ManagementEventWatcher.disposed == 3 && _startWatcher == null && _stopWatcher == null && _dellGKeyWatcher == null, "session cleanup or pending work");
        Check(!ApplyPreset("g_mode",true,false) && jobs.Count == 0, "post-shutdown request");
    }
    void Stall() {
        Setup();
        _activePreset = "g_mode";
        var gate = new ManualResetEventSlim(false);
        Bios.Invoke = (name,arg) => {
            if (name == "Thermal_Control" || name == "SetGMode") writes++;
            gate.Wait(4000); return 0xAB;
        };
        var sw = Stopwatch.StartNew();
        Shutdown(true);
        gate.Set();
        Check(sw.ElapsedMilliseconds < 2500, "shutdown waited for stalled firmware");
        Check(SpinWait.SpinUntil(() => Bios.disposals == 1, 1500) && writes == 0, "late cleanup");
    }
    class Handle {
        public int disposals;
        public void Dispose() { disposals++; }
    }
    string Lookup(Handle[] procs) {
        ${part('var procs = Process.GetProcessesByName(procName);', '\n                }\n            }\n            catch')
          .replace('var procs = Process.GetProcessesByName(procName);', '')
          .replace('SecuritySelfCheck.TryGetProcessImagePath(process)', '"first"')
          .replace('File.Exists(resolved)', 'true')}
        return null;
    }
    void Handles() {
        var procs = new [] {new Handle(), new Handle(), new Handle()};
        Check(Lookup(procs) == "first", "lookup");
        foreach (var p in procs) Check(p.disposals == 1, "early return leaked process");
    }
    static void Main(string[] args) {
        var d = new Driver();
        switch (args[0]) {
            case "sensors": d.Sensors(); break;
            case "cooling": d.Cooling(); break;
            case "probe": d.Probe(); break;
            case "interrupted probe": d.InterruptedProbe(); break;
            case "descriptor": d.Descriptor(true); break;
            case "other model": d.Descriptor(false); break;
            case "diagnostics": d.Diagnostics(); break;
            case "verification": d.Verify(); break;
            case "g-mode": d.GameMode(); break;
            case "parameter cancellation": d.CancelDuringPreparation(); break;
            case "requests": d.Requests(); break;
            case "manual": d.Manual(); break;
            case "switch reasons": d.Reasons(); break;
            case "battery": d.Battery(); break;
            case "locks": d.Locks(); break;
            case "timers": d.Timers(); break;
            case "guards": d.Guards(); break;
            case "boost": d.Boost(); break;
            case "grace and G-key": d.GraceAndGKey(); break;
            case "exit choices": d.ExitChoices(); break;
            case "handles": d.Handles(); break;
            case "resume": d.Resume(); break;
            case "repeated resume": d.ResumeAgain(); break;
            case "session end": d.EndSession(); break;
            case "stalled shutdown": d.Stall(); break;
            default: throw new Exception();
        }
        if (ManagementObject.unexpected != null) throw ManagementObject.unexpected;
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

for (const scenario of ['sensors', 'cooling', 'probe', 'interrupted probe', 'verification', 'g-mode', 'requests', 'parameter cancellation',
  'descriptor', 'other model', 'diagnostics', 'switch reasons', 'manual', 'battery', 'locks', 'timers', 'guards', 'boost', 'grace and G-key', 'exit choices',
  'handles', 'resume', 'repeated resume', 'session end', 'stalled shutdown']) {
  test('Generated C# with simulated WMI - ' + scenario, { skip: !windows }, () => {
    execFileSync(path.join(dir, 'driver.exe'), [scenario], { timeout: 10000 });
  });
}
