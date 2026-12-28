/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  ChassisCode,
  EcuInfo,
  FaultCode,
  InterfaceType,
  VEHICLE_PROFILES,
  VehicleProfile,
} from './vehicleData';

export type PowerSupplyMode = 'battery' | 'psu' | 'running';

export interface EdiabasConfig {
  interfaceMode: 'ENET' | 'STD:OBD' | 'REMOTE' | 'STD:CAN';
  remoteHost: string;
  port: string;
  ecuPath: string;
  retryComm: string;
  traceLevel: '0' | '1' | '2' | '3';
  ubattHandling: '0' | '1';
  ignitionHandling: '0' | '1';
  simulation: boolean;
  apiTraceEnabled: boolean;
  ifhTraceEnabled: boolean;
}

export interface EdiabasTraceEntry {
  id: number;
  timestamp: string;
  sourceApp: 'ISTA+' | 'E-Sys' | 'Tool32' | 'WinKFP' | 'DeepOBD' | 'EDIABAS';
  sgbd: string;
  job: string;
  args: string;
  status: 'OKAY' | 'ERROR' | 'PENDING' | 'WARN';
  latencyMs: number;
  detail: string;
}

export interface BmwSuiteState {
  chassis: ChassisCode;
  connected: boolean;
  connecting: boolean;
  interfaceType: InterfaceType;
  endpoint: string;
  kl15Ignition: boolean;
  powerMode: PowerSupplyMode;
  voltageV: number;
  activeThrottlePct: number; // 0-100 simulated throttle for live telemetry
  faults: FaultCode[];
  ecuOverrides: Record<
    string,
    {
      zbNumber?: string;
      swfl?: string;
      lastResetAt?: number;
      rebooting?: boolean;
      batteryRegisteredAt?: string;
      shortCircuitResetAt?: string;
    }
  >;
  faCodes: string[];
  fdlValues: Record<string, string>;
  fdlSavedValues: Record<string, string>;
  ediabasConfig: EdiabasConfig;
  ediabasTrace: EdiabasTraceEntry[];
  ediabasServerRunning: boolean;
  lastVehicleTestAt: string | null;
  lastCodingAt: string | null;
  serialPortLabel: string | null;
  activityLog: { time: string; app: string; msg: string }[];
}

const STORAGE_KEY = 'gemini95_bmw_suite_v1';

type Listener = (state: BmwSuiteState) => void;

class BmwStateStore {
  private state: BmwSuiteState;
  private listeners = new Set<Listener>();
  private traceSeq = 1;
  private tickTimer: number | null = null;
  private geminiInstance: any | null = null;

  constructor() {
    const defaultChassis: ChassisCode = 'F13';
    const profile = VEHICLE_PROFILES[defaultChassis];
    const saved = this.loadPersisted();

    this.state = {
      chassis: saved?.chassis || defaultChassis,
      connected: true, // Ready to explore immediately in Simulation Mode
      connecting: false,
      interfaceType: saved?.interfaceType || profile.recommendedInterface,
      endpoint: saved?.endpoint || profile.defaultIpOrPort,
      kl15Ignition: saved?.kl15Ignition ?? true,
      powerMode: saved?.powerMode || 'psu',
      voltageV: 13.8,
      activeThrottlePct: 0,
      faults: [],
      ecuOverrides: saved?.ecuOverrides || {},
      faCodes: [],
      fdlValues: {},
      fdlSavedValues: {},
      ediabasConfig: saved?.ediabasConfig || {
        interfaceMode: 'ENET',
        remoteHost: '169.254.128.42',
        port: '6801',
        ecuPath: 'C:\\EDIABAS\\ECU',
        retryComm: '1',
        traceLevel: '2',
        ubattHandling: '1',
        ignitionHandling: '1',
        simulation: true,
        apiTraceEnabled: true,
        ifhTraceEnabled: true,
      },
      ediabasTrace: [],
      ediabasServerRunning: true,
      lastVehicleTestAt: null,
      lastCodingAt: null,
      serialPortLabel: null,
      activityLog: [],
    };

    this.hydrateVehicle(this.state.chassis, saved);
    this.logTrace('EDIABAS', 'IFHSRV32', 'ifhInit', `IFH=${this.state.ediabasConfig.interfaceMode}`, 'OKAY', 14, `EDIABAS 7.3.0 Server bound to TCP port ${this.state.ediabasConfig.port} (Simulation Mode)`);
    this.logTrace('EDIABAS', profile.ecus[0].sgbd, 'ident', '', 'OKAY', 32, `Connected to ${profile.chassis} ${profile.model} VIN=${profile.vin}`);
    this.startVoltageTicker();
  }

  private loadPersisted(): any {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private savePersisted(): void {
    try {
      const payload = {
        chassis: this.state.chassis,
        interfaceType: this.state.interfaceType,
        endpoint: this.state.endpoint,
        kl15Ignition: this.state.kl15Ignition,
        powerMode: this.state.powerMode,
        ecuOverrides: this.state.ecuOverrides,
        faByChassis: {
          ...(this.loadPersisted()?.faByChassis || {}),
          [this.state.chassis]: this.state.faCodes,
        },
        fdlByChassis: {
          ...(this.loadPersisted()?.fdlByChassis || {}),
          [this.state.chassis]: this.state.fdlSavedValues,
        },
        ediabasConfig: this.state.ediabasConfig,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }

  private hydrateVehicle(chassis: ChassisCode, saved?: any): void {
    const profile = VEHICLE_PROFILES[chassis];
    this.state.chassis = chassis;
    this.state.faults = profile.initialFaults.map((f) => ({ ...f }));
    const savedFa = saved?.faByChassis?.[chassis];
    this.state.faCodes = Array.isArray(savedFa) ? [...savedFa] : [...profile.defaultFa];

    const savedFdl = saved?.fdlByChassis?.[chassis] || {};
    const fdlMap: Record<string, string> = {};
    profile.fdlParams.forEach((p) => {
      fdlMap[p.id] = savedFdl[p.id] ?? p.defaultVal;
    });
    this.state.fdlSavedValues = { ...fdlMap };
    this.state.fdlValues = { ...fdlMap };
    this.state.interfaceType = profile.recommendedInterface;
    this.state.endpoint = profile.defaultIpOrPort;
    this.state.ediabasConfig = {
      ...this.state.ediabasConfig,
      interfaceMode: profile.recommendedInterface === 'ENET' ? 'ENET' : 'STD:OBD',
      remoteHost: profile.defaultIpOrPort.split(':')[0],
      port: profile.recommendedInterface === 'ENET' ? '6801' : '3000',
    };
  }

  private startVoltageTicker(): void {
    if (this.tickTimer !== null) return;
    this.tickTimer = window.setInterval(() => {
      const base =
        this.state.powerMode === 'running'
          ? 14.25
          : this.state.powerMode === 'psu'
          ? 13.8
          : this.state.kl15Ignition
          ? 12.28
          : 12.56;
      const jitter = (Math.random() - 0.5) * 0.08;
      this.state.voltageV = Math.round((base + jitter) * 100) / 100;
      this.emit();
    }, 1500);
  }

  getState(): BmwSuiteState {
    return this.state;
  }

  getProfile(): VehicleProfile {
    return VEHICLE_PROFILES[this.state.chassis];
  }

  getEffectiveEcu(ecuId: string): EcuInfo | undefined {
    const profile = this.getProfile();
    const base = profile.ecus.find((e) => e.id === ecuId);
    if (!base) return undefined;
    const ov = this.state.ecuOverrides[ecuId];
    if (!ov) return base;
    return {
      ...base,
      zbNumber: ov.zbNumber || base.zbNumber,
      swfl: ov.swfl || base.swfl,
    };
  }

  getEffectiveEcus(): EcuInfo[] {
    return this.getProfile().ecus.map((e) => this.getEffectiveEcu(e.id) || e);
  }

  getFaultsForEcu(ecuId: string): FaultCode[] {
    return this.state.faults.filter((f) => f.ecuId === ecuId);
  }

  getEcuHealth(ecuId: string): 'ok' | 'warning' | 'fault' | 'rebooting' | 'offline' {
    if (!this.state.connected || !this.state.kl15Ignition) return 'offline';
    if (this.state.ecuOverrides[ecuId]?.rebooting) return 'rebooting';
    const faults = this.getFaultsForEcu(ecuId);
    if (faults.some((f) => f.status === 'present')) return 'fault';
    if (faults.length > 0) return 'warning';
    return 'ok';
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn(this.state));
  }

  nowTime(): string {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }

  logTrace(
    sourceApp: EdiabasTraceEntry['sourceApp'],
    sgbd: string,
    job: string,
    args: string,
    status: EdiabasTraceEntry['status'],
    latencyMs: number,
    detail: string,
  ): void {
    const entry: EdiabasTraceEntry = {
      id: this.traceSeq++,
      timestamp: this.nowTime(),
      sourceApp,
      sgbd,
      job,
      args,
      status,
      latencyMs,
      detail,
    };
    this.state.ediabasTrace = [entry, ...this.state.ediabasTrace].slice(0, 200);
    this.state.activityLog = [
      { time: entry.timestamp, app: sourceApp, msg: `${sgbd}.${job} -> ${status}` },
      ...this.state.activityLog,
    ].slice(0, 80);
    this.emit();
  }

  clearTrace(): void {
    this.state.ediabasTrace = [];
    this.emit();
  }

  setChassis(chassis: ChassisCode): void {
    const saved = this.loadPersisted();
    this.state.ecuOverrides = {};
    this.hydrateVehicle(chassis, saved);
    const p = VEHICLE_PROFILES[chassis];
    this.logTrace('EDIABAS', 'IFHSRV32', 'switch_vehicle', chassis, 'OKAY', 45, `Loaded ${p.year} ${p.chassis} ${p.model} (${p.vin})`);
    this.savePersisted();
    this.emit();
  }

  setConnectionParams(interfaceType: InterfaceType, endpoint: string): void {
    this.state.interfaceType = interfaceType;
    this.state.endpoint = endpoint;
    this.state.ediabasConfig = {
      ...this.state.ediabasConfig,
      interfaceMode: interfaceType === 'ENET' ? 'ENET' : interfaceType === 'K+DCAN' ? 'STD:OBD' : 'REMOTE',
      remoteHost: endpoint.split(':')[0] || '169.254.128.42',
    };
    this.savePersisted();
    this.emit();
  }

  async toggleConnection(): Promise<void> {
    if (this.state.connected) {
      this.state.connected = false;
      this.logTrace('EDIABAS', 'IFHSRV32', 'ifhClose', '', 'OKAY', 10, 'Diagnostic session closed.');
      this.emit();
      return;
    }
    this.state.connecting = true;
    this.emit();
    await delay(650);
    this.state.connecting = false;
    this.state.connected = true;
    this.state.ediabasServerRunning = true;
    const p = this.getProfile();
    this.logTrace(
      'EDIABAS',
      'IFHSRV32',
      'ifhOpen',
      `${this.state.interfaceType}:${this.state.endpoint}`,
      'OKAY',
      68,
      `Connected to ${p.chassis} (${p.vin}) via ${this.state.interfaceType}`,
    );
    this.emit();
  }

  setPowerMode(mode: PowerSupplyMode): void {
    this.state.powerMode = mode;
    if (mode === 'running') {
      this.state.kl15Ignition = true;
      this.state.voltageV = 14.25;
    } else if (mode === 'psu') {
      this.state.voltageV = 13.8;
    } else {
      this.state.voltageV = this.state.kl15Ignition ? 12.28 : 12.56;
    }
    this.savePersisted();
    this.emit();
  }

  setIgnition(on: boolean): void {
    this.state.kl15Ignition = on;
    this.logTrace('EDIABAS', 'IFHSRV32', 'terminal_kl15', on ? 'ON' : 'OFF', 'OKAY', 12, `KL15 Ignition switched ${on ? 'ON' : 'OFF'}`);
    this.savePersisted();
    this.emit();
  }

  setThrottle(pct: number): void {
    this.state.activeThrottlePct = Math.max(0, Math.min(100, pct));
  }

  setEdiabasServerRunning(running: boolean): void {
    this.state.ediabasServerRunning = running;
    this.logTrace(
      'EDIABAS',
      'IFHSRV32',
      running ? 'service_start' : 'service_stop',
      `port=${this.state.ediabasConfig.port}`,
      running ? 'OKAY' : 'WARN',
      18,
      running ? 'EDIABAS IFHSRV32 daemon started.' : 'EDIABAS IFHSRV32 daemon stopped.',
    );
    this.emit();
  }

  updateEdiabasConfig(patch: Partial<EdiabasConfig>): void {
    this.state.ediabasConfig = { ...this.state.ediabasConfig, ...patch };
    this.savePersisted();
    this.emit();
  }

  clearFaults(ecuId?: string, sourceApp: EdiabasTraceEntry['sourceApp'] = 'ISTA+'): number {
    const before = this.state.faults.length;
    if (ecuId) {
      this.state.faults = this.state.faults.filter((f) => f.ecuId !== ecuId);
      const ecu = this.getEffectiveEcu(ecuId);
      const removed = before - this.state.faults.length;
      this.logTrace(sourceApp, ecu?.sgbd || ecuId, 'fs_loeschen', '', 'OKAY', 112, `Cleared ${removed} fault(s) from ${ecu?.name || ecuId}`);
      return removed;
    }
    this.state.faults = [];
    this.logTrace(sourceApp, 'ALL_ECU', 'fs_loeschen_all', '', 'OKAY', 420, `Cleared all ${before} fault code(s) across vehicle.`);
    return before;
  }

  restoreSampleFaults(): void {
    const p = this.getProfile();
    this.state.faults = p.initialFaults.map((f) => ({ ...f }));
    this.logTrace('ISTA+', 'SIM_ENGINE', 'inject_demo_dtcs', p.chassis, 'WARN', 15, `Re-seeded ${this.state.faults.length} simulated BMW DTCs.`);
    this.emit();
  }

  markVehicleTestComplete(): void {
    this.state.lastVehicleTestAt = this.nowTime();
    this.emit();
  }

  async triggerEcuReset(ecuId: string, sourceApp: EdiabasTraceEntry['sourceApp'] = 'Tool32'): Promise<void> {
    const ecu = this.getEffectiveEcu(ecuId);
    this.state.ecuOverrides = {
      ...this.state.ecuOverrides,
      [ecuId]: { ...this.state.ecuOverrides[ecuId], rebooting: true },
    };
    this.logTrace(sourceApp, ecu?.sgbd || ecuId, 'steuern_reset', '1', 'PENDING', 0, `UDS 0x11 0x01 hard reset sent to ${ecu?.name || ecuId}`);
    this.emit();
    await delay(1300);
    this.state.ecuOverrides = {
      ...this.state.ecuOverrides,
      [ecuId]: { ...this.state.ecuOverrides[ecuId], rebooting: false, lastResetAt: Date.now() },
    };
    this.logTrace(sourceApp, ecu?.sgbd || ecuId, 'steuern_reset', '1', 'OKAY', 1290, `${ecu?.name || ecuId} booted and responded OK.`);
    this.emit();
  }

  markBatteryRegistered(): void {
    this.state.ecuOverrides = {
      ...this.state.ecuOverrides,
      DME: { ...this.state.ecuOverrides.DME, batteryRegisteredAt: this.nowTime() },
    };
    this.emit();
  }

  applyEcuFlash(ecuId: string, newZb: string): void {
    const ecu = this.getEffectiveEcu(ecuId);
    const cleanZb = newZb.split(' ')[0];
    const nextSwfl = `${ecu?.swfl.split('-')[0] || '00001A00'}-${cleanZb.slice(-4)}.24.01`;
    this.state.ecuOverrides = {
      ...this.state.ecuOverrides,
      [ecuId]: {
        ...this.state.ecuOverrides[ecuId],
        zbNumber: cleanZb,
        swfl: nextSwfl,
      },
    };
    this.logTrace('WinKFP', ecu?.sgbd || ecuId, 'sg_prog_zb', cleanZb, 'OKAY', 4820, `Flashed ZB ${cleanZb} to ${ecu?.name || ecuId} & wrote UIF VIN=${this.getProfile().vin}`);
    this.savePersisted();
    this.emit();
  }

  addFaCode(code: string): boolean {
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{3}$/.test(clean)) return false;
    if (this.state.faCodes.includes(clean)) return false;
    this.state.faCodes = [...this.state.faCodes, clean].sort();
    this.logTrace('E-Sys', 'FA_EDITOR', 'salapa_add', clean, 'OKAY', 24, `Added VO element ${clean} to FA`);
    this.savePersisted();
    this.emit();
    return true;
  }

  removeFaCode(code: string): void {
    this.state.faCodes = this.state.faCodes.filter((c) => c !== code);
    this.logTrace('E-Sys', 'FA_EDITOR', 'salapa_remove', code, 'OKAY', 19, `Removed VO element ${code} from FA`);
    this.savePersisted();
    this.emit();
  }

  setFdlDraft(paramId: string, value: string): void {
    this.state.fdlValues = { ...this.state.fdlValues, [paramId]: value };
    this.emit();
  }

  getFdlDiffCount(ecuId?: string): number {
    const profile = this.getProfile();
    return profile.fdlParams
      .filter((p) => !ecuId || p.ecuId === ecuId)
      .filter((p) => this.state.fdlValues[p.id] !== this.state.fdlSavedValues[p.id]).length;
  }

  commitFdlCoding(ecuId: string): number {
    const profile = this.getProfile();
    let changed = 0;
    const nextSaved = { ...this.state.fdlSavedValues };
    profile.fdlParams
      .filter((p) => p.ecuId === ecuId)
      .forEach((p) => {
        if (this.state.fdlValues[p.id] !== nextSaved[p.id]) {
          nextSaved[p.id] = this.state.fdlValues[p.id];
          changed++;
        }
      });
    this.state.fdlSavedValues = nextSaved;
    this.state.lastCodingAt = this.nowTime();
    const ecu = this.getEffectiveEcu(ecuId);
    this.logTrace('E-Sys', ecu?.sgbd || ecuId, 'code_fdl', `${ecu?.cafd || ecuId}`, 'OKAY', 940, `Coded ${changed} FDL change(s) to ${ecu?.name || ecuId}`);
    this.savePersisted();
    this.emit();
    return changed;
  }

  resetFdlDraft(ecuId?: string): void {
    if (!ecuId) {
      this.state.fdlValues = { ...this.state.fdlSavedValues };
    } else {
      const next = { ...this.state.fdlValues };
      this.getProfile().fdlParams.filter((p) => p.ecuId === ecuId).forEach((p) => {
        next[p.id] = this.state.fdlSavedValues[p.id];
      });
      this.state.fdlValues = next;
    }
    this.emit();
  }

  async probeWebSerial(): Promise<string> {
    const nav = navigator as any;
    if (!nav.serial || typeof nav.serial.requestPort !== 'function') {
      return 'Web Serial API is not supported in this browser (use Chrome/Edge desktop for physical K+DCAN USB probe).';
    }
    try {
      const port = await nav.serial.requestPort();
      const info = port.getInfo ? port.getInfo() : {};
      const label = `USB Serial (VID:${(info.usbVendorId || 0).toString(16)} PID:${(info.usbProductId || 0).toString(16)})`;
      this.state.serialPortLabel = label;
      this.logTrace('EDIABAS', 'OBD.INI', 'serial_probe', label, 'OKAY', 80, `Detected physical USB adapter: ${label}`);
      this.emit();
      return `Detected: ${label}. (Full EDIABAS K-Line/ENET transport still uses Simulation Mode in-browser.)`;
    } catch (err: any) {
      return `Serial probe cancelled: ${err?.message || 'No port selected.'}`;
    }
  }

  async askGemini(prompt: string): Promise<string> {
    try {
      if (!this.geminiInstance) {
        const module = await import('../genaiProxy');
        const GoogleAIClass = module.GoogleGenAI;
        this.geminiInstance = new GoogleAIClass({ apiKey: 'server-side' });
      }
      const res = await this.geminiInstance.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { temperature: 0.4 },
      });
      return res?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || 'No response received.';
    } catch (err: any) {
      return `AI Error: ${err?.message || 'Could not reach Gemini service.'}`;
    }
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const bmwState = new BmwStateStore();
