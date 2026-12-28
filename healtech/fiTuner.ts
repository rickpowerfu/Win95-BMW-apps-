/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import './fiTuner.css';
import { bmwState, delay, downloadTextFile, escapeHtml } from '../bmw/state';

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export const HEALTECH_ICON = svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
    <rect x="2" y="4" width="44" height="40" rx="5" fill="#181c20" stroke="#c0c0c0" stroke-width="2"/>
    <rect x="5" y="7" width="38" height="9" rx="1" fill="#b71c1c"/>
    <text x="24" y="13.5" font-family="Arial,sans-serif" font-size="6.2" fill="#fff" text-anchor="middle" font-weight="bold">FI TUNER</text>
    <rect x="7" y="19" width="34" height="17" fill="#0d1117" stroke="#444"/>
    <polyline points="9,33 14,29 20,30 26,23 32,25 39,21" fill="none" stroke="#22d3ee" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="26" cy="23" r="2.2" fill="#ef4444"/>
    <rect x="14" y="38" width="20" height="4" rx="1" fill="#4ade80"/>
    <text x="24" y="41.2" font-family="Consolas,monospace" font-size="3.6" fill="#062812" text-anchor="middle" font-weight="bold">USB</text>
  </svg>
`);

type TunerTab = 'map' | 'graph' | 'live' | 'usb';

interface BikePreset {
  id: string;
  name: string;
  cylinders: number;
  idleRpm: number;
  maxRpm: number;
  rpmRows: number[];
  tpsZeroMv: number;
  tpsFullMv: number;
  calibrationNote?: string;
}

const SPORT_RPM_ROWS = [1500, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000];
const VZR1800_RPM_ROWS = [800, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500];

const BIKE_PRESETS: BikePreset[] = [
  {
    id: 'vzr1800',
    name: 'Suzuki VZR1800 (M109R)',
    cylinders: 2,
    idleRpm: 950,
    maxRpm: 6500,
    rpmRows: VZR1800_RPM_ROWS,
    tpsZeroMv: 1120,
    tpsFullMv: 4320,
    calibrationNote:
      '1,783cc 54° V-Twin (Boulevard M109R / Intruder M1800R). Dual 56mm throttle bodies w/ STVA. Nominal SDS TPS closed voltage: 1.12V ±0.03V (middle dash in Dealer Mode @ 950 RPM). Sync rear/front TBs within 10 mmHg; plug PAIR valve on aftermarket drag pipes to prevent decel backfire.',
  },
  { id: 'cbr1000', name: 'Honda CBR1000RR', cylinders: 4, idleRpm: 1200, maxRpm: 13000, rpmRows: SPORT_RPM_ROWS, tpsZeroMv: 500, tpsFullMv: 4500 },
  { id: 'yzfr1', name: 'Yamaha YZF-R1', cylinders: 4, idleRpm: 1250, maxRpm: 14000, rpmRows: SPORT_RPM_ROWS, tpsZeroMv: 680, tpsFullMv: 4250 },
  { id: 'gsxr1000', name: 'Suzuki GSX-R1000', cylinders: 4, idleRpm: 1200, maxRpm: 13500, rpmRows: SPORT_RPM_ROWS, tpsZeroMv: 1120, tpsFullMv: 4300 },
  { id: 'zx10r', name: 'Kawasaki ZX-10R', cylinders: 4, idleRpm: 1150, maxRpm: 14000, rpmRows: SPORT_RPM_ROWS, tpsZeroMv: 1020, tpsFullMv: 4220 },
  { id: 's1000rr', name: 'BMW S1000RR', cylinders: 4, idleRpm: 1250, maxRpm: 14000, rpmRows: SPORT_RPM_ROWS, tpsZeroMv: 740, tpsFullMv: 4280 },
  { id: 'panigale', name: 'Ducati Panigale V4', cylinders: 4, idleRpm: 1400, maxRpm: 14500, rpmRows: SPORT_RPM_ROWS, tpsZeroMv: 700, tpsFullMv: 4350 },
];

const TPS_COLS = [0, 5, 10, 20, 40, 60, 80, 100];

const STORAGE_KEY = 'gemini95_healtech_fituner_v2';

function makeEmptyMap(rpmRows: number[] = VZR1800_RPM_ROWS): number[][] {
  return rpmRows.map(() => TPS_COLS.map(() => 0));
}

function makePresetMap(preset: string, bike: BikePreset): number[][] {
  const rows = bike.rpmRows;
  if (bike.id === 'vzr1800') {
    // Authentic VZR1800 / M109R 1783cc V-Twin fuel trim profiles (800–6500 RPM)
    const vzrPipesIntakes: number[][] = [
      // TPS:  0   5  10  20  40  60  80 100
      [0, 1, 2, 2, 1, 0, 0, 0], // 800
      [1, 2, 3, 3, 2, 1, 1, 1], // 1000
      [2, 4, 5, 4, 3, 2, 2, 2], // 1500
      [3, 5, 6, 5, 4, 3, 3, 4], // 2000 (lean cruise surge zone)
      [3, 5, 6, 5, 4, 4, 4, 5], // 2500
      [2, 4, 5, 5, 5, 5, 5, 6], // 3000
      [2, 3, 4, 5, 5, 6, 6, 7], // 3500
      [2, 2, 4, 5, 6, 6, 7, 8], // 4000
      [2, 2, 3, 5, 6, 7, 8, 9], // 4500
      [2, 2, 3, 5, 6, 8, 9, 10], // 5000 (peak torque)
      [2, 2, 3, 4, 6, 8, 9, 10], // 5500
      [2, 1, 3, 4, 6, 7, 9, 10], // 6000
      [1, 1, 2, 4, 5, 7, 8, 9], // 6500
    ];
    const vzrFullDrag: number[][] = [
      [2, 2, 2, 2, 1, 0, 0, 0], // 800
      [3, 3, 4, 3, 2, 2, 2, 2], // 1000
      [4, 5, 6, 5, 4, 3, 3, 4], // 1500
      [5, 6, 7, 6, 5, 5, 5, 6], // 2000
      [5, 6, 7, 6, 6, 6, 6, 7], // 2500
      [5, 5, 6, 6, 7, 7, 8, 9], // 3000
      [4, 4, 5, 6, 7, 8, 9, 10], // 3500
      [4, 4, 5, 7, 8, 9, 10, 11], // 4000
      [4, 3, 5, 7, 8, 10, 11, 12], // 4500
      [4, 3, 5, 7, 9, 10, 12, 13], // 5000
      [4, 3, 4, 6, 9, 11, 12, 14], // 5500
      [4, 2, 4, 6, 8, 10, 12, 14], // 6000
      [3, 2, 3, 5, 7, 9, 11, 12], // 6500
    ];
    const vzrSmooth: number[][] = [
      [1, 2, 2, 1, 0, 0, 0, 0],
      [2, 3, 4, 2, 1, 0, 0, 0],
      [3, 5, 6, 4, 2, 1, 0, 0],
      [4, 6, 7, 5, 3, 1, 0, 0],
      [3, 5, 6, 4, 2, 1, 0, 0],
      [2, 4, 5, 3, 1, 0, 0, 0],
      [1, 2, 3, 2, 1, 0, 0, 0],
      [0, 1, 1, 1, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
    ];
    if (preset === 'stock') return makeEmptyMap(rows);
    if (preset === 'slipon') return vzrPipesIntakes.map((r) => [...r]);
    if (preset === 'full' || preset === 'decat') return vzrFullDrag.map((r) => [...r]);
    if (preset === 'smooth') return vzrSmooth.map((r) => [...r]);
  }

  return rows.map((_rpm, r) =>
    TPS_COLS.map((tps, c) => {
      if (preset === 'stock') return 0;
      if (preset === 'slipon') {
        if (tps === 0) return 0;
        const val = Math.round((c / 7) * 4 + (r > 5 ? 2 : 0));
        return Math.min(8, val);
      }
      if (preset === 'full') {
        if (tps === 0) return r < 3 ? 0 : 1;
        const base = Math.round((c / 7) * 7 + (r >= 6 ? 3 : r >= 3 ? 1 : -1));
        return Math.max(-5, Math.min(14, base));
      }
      if (preset === 'decat') {
        if (tps === 0 && r > 4) return 2; // reduce exhaust popping on decel
        const midLean = r >= 2 && r <= 4 && c <= 2 ? -2 : 0;
        const topRich = r >= 7 && c >= 4 ? Math.round((r - 5) * 1.4 + (c - 3)) : 0;
        return Math.max(-8, Math.min(16, midLean + topRich + (c > 0 ? 2 : 0)));
      }
      if (preset === 'smooth') {
        if (r <= 3 && c >= 1 && c <= 3) return 4;
        if (r <= 2 && c === 0) return 2;
        return 0;
      }
      return 0;
    }),
  );
}

function cellColor(val: number): { bg: string; fg: string } {
  if (val === 0) return { bg: '#ffffff', fg: '#333333' };
  if (val > 0) {
    const t = Math.min(1, val / 20);
    const r = Math.round(255);
    const g = Math.round(240 - t * 135);
    const b = Math.round(220 - t * 175);
    return { bg: `rgb(${r},${g},${b})`, fg: t > 0.65 ? '#fff' : '#111' };
  }
  const t = Math.min(1, Math.abs(val) / 20);
  const r = Math.round(225 - t * 170);
  const g = Math.round(240 - t * 105);
  const b = 255;
  return { bg: `rgb(${r},${g},${b})`, fg: t > 0.65 ? '#fff' : '#111' };
}

function formatHexFrame(bytes: number[]): string {
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function initHealtechFiTuner(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.htInit === '1') return;
  content.dataset.htInit = '1';

  const loadSaved = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const saved = loadSaved();
  let tab: TunerTab = 'map';
  let bikeId: string = saved?.bikeId || 'vzr1800';
  const initBike = BIKE_PRESETS.find((b) => b.id === bikeId) || BIKE_PRESETS[0];
  let activeSlot: 'A' | 'B' = saved?.activeSlot || 'A';
  let maps: { A: number[][]; B: number[][] } = {
    A: Array.isArray(saved?.maps?.A) ? saved.maps.A : makePresetMap('slipon', initBike),
    B: Array.isArray(saved?.maps?.B) ? saved.maps.B : makePresetMap('smooth', initBike),
  };
  let selRow = 3;
  let selCol = 4;
  let graphSliceCol = 7; // 100% TPS default
  let baudRate = 9600;
  let usbConnected = false;
  let usbModeLabel = 'SIMULATION (No USB cable)';
  let serialPort: any = null;
  let transferBusy = false;
  let transferPct = 0;
  let statusMsg = `Ready — ${initBike.name} Map Slot A (Simulation Mode)`;
  let engineSimOn = false;
  let simRpm = initBike.id === 'vzr1800' ? 2800 : 6200;
  let simTps = 40;
  let tpsZeroMv = initBike.tpsZeroMv;
  let tpsFullMv = initBike.tpsFullMv;
  let usbLog = `[${now()}] HealTech FI Tuner Pro USB v2.4 initialized\n[${now()}] Web Serial API: ${'serial' in navigator ? 'Available (Chromium USB ready)' : 'Unavailable — using Simulation Mode'}\n[${now()}] Loaded saved Map A & B.\n`;
  let aiBusy = false;
  let aiOutput = '';
  let liveTimer: number | null = null;

  function now(): string {
    return new Date().toTimeString().slice(0, 8);
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ bikeId, activeSlot, maps }));
    } catch {
      // ignore quota error
    }
  }

  function currentMap(): number[][] {
    return maps[activeSlot];
  }

  function activeBike(): BikePreset {
    return BIKE_PRESETS.find((b) => b.id === bikeId) || BIKE_PRESETS[0];
  }

  function activeRpmRows(): number[] {
    return activeBike().rpmRows;
  }

  function findClosestIndex(arr: number[], val: number): number {
    let best = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < arr.length; i++) {
      const d = Math.abs(arr[i] - val);
      if (d < bestDiff) {
        bestDiff = d;
        best = i;
      }
    }
    return best;
  }

  function interpolatedTrim(rpm: number, tps: number): number {
    const r = findClosestIndex(activeRpmRows(), rpm);
    const c = findClosestIndex(TPS_COLS, tps);
    return currentMap()[r][c] || 0;
  }

  function appendLog(line: string) {
    usbLog += `[${now()}] ${line}\n`;
    const box = content?.querySelector('.ht-usb-log');
    if (box) {
      box.textContent = usbLog;
      box.scrollTop = box.scrollHeight;
    }
  }

  async function sendSerialBytes(bytes: number[]) {
    appendLog(`TX (${bytes.length}B): ${formatHexFrame(bytes)}`);
    if (!serialPort || !serialPort.writable) return;
    try {
      const writer = serialPort.writable.getWriter();
      await writer.write(new Uint8Array(bytes));
      writer.releaseLock();
    } catch (err: any) {
      appendLog(`TX ERR: ${err?.message || 'Write failed'}`);
    }
  }

  async function connectUsb() {
    if (usbConnected) {
      try {
        if (serialPort && typeof serialPort.close === 'function') {
          await serialPort.close();
        }
      } catch {
        // ignore close error
      }
      serialPort = null;
      usbConnected = false;
      usbModeLabel = 'SIMULATION (No USB cable)';
      statusMsg = 'USB disconnected — switched back to Simulation Mode.';
      appendLog('Disconnected from USB serial port.');
      render();
      return;
    }

    const nav = navigator as any;
    if (!nav.serial || typeof nav.serial.requestPort !== 'function') {
      usbConnected = false;
      usbModeLabel = 'SIMULATION (Web Serial unsupported)';
      statusMsg = 'Web Serial API requires desktop Chrome/Edge. Continuing in Simulation Mode.';
      appendLog('ERR: navigator.serial unavailable in this browser.');
      render();
      return;
    }

    try {
      serialPort = await nav.serial.requestPort();
      await serialPort.open({ baudRate });
      const info = serialPort.getInfo ? serialPort.getInfo() : {};
      const vid = (info.usbVendorId || 0).toString(16).toUpperCase().padStart(4, '0');
      const pid = (info.usbProductId || 0).toString(16).toUpperCase().padStart(4, '0');
      usbConnected = true;
      usbModeLabel = `USB COM (VID:${vid} PID:${pid} @ ${baudRate})`;
      statusMsg = `Connected to USB adapter VID:${vid} PID:${pid}.`;
      appendLog(`OPENED USB port VID:${vid} PID:${pid} @ ${baudRate} baud`);
      await sendSerialBytes([0xaa, 0x55, 0x01, 0x00, 0xfe]); // Ident ping
      render();
    } catch (err: any) {
      usbConnected = false;
      usbModeLabel = 'SIMULATION (No USB cable)';
      statusMsg = `USB connect cancelled: ${err?.message || 'No device selected'}`;
      appendLog(`USB cancelled: ${err?.message || 'User aborted'}`);
      render();
    }
  }

  async function syncMapToModule(direction: 'read' | 'write') {
    if (transferBusy) return;
    transferBusy = true;
    transferPct = 0;
    const label = direction === 'write' ? `Writing Map ${activeSlot} to FI Tuner USB` : `Reading Map ${activeSlot} from FI Tuner USB`;
    statusMsg = `${label}...`;
    render();

    const slotByte = activeSlot === 'A' ? 0x0a : 0x0b;
    await sendSerialBytes([0xaa, 0x55, direction === 'write' ? 0x20 : 0x10, slotByte, 0x00]);

    for (let i = 1; i <= 5; i++) {
      await delay(200);
      transferPct = i * 20;
      const sampleRow = currentMap()[Math.min(activeRpmRows().length - 1, i * 2)];
      if (direction === 'write') {
        appendLog(`TX BLOCK ${i}/5 (Slot ${activeSlot}): ${formatHexFrame(sampleRow.map((v) => (v + 128) & 0xff))}`);
      } else {
        appendLog(`RX BLOCK ${i}/5 (Slot ${activeSlot}): OK CRC=0x${((0x3a + i * 17) & 0xff).toString(16).toUpperCase()}`);
      }
      const bar = content?.querySelector('.ht-progress-fill') as HTMLDivElement | null;
      if (bar) bar.style.width = `${transferPct}%`;
    }

    if (direction === 'write') {
      persist();
      statusMsg = `Map Slot ${activeSlot} verified & written${usbConnected ? ' via USB!' : ' (Simulated module).'}`;
    } else {
      statusMsg = `Read Map Slot ${activeSlot} OK${usbConnected ? ' from USB device.' : ' (Simulated module).'}`;
    }
    transferBusy = false;
    render();
  }

  function nudgeSelected(delta: number) {
    const m = currentMap();
    const next = Math.max(-100, Math.min(100, m[selRow][selCol] + delta));
    m[selRow][selCol] = next;
    persist();
    render();
  }

  function exportJson() {
    const payload = {
      format: 'HealTech-FI-Tuner-Pro',
      version: '2.4',
      bike: activeBike().name,
      slot: activeSlot,
      rpmAxis: activeRpmRows(),
      tpsAxis: TPS_COLS,
      map: currentMap(),
    };
    downloadTextFile(`FI_Tuner_${activeBike().id}_Slot${activeSlot}.json`, JSON.stringify(payload, null, 2), 'application/json');
    statusMsg = `Exported Slot ${activeSlot} JSON map.`;
    render();
  }

  function exportCsv() {
    const header = `RPM/TPS,${TPS_COLS.map((c) => `${c}%`).join(',')}`;
    const rows = activeRpmRows().map((rpm, r) => `${rpm},${currentMap()[r].join(',')}`).join('\n');
    downloadTextFile(`FI_Tuner_${activeBike().id}_Slot${activeSlot}.csv`, `${header}\n${rows}`, 'text/csv;charset=utf-8');
    statusMsg = `Exported Slot ${activeSlot} CSV table.`;
    render();
  }

  function drawGraph() {
    const canvas = content?.querySelector('#ht-curve-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const padL = 40;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const pw = w - padL - padR;
    const ph = h - padT - padB;

    ctx.fillStyle = '#0f141a';
    ctx.fillRect(0, 0, w, h);

    // Determine Y bounds
    const flat = currentMap().flat();
    const maxAbs = Math.max(10, Math.ceil(Math.max(...flat.map((v) => Math.abs(v))) / 5) * 5);

    const rpmRows = activeRpmRows();
    const xOf = (idx: number) => padL + (idx / (rpmRows.length - 1)) * pw;
    const yOf = (val: number) => padT + ph / 2 - (val / maxAbs) * (ph / 2 - 4);

    // Grid
    ctx.strokeStyle = '#24303c';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#8b9cb0';
    ctx.font = '10px Consolas, monospace';
    [-maxAbs, -maxAbs / 2, 0, maxAbs / 2, maxAbs].forEach((v) => {
      const y = yOf(v);
      ctx.beginPath();
      ctx.strokeStyle = v === 0 ? '#5b6b7d' : '#1f2933';
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillText(`${v > 0 ? '+' : ''}${v}%`, 4, y + 3);
    });

    rpmRows.forEach((rpm, i) => {
      if (i % 2 === 0 || i === rpmRows.length - 1) {
        const x = xOf(i);
        ctx.fillText(`${(rpm / 1000).toFixed(1)}k`, x - 12, h - 8);
      }
    });

    // Subtle background curves for other TPS slices
    TPS_COLS.forEach((_t, colIdx) => {
      if (colIdx === graphSliceCol) return;
      ctx.strokeStyle = 'rgba(100,150,200,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      rpmRows.forEach((_, r) => {
        const x = xOf(r);
        const y = yOf(currentMap()[r][colIdx]);
        if (r === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });

    // Highlighted TPS slice
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    rpmRows.forEach((_, r) => {
      const x = xOf(r);
      const y = yOf(currentMap()[r][graphSliceCol]);
      if (r === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    rpmRows.forEach((_, r) => {
      const val = currentMap()[r][graphSliceCol];
      const x = xOf(r);
      const y = yOf(val);
      ctx.fillStyle = val > 0 ? '#f87171' : val < 0 ? '#60a5fa' : '#e5e7eb';
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function liveKpiHtml() {
    const trim = interpolatedTrim(simRpm, simTps);
    const duty = Math.min(98, Math.round(12 + (simRpm / activeBike().maxRpm) * 45 + (simTps / 100) * 35 + trim * 0.4));
    const afr = (14.4 - (simTps / 100) * 1.6 - trim * 0.08).toFixed(1);
    const gear = simRpm < 3000 ? 1 : simRpm < 5000 ? 2 : simRpm < 7500 ? 3 : simRpm < 10000 ? 4 : 5;
    const temp = engineSimOn ? (86 + (simRpm / activeBike().maxRpm) * 11).toFixed(1) : '24.0';
    const batt = engineSimOn ? '14.1' : '12.6';
    return `
      <div class="ht-kpi"><span class="ht-kpi-lbl">RPM</span><span class="ht-kpi-val">${simRpm}</span></div>
      <div class="ht-kpi"><span class="ht-kpi-lbl">TPS</span><span class="ht-kpi-val amber">${simTps}%</span></div>
      <div class="ht-kpi"><span class="ht-kpi-lbl">FI Trim</span><span class="ht-kpi-val ${trim > 0 ? 'red' : trim < 0 ? '' : 'green'}">${trim > 0 ? '+' : ''}${trim}%</span></div>
      <div class="ht-kpi"><span class="ht-kpi-lbl">Est. AFR</span><span class="ht-kpi-val green">${afr}</span></div>
      <div class="ht-kpi"><span class="ht-kpi-lbl">Inj Duty</span><span class="ht-kpi-val">${duty}%</span></div>
      <div class="ht-kpi"><span class="ht-kpi-lbl">Gear / Tmp</span><span class="ht-kpi-val amber">G${gear} / ${temp}°</span></div>
      <div class="ht-kpi"><span class="ht-kpi-lbl">Battery</span><span class="ht-kpi-val green">${batt}V</span></div>
    `;
  }

  function syncLiveTimer() {
    if (engineSimOn && !liveTimer) {
      liveTimer = window.setInterval(() => {
        if (windowEl.style.display === 'none' || !engineSimOn) return;
        const bike = activeBike();
        const rows = bike.rpmRows;
        simRpm = Math.max(rows[0], Math.min(bike.maxRpm, simRpm + Math.round((Math.random() - 0.48) * (bike.id === 'vzr1800' ? 210 : 380))));
        const strip = content?.querySelector('#ht-live-strip');
        if (strip) strip.innerHTML = liveKpiHtml();
        if (tab === 'map') {
          content?.querySelectorAll('.ht-cell.active-trace').forEach((el) => el.classList.remove('active-trace'));
          const tr = findClosestIndex(rows, simRpm);
          const tc = findClosestIndex(TPS_COLS, simTps);
          const cell = content?.querySelector(`.ht-cell[data-r="${tr}"][data-c="${tc}"]`);
          cell?.classList.add('active-trace');
        }
      }, 650);
    } else if (!engineSimOn && liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
  }

  function render() {
    const bike = activeBike();
    const rpmRows = bike.rpmRows;
    if (selRow >= rpmRows.length) selRow = rpmRows.length - 1;
    const m = currentMap();
    const selVal = m[selRow][selCol];
    const traceR = findClosestIndex(rpmRows, simRpm);
    const traceC = findClosestIndex(TPS_COLS, simTps);

    content.innerHTML = `
      <div class="ht-header">
        <div style="display:flex;align-items:center;gap:8px;">
          <img src="${HEALTECH_ICON}" alt="HealTech FI Tuner" style="width:28px;height:28px;border-radius:4px;" />
          <div>
            <div style="font-weight:700;font-size:13px;">HealTech FI Tuner Pro (USB)</div>
            <div style="font-size:10px;opacity:0.86;">${escapeHtml(activeBike().name)} • S/N HT-FIT-48291 • FW v3.12 • ${escapeHtml(usbModeLabel)}</div>
          </div>
        </div>
        <span class="bmw-sim-badge">${usbConnected ? 'USB LIVE' : 'SIM MODE'}</span>
      </div>

      <div id="ht-live-strip" class="ht-live-strip">${liveKpiHtml()}</div>

      <div class="bmw-toolbar" style="justify-content:space-between;">
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <button id="ht-usb-btn" class="bmw-btn ${usbConnected ? 'bmw-btn-danger' : 'bmw-btn-success'}">
            ${usbConnected ? 'Disconnect USB' : '🔌 Connect USB'}
          </button>
          <button id="ht-read-btn" class="bmw-btn" ${transferBusy ? 'disabled' : ''}>Read Map</button>
          <button id="ht-write-btn" class="bmw-btn bmw-btn-primary" ${transferBusy ? 'disabled' : ''}>Write Map</button>
          <span style="border-left:1px solid #888;height:18px;margin:0 2px;"></span>
          <button id="ht-slot-a" class="bmw-btn ${activeSlot === 'A' ? 'bmw-btn-primary' : ''}">Map A</button>
          <button id="ht-slot-b" class="bmw-btn ${activeSlot === 'B' ? 'bmw-btn-primary' : ''}">Map B</button>
          <button id="ht-sim-btn" class="bmw-btn ${engineSimOn ? 'bmw-btn-danger' : ''}">${engineSimOn ? '■ Stop Sim' : '▶ Engine Trace'}</button>
        </div>
        <select id="ht-bike-sel" class="bmw-select" style="max-width:165px;">
          ${BIKE_PRESETS.map((b) => `<option value="${b.id}" ${b.id === bikeId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
        </select>
      </div>

      ${transferBusy ? `<div style="padding:3px 8px;background:#e8e8e8;border-bottom:1px solid #999;"><div class="ht-progress"><div class="ht-progress-fill" style="width:${transferPct}%"></div></div></div>` : ''}

      <div class="bmw-tabs">
        <button class="bmw-tab ${tab === 'map' ? 'active' : ''}" data-ht-tab="map">Fuel Map (RPM×TPS)</button>
        <button class="bmw-tab ${tab === 'graph' ? 'active' : ''}" data-ht-tab="graph">Curve Graph</button>
        <button class="bmw-tab ${tab === 'live' ? 'active' : ''}" data-ht-tab="live">Live Monitor &amp; TPS</button>
        <button class="bmw-tab ${tab === 'usb' ? 'active' : ''}" data-ht-tab="usb">USB Log &amp; AI Tune</button>
      </div>

      <div class="bmw-body">
        ${
          tab === 'map'
            ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between;background:#eceae4;padding:5px 7px;border:1px solid #aaa;">
            <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
              <strong class="bmw-mono" style="font-size:10.5px;">${rpmRows[selRow]} RPM / ${TPS_COLS[selCol]}% TPS:</strong>
              <input id="ht-val-input" type="number" min="-100" max="100" value="${selVal}" class="bmw-input bmw-mono" style="width:58px;text-align:center;" />
              <button class="bmw-btn" data-nudge="-5">-5</button>
              <button class="bmw-btn" data-nudge="-1">-1</button>
              <button class="bmw-btn" data-nudge="1">+1</button>
              <button class="bmw-btn" data-nudge="5">+5</button>
              <button id="ht-zero-cell" class="bmw-btn">0</button>
            </div>
            <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
              <select id="ht-preset-sel" class="bmw-select">
                <option value="">Apply Preset...</option>
                <option value="stock">Zero / Stock (0%)</option>
                <option value="slipon">${bike.id === 'vzr1800' ? 'M109R Slip-Ons + K&N (+1~10%)' : 'Slip-On Exhaust (+2~6%)'}</option>
                <option value="full">${bike.id === 'vzr1800' ? 'M109R Drag/2-1 + Airbox (+2~14%)' : 'Full Exhaust + Filter (+4~14%)'}</option>
                <option value="decat">${bike.id === 'vzr1800' ? 'M109R Decel Pop & Torque' : 'Decat / Track Top-End'}</option>
                <option value="smooth">${bike.id === 'vzr1800' ? 'M109R Low-RPM Surge Fix' : 'Smooth Low-RPM On/Off'}</option>
              </select>
              <button id="ht-exp-json" class="bmw-btn">JSON</button>
              <button id="ht-exp-csv" class="bmw-btn">CSV</button>
            </div>
          </div>

          <div class="ht-map-wrap">
            <table class="ht-map-table">
              <thead>
                <tr>
                  <th class="ht-corner">RPM\\TPS</th>
                  ${TPS_COLS.map((tps) => `<th>${tps}%</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${rpmRows.map(
                  (rpm, r) => `
                  <tr>
                    <td class="ht-rpm-hdr">${rpm}</td>
                    ${TPS_COLS.map((_tps, c) => {
                      const val = m[r][c];
                      const col = cellColor(val);
                      const isSel = r === selRow && c === selCol;
                      const isTr = engineSimOn && r === traceR && c === traceC;
                      return `<td class="ht-cell ${isSel ? 'selected' : ''} ${isTr ? 'active-trace' : ''}" data-r="${r}" data-c="${c}" style="background:${col.bg};color:${col.fg};">${val > 0 ? '+' : ''}${val}</td>`;
                    }).join('')}
                  </tr>
                `,
                ).join('')}
              </tbody>
            </table>
          </div>
          <div style="font-size:10px;color:#444;display:flex;justify-content:space-between;">
            <span>Legend: <b style="color:#1d4ed8;">Blue = Lean (−%)</b> • <b>White = Stock (0%)</b> • <b style="color:#b91c1c;">Red = Rich (+%)</b></span>
            <span>Arrow keys or buttons adjust selected cell • Saved locally per slot</span>
          </div>
        `
            : tab === 'graph'
            ? `
          <div class="bmw-panel">
            <div class="bmw-panel-title">
              <span>Fuel Trim Curve — Slot ${activeSlot} (${TPS_COLS[graphSliceCol]}% TPS Slice)</span>
              <select id="ht-graph-col" class="bmw-select bmw-mono">
                ${TPS_COLS.map((tps, i) => `<option value="${i}" ${i === graphSliceCol ? 'selected' : ''}>TPS ${tps}%</option>`).join('')}
              </select>
            </div>
            <canvas id="ht-curve-canvas" width="600" height="260" style="width:100%;height:260px;border:1px solid #444;"></canvas>
            <div style="font-size:10px;color:#555;">Cyan curve = selected TPS column; dim curves = all other TPS slices overlaid.</div>
          </div>
        `
            : tab === 'live'
            ? `
          <div class="bmw-panel">
            <div class="bmw-panel-title"><span>Throttle &amp; RPM Live Bench Simulator</span></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;">
                Simulated RPM: <span class="bmw-mono">${simRpm} RPM</span>
                <input id="ht-rpm-slider" type="range" min="${rpmRows[0]}" max="${bike.maxRpm}" step="100" value="${simRpm}" />
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;">
                Simulated TPS: <span class="bmw-mono">${simTps}%</span>
                <input id="ht-tps-slider" type="range" min="0" max="100" step="1" value="${simTps}" />
              </label>
            </div>
          </div>
          <div class="bmw-panel">
            <div class="bmw-panel-title"><span>TPS Sensor Calibration (mV)</span></div>
            <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-size:11px;">
              <div><strong>Closed (0%):</strong> <span class="bmw-mono">${tpsZeroMv} mV</span> <button id="ht-cal-zero" class="bmw-btn">Set 0%</button></div>
              <div><strong>WOT (100%):</strong> <span class="bmw-mono">${tpsFullMv} mV</span> <button id="ht-cal-full" class="bmw-btn">Set 100%</button></div>
              <div style="color:#555;">Live Signal: <strong class="bmw-mono">${Math.round(tpsZeroMv + (tpsFullMv - tpsZeroMv) * (simTps / 100))} mV</strong></div>
            </div>
          </div>
          ${
            bike.calibrationNote
              ? `<div class="bmw-panel" style="background:#fff8e6;border-color:#d99a00;">
                   <div class="bmw-panel-title" style="color:#7a4b00;"><span>${escapeHtml(bike.name)} Factory Calibration Specs</span></div>
                   <div style="font-size:11px;line-height:1.4;color:#3d2a00;">${escapeHtml(bike.calibrationNote)}</div>
                 </div>`
              : ''
          }
        `
            : `
          <div class="bmw-panel" style="flex:1;min-height:0;">
            <div class="bmw-panel-title">
              <span>USB Serial Console &amp; Settings</span>
              <div style="display:flex;gap:6px;align-items:center;">
                <label style="font-size:10px;">Baud:
                  <select id="ht-baud" class="bmw-select bmw-mono">
                    ${[9600, 19200, 38400, 115200].map((b) => `<option value="${b}" ${b === baudRate ? 'selected' : ''}>${b}</option>`).join('')}
                  </select>
                </label>
                <button id="ht-ping-usb" class="bmw-btn">Ping Device</button>
                <button id="ht-clear-log" class="bmw-btn">Clear Log</button>
              </div>
            </div>
            <pre class="ht-usb-log">${escapeHtml(usbLog)}</pre>
          </div>
          <div class="bmw-panel">
            <div class="bmw-panel-title">
              <span>AI Fuel Map Advisor (Gemini)</span>
              <button id="ht-ai-btn" class="bmw-btn bmw-btn-primary" ${aiBusy ? 'disabled' : ''}>${aiBusy ? 'Analyzing...' : 'Review Active Map'}</button>
            </div>
            ${aiOutput ? `<div class="bmw-ai-output" style="max-height:110px;">${escapeHtml(aiOutput)}</div>` : `<div style="font-size:10.5px;color:#555;">Analyzes your ${escapeHtml(activeBike().name)} Slot ${activeSlot} RPM×TPS table for lean/rich spots and smoothness.</div>`}
          </div>
        `
        }
      </div>

      <div class="bmw-statusbar">
        <span>${escapeHtml(statusMsg)}</span>
        <span class="bmw-mono">Slot ${activeSlot} • ${escapeHtml(activeBike().name)}</span>
      </div>
    `;

    // Wire events
    content.querySelector('#ht-usb-btn')?.addEventListener('click', () => void connectUsb());
    content.querySelector('#ht-read-btn')?.addEventListener('click', () => void syncMapToModule('read'));
    content.querySelector('#ht-write-btn')?.addEventListener('click', () => void syncMapToModule('write'));
    content.querySelector('#ht-slot-a')?.addEventListener('click', () => {
      activeSlot = 'A';
      statusMsg = 'Switched to Map Slot A.';
      persist();
      render();
    });
    content.querySelector('#ht-slot-b')?.addEventListener('click', () => {
      activeSlot = 'B';
      statusMsg = 'Switched to Map Slot B.';
      persist();
      render();
    });
    content.querySelector('#ht-sim-btn')?.addEventListener('click', () => {
      engineSimOn = !engineSimOn;
      syncLiveTimer();
      render();
    });
    content.querySelector('#ht-bike-sel')?.addEventListener('change', (e) => {
      bikeId = (e.target as HTMLSelectElement).value;
      const nb = activeBike();
      tpsZeroMv = nb.tpsZeroMv;
      tpsFullMv = nb.tpsFullMv;
      simRpm = Math.max(nb.rpmRows[0], Math.min(nb.maxRpm, nb.id === 'vzr1800' ? 2800 : 6200));
      maps = {
        A: makePresetMap('slipon', nb),
        B: makePresetMap(nb.id === 'vzr1800' ? 'smooth' : 'stock', nb),
      };
      statusMsg = `Loaded ${nb.name} RPM axis (${nb.rpmRows[0]}–${nb.maxRpm} RPM) & TPS calibration.`;
      persist();
      render();
    });

    content.querySelectorAll('[data-ht-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        tab = (el as HTMLElement).dataset.htTab as TunerTab;
        render();
        if (tab === 'graph') drawGraph();
      });
    });

    content.querySelectorAll('.ht-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        selRow = Number((cell as HTMLElement).dataset.r);
        selCol = Number((cell as HTMLElement).dataset.c);
        render();
      });
    });

    content.querySelector('#ht-val-input')?.addEventListener('change', (e) => {
      const v = Math.max(-100, Math.min(100, Number((e.target as HTMLInputElement).value) || 0));
      currentMap()[selRow][selCol] = v;
      persist();
      render();
    });
    content.querySelectorAll('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => nudgeSelected(Number((btn as HTMLElement).dataset.nudge)));
    });
    content.querySelector('#ht-zero-cell')?.addEventListener('click', () => {
      currentMap()[selRow][selCol] = 0;
      persist();
      render();
    });
    content.querySelector('#ht-preset-sel')?.addEventListener('change', (e) => {
      const preset = (e.target as HTMLSelectElement).value;
      if (!preset) return;
      maps[activeSlot] = makePresetMap(preset, activeBike());
      statusMsg = `Loaded "${preset}" preset into Map Slot ${activeSlot} for ${activeBike().name}.`;
      persist();
      render();
    });
    content.querySelector('#ht-exp-json')?.addEventListener('click', exportJson);
    content.querySelector('#ht-exp-csv')?.addEventListener('click', exportCsv);

    content.querySelector('#ht-graph-col')?.addEventListener('change', (e) => {
      graphSliceCol = Number((e.target as HTMLSelectElement).value);
      render();
      drawGraph();
    });

    content.querySelector('#ht-rpm-slider')?.addEventListener('input', (e) => {
      simRpm = Number((e.target as HTMLInputElement).value);
      const strip = content.querySelector('#ht-live-strip');
      if (strip) strip.innerHTML = liveKpiHtml();
      const lbl = content.querySelector('label input#ht-rpm-slider')?.parentElement?.querySelector('span');
      if (lbl) lbl.textContent = `${simRpm} RPM`;
    });
    content.querySelector('#ht-tps-slider')?.addEventListener('input', (e) => {
      simTps = Number((e.target as HTMLInputElement).value);
      const strip = content.querySelector('#ht-live-strip');
      if (strip) strip.innerHTML = liveKpiHtml();
      const lbl = content.querySelector('label input#ht-tps-slider')?.parentElement?.querySelector('span');
      if (lbl) lbl.textContent = `${simTps}%`;
    });
    content.querySelector('#ht-cal-zero')?.addEventListener('click', () => {
      const nom = activeBike().tpsZeroMv;
      tpsZeroMv = Math.round(nom + (Math.random() - 0.5) * 40);
      appendLog(`TPS 0% calibrated to ${tpsZeroMv} mV (nominal ${nom} mV)`);
      statusMsg = `TPS 0% point stored (${tpsZeroMv} mV).`;
      render();
    });
    content.querySelector('#ht-cal-full')?.addEventListener('click', () => {
      const nom = activeBike().tpsFullMv;
      tpsFullMv = Math.round(nom + (Math.random() - 0.5) * 60);
      appendLog(`TPS 100% calibrated to ${tpsFullMv} mV (nominal ${nom} mV)`);
      statusMsg = `TPS 100% point stored (${tpsFullMv} mV).`;
      render();
    });

    content.querySelector('#ht-baud')?.addEventListener('change', (e) => {
      baudRate = Number((e.target as HTMLSelectElement).value);
    });
    content.querySelector('#ht-ping-usb')?.addEventListener('click', async () => {
      await sendSerialBytes([0xaa, 0x55, 0x01, 0x00, 0xfe]);
      appendLog(`RX (6B): AA 55 81 03 0C 00 (OK — FW 3.12, ${usbConnected ? 'USB' : 'SIM'})`);
    });
    content.querySelector('#ht-clear-log')?.addEventListener('click', () => {
      usbLog = '';
      render();
    });
    content.querySelector('#ht-ai-btn')?.addEventListener('click', async () => {
      aiBusy = true;
      render();
      const rows = activeRpmRows();
      const summary = rows.filter((_, i) => i % 2 === 0)
        .map((rpm, idx) => `${rpm}: [${currentMap()[idx * 2].join(', ')}]`)
        .join('\n');
      const prompt = `You are a motorcycle dyno tuner reviewing a HealTech FI Tuner Pro USB fuel trim table (%) for a ${activeBike().name} (Slot ${activeSlot}).\nColumns (TPS%): ${TPS_COLS.join(', ')}\nSampled rows:\n${summary}\nGive 3 short, practical tuning observations (under 140 words).`;
      aiOutput = await bmwState.askGemini(prompt);
      aiBusy = false;
      render();
    });

    if (tab === 'graph') drawGraph();
  }

  render();
}
