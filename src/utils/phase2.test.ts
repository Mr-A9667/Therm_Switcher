import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../types';
import { generateCSharpTrayApp } from './scriptGenerator';

// Compile only the generated sensor, BIOS and request logic. No System.Management,
// Forms, app entry point or real timers are linked into this executable.
function harness() {
  const cs = generateCSharpTrayApp({ settings: DEFAULT_SETTINGS, rules: [] });
  function part(start: string, end: string) {
    const i = cs.indexOf(start), j = cs.indexOf(end, i + 1);
    assert.ok(i >= 0 && j > i, start);
    return cs.slice(i, j);
  }
  assert.match(cs, /LoadExternalConfig\(false\);[\s\S]*?RunStartupBiosSelfCheck\(\);[\s\S]*?EvaluateProcesses\(\);/);
  assert.ok(cs.includes('if (evaluateRules) EvaluateProcesses();'));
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
class Driver {
    ${part('private const int CpuFailSafeC', 'private string _overlayHotkey')}
    ${part('private bool _manualGModeHold', 'private static readonly string[] QuickPresetOrder')}
    ${part('private readonly Dictionary<string, uint> _dellThermalCodes', 'private List<AppRuleConfig> _watchedRules')}
    bool _paused, _isShuttingDown, SkipOnBattery;
    object _lastMatchedRule;
    string _activePreset = "balanced", _lastBiosError;
    ThermalSensors _lastSensors;
    Dictionary<string,int> PresetRank = new Dictionary<string,int> { {"balanced",1}, {"performance",2} };
    Queue<WaitCallback> jobs = new Queue<WaitCallback>();
    void Run() { jobs.Dequeue()(null); }
    void BeginInvokeSafe(Action action) { action(); }
    void UpdateSensorPollingCadence() {}
    void PushLiveUiUpdate() {}
    ${part('private void RunStartupBiosSelfCheck()', 'private void PopulateRunningAppsMenu')}
    ${part('private void ResetTempAutoBoostState()', 'private void UpdateSensorPollingCadence')}
    ${part('private void EvaluateTempAutoBoostOnSensors', 'private void EvaluateProcesses()')
      .replace('SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline', 'false')}
    private bool ApplyPreset(string p, bool force, bool show) { return ApplyPreset(p,force,show,null); }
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
    static void Main(string[] args) {
        var d = new Driver();
        switch (args[0]) {
            case "sensors": d.Sensors(); break;
            case "cooling": d.Cooling(); break;
            case "probe": d.Probe(); break;
            case "verification": d.Verify(); break;
            case "g-mode": d.GameMode(); break;
            case "requests": d.Requests(); break;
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

for (const scenario of ['sensors', 'cooling', 'probe', 'verification', 'g-mode', 'requests']) {
  test('Generated C# with simulated WMI - ' + scenario, { skip: !windows }, () => {
    execFileSync(path.join(dir, 'driver.exe'), [scenario], { timeout: 10000 });
  });
}
