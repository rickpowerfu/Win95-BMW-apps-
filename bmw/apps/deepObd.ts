/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, downloadTextFile, escapeHtml } from '../state';
import { BMW_ICONS } from '../icons';

type DeepTab = 'gauges' | 'chart' | 'errors' | 'xml';

interface TelemetrySample {
  time: string;
  rpm: number;
  boostPsi: number;
  coolantC: number;
  oilC: number;
  railBar: number;
  iatC: number;
  afr: number;
  vanosIn: number;
  voltageV: number;
}

export function initDeepObd(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let tab: DeepTab = 'gauges';
  let logging = false;
  let timer: number | null = null;
  const csvRows: TelemetrySample[] = [];
  const historyBoost: number[] = Array(40).fill(0);
  const historyRpm: number[] = Array(40).fill(800);
  const historyAfr: number[] = Array(40).fill(14.7);

  const sample = (): TelemetrySample => {
    const st = bmwState.getState();
    const t = st.activeThrottlePct;
    const running = st.powerMode === 'running';
    const rpm = running ? Math.round(760 + t * 56 + (Math.random() - 0.5) * 40) : 0;
    const boostPsi = running ? Math.round((t * 0.21 + (Math.random() - 0.5) * 0.4) * 10) / 10 : 0;
    const coolantC = running ? Math.round((89 + t * 0.08 + Math.random() * 0.7) * 10) / 10 : 24.5;
    const oilC = running ? Math.round((98 + t * 0.14 + Math.random() * 0.8) * 10) / 10 : 25.0;
    const railBar = running ? Math.round((52 + t * 1.48 + (Math.random() - 0.5) * 3) * 10) / 10 : 4.6;
    const iatC = running ? Math.round((31 + t * 0.18 + Math.random() * 0.6) * 10) / 10 : 22.0;
    const afr = running ? Math.round((14.7 - t * 0.025 + (Math.random() - 0.5) * 0.15) * 10) / 10 : 0;
    const vanosIn = running ? Math.round((118 - t * 0.35 + (Math.random() - 0.5) * 2) * 10) / 10 : 0;
    return {
      time: bmwState.nowTime(),
      rpm,
      boostPsi,
      coolantC,
      oilC,
      railBar,
      iatC,
      afr,
      vanosIn,
      voltageV: st.voltageV,
    };
  };

  let lastSample = sample();

  const generateXml = () => {
    const p = bmwState.getProfile();
    const dme = p.ecus.find((e) => e.id === 'DME') || p.ecus[0];
    return `<?xml version="1.0" encoding="utf-8"?>
<fragment xmlns="http://www.holeschak.de/BmwDeepObd"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <page name="tab_live_${p.chassis.toLowerCase()}" fontsize="medium" numcols="2">
    <strings>
      <string name="tab_live_${p.chassis.toLowerCase()}">${p.chassis} Live</string>
      <string name="lbl_rpm">RPM</string>
      <string name="lbl_boost">Boost (psi)</string>
      <string name="lbl_coolant">Coolant (°C)</string>
      <string name="lbl_oil">Oil Temp (°C)</string>
      <string name="lbl_rail">Rail (bar)</string>
    </strings>
    <jobs sgbd="${dme.sgbd.replace('.PRG', '')}">
      <job name="STATUS_LESEN" fixed_func_struct_id="1">
        <display name="lbl_rpm" result="STAT_MOTORDREHZAHL_WERT" format="4.0R" />
        <display name="lbl_boost" result="STAT_LADEDRUCK_IST_WERT" format="3.1R" />
        <display name="lbl_coolant" result="STAT_TEMP_KUEHLMITTEL_WERT" format="3.1R" />
        <display name="lbl_oil" result="STAT_OELTEMP_WERT" format="3.1R" />
        <display name="lbl_rail" result="STAT_RAILDRUCK_WERT" format="4.1R" />
      </job>
    </jobs>
  </page>
</fragment>`;
  };

  const drawChart = () => {
    const canvas = content.querySelector('#deep-chart-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#090e14';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#1b2836';
    ctx.lineWidth = 1;
    for (let y = 1; y < 4; y++) {
      const py = (h / 4) * y;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
      ctx.stroke();
    }

    const plot = (arr: number[], maxVal: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      arr.forEach((v, i) => {
        const x = (i / Math.max(1, arr.length - 1)) * w;
        const y = h - Math.max(0, Math.min(1, v / maxVal)) * (h - 14) - 7;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    plot(historyRpm, 7000, '#00d2ff');
    plot(historyBoost, 24, '#00e676');
    plot(historyAfr, 18, '#ffb300');
  };

  const updateGaugesInPlace = () => {
    lastSample = sample();
    historyRpm.push(lastSample.rpm);
    historyRpm.shift();
    historyBoost.push(lastSample.boostPsi);
    historyBoost.shift();
    historyAfr.push(lastSample.afr);
    historyAfr.shift();

    if (logging) {
      csvRows.push(lastSample);
      if (csvRows.length > 500) csvRows.shift();
      const cntEl = content.querySelector('#deep-log-count');
      if (cntEl) cntEl.textContent = `${csvRows.length} rows`;
    }

    if (tab === 'gauges') {
      const grid = content.querySelector('#deep-gauge-grid');
      if (grid) grid.innerHTML = renderGaugeCards(lastSample);
    } else if (tab === 'chart') {
      drawChart();
      const legend = content.querySelector('#deep-chart-vals');
      if (legend) {
        legend.textContent = `RPM: ${lastSample.rpm}  |  Boost: ${lastSample.boostPsi} psi  |  AFR: ${lastSample.afr || '--'}`;
      }
    }
  };

  const renderGaugeCards = (d: TelemetrySample) => {
    const card = (label: string, val: string, pct: number, cls = '') => `
      <div class="deepobd-gauge">
        <div class="deepobd-gauge-label">${label}</div>
        <div class="deepobd-gauge-val ${cls}">${val}</div>
        <div class="deepobd-bar-track"><div class="deepobd-bar-fill" style="width:${Math.max(0, Math.min(100, pct))}%"></div></div>
      </div>
    `;
    return [
      card('Engine RPM', `${d.rpm}`, (d.rpm / 7000) * 100, d.rpm > 5800 ? 'hot' : 'blue'),
      card('Boost Pressure', `${d.boostPsi.toFixed(1)} psi`, (d.boostPsi / 22) * 100, d.boostPsi > 16 ? 'warn' : ''),
      card('Coolant Temp', `${d.coolantC.toFixed(1)} °C`, (d.coolantC / 120) * 100, d.coolantC > 105 ? 'hot' : ''),
      card('Oil Temp', `${d.oilC.toFixed(1)} °C`, (d.oilC / 140) * 100, d.oilC > 120 ? 'warn' : ''),
      card('HPFP Rail Press', `${d.railBar.toFixed(1)} bar`, (d.railBar / 210) * 100, 'blue'),
      card('Intake Air (IAT)', `${d.iatC.toFixed(1)} °C`, (d.iatC / 80) * 100, d.iatC > 55 ? 'warn' : ''),
      card('Lambda AFR', d.afr > 0 ? `${d.afr.toFixed(1)}` : '---', (d.afr / 18) * 100, d.afr > 14.9 ? 'warn' : ''),
      card('VANOS Intake', `${d.vanosIn.toFixed(1)}°`, (d.vanosIn / 140) * 100, 'blue'),
      card('Battery KL30', `${d.voltageV.toFixed(2)} V`, ((d.voltageV - 10) / 5) * 100, d.voltageV < 12.1 ? 'hot' : ''),
    ].join('');
  };

  const startLoop = () => {
    if (timer) return;
    timer = window.setInterval(() => {
      if (windowEl.style.display === 'none') return;
      updateGaugesInPlace();
    }, 550);
  };

  const render = () => {
    const s = bmwState.getState();
    const p = bmwState.getProfile();

    content.innerHTML = `
      <div class="deepobd-root">
        <div class="ista-header" style="background:linear-gradient(90deg,#0c141d,#0e4a6b);">
          <div style="display:flex;align-items:center;gap:8px;">
            <img src="${BMW_ICONS.deepObd}" alt="DeepOBD" style="width:26px;height:26px;border-radius:6px;" />
            <div>
              <div style="font-weight:700;font-size:12.5px;">DeepOBD for BMW — ${escapeHtml(p.chassis)}</div>
              <div style="font-size:10px;opacity:0.85;">EDIABAS Mobile Adapter: ${escapeHtml(s.interfaceType)} • ${escapeHtml(s.ediabasConfig.remoteHost)}</div>
            </div>
          </div>
          <span class="bmw-sim-badge">SIM</span>
        </div>

        <div class="deepobd-tabs">
          <button class="deepobd-tab ${tab === 'gauges' ? 'active' : ''}" data-dtab="gauges">Live Gauges</button>
          <button class="deepobd-tab ${tab === 'chart' ? 'active' : ''}" data-dtab="chart">Multi-Chart</button>
          <button class="deepobd-tab ${tab === 'errors' ? 'active' : ''}" data-dtab="errors">Errors (${s.faults.length})</button>
          <button class="deepobd-tab ${tab === 'xml' ? 'active' : ''}" data-dtab="xml">XML Config (.ccpage)</button>
        </div>

        <div class="deepobd-body">
          ${
            tab === 'gauges' || tab === 'chart'
              ? `
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#161f29;padding:6px 8px;border:1px solid #273748;border-radius:4px;">
              <button id="deep-eng-btn" class="bmw-btn ${s.powerMode === 'running' ? '' : 'bmw-btn-success'}">
                ${s.powerMode === 'running' ? 'Engine ON (Idle/Rev)' : 'Start Engine Sim'}
              </button>
              <label style="font-size:10.5px;display:flex;align-items:center;gap:5px;color:#b8c7d9;">
                Throttle
                <input id="deep-throttle" type="range" min="0" max="100" value="${s.activeThrottlePct}" />
                <span id="deep-throttle-val" class="bmw-mono">${s.activeThrottlePct}%</span>
              </label>
              <button id="deep-log-btn" class="bmw-btn ${logging ? 'bmw-btn-danger' : 'bmw-btn-primary'}">${logging ? '■ Stop Log' : '● Record CSV'}</button>
              <button id="deep-csv-btn" class="bmw-btn" ${csvRows.length === 0 ? 'disabled' : ''}>Export CSV</button>
              <span id="deep-log-count" class="bmw-mono" style="font-size:10px;color:#8ba3bd;">${csvRows.length} rows</span>
            </div>
          `
              : ''
          }

          ${
            tab === 'gauges'
              ? `<div id="deep-gauge-grid" class="deepobd-gauge-grid">${renderGaugeCards(lastSample)}</div>`
              : tab === 'chart'
              ? `
            <div style="background:#161f29;border:1px solid #273748;border-radius:4px;padding:8px;display:flex;flex-direction:column;gap:6px;">
              <div style="display:flex;justify-content:space-between;font-size:10.5px;flex-wrap:wrap;gap:4px;">
                <span><span style="color:#00d2ff;">■</span> RPM &nbsp; <span style="color:#00e676;">■</span> Boost (psi) &nbsp; <span style="color:#ffb300;">■</span> AFR</span>
                <span id="deep-chart-vals" class="bmw-mono" style="color:#e6edf3;">RPM: ${lastSample.rpm} | Boost: ${lastSample.boostPsi} psi | AFR: ${lastSample.afr || '--'}</span>
              </div>
              <canvas id="deep-chart-canvas" width="520" height="200" style="width:100%;height:200px;border:1px solid #2b3847;"></canvas>
            </div>
          `
              : tab === 'errors'
              ? `
            <div style="display:flex;gap:6px;">
              <button id="deep-read-err" class="bmw-btn bmw-btn-primary">Read All Errors</button>
              <button id="deep-clear-err" class="bmw-btn bmw-btn-danger" ${s.faults.length === 0 ? 'disabled' : ''}>Clear All Errors</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${
                s.faults.length === 0
                  ? `<div style="background:#0f291c;border:1px solid #1e6b43;color:#7ee787;padding:12px;border-radius:4px;text-align:center;">No fault codes detected.</div>`
                  : s.faults
                      .map(
                        (f) => `
                  <div style="background:#1c1518;border:1px solid ${f.status === 'present' ? '#ff5252' : '#f59e0b'};padding:8px;border-radius:4px;">
                    <div style="display:flex;justify-content:space-between;font-family:Consolas,monospace;font-size:11px;">
                      <strong style="color:#ff8a80;">[${escapeHtml(f.ecuId)}] 0x${escapeHtml(f.code)}</strong>
                      <span style="color:#ffb300;text-transform:uppercase;">${f.status}</span>
                    </div>
                    <div style="font-size:11.5px;font-weight:600;margin-top:2px;">${escapeHtml(f.title)}</div>
                    <div style="font-size:10.5px;color:#9eb0c2;">${escapeHtml(f.description)}</div>
                  </div>
                `,
                      )
                      .join('')
              }
            </div>
          `
              : `
            <div style="display:flex;gap:6px;align-items:center;">
              <button id="deep-dl-xml" class="bmw-btn bmw-btn-primary">Download .ccpage XML</button>
              <button id="deep-copy-xml" class="bmw-btn">Copy XML</button>
              <span style="font-size:10.5px;color:#8ba3bd;">Auto-generated for ${p.chassis} primary DME SGBD</span>
            </div>
            <pre class="deepobd-code">${escapeHtml(generateXml())}</pre>
          `
          }
        </div>

        <div class="bmw-statusbar" style="background:#121820;color:#9eb0c2;border-top-color:#2b3847;">
          <span><span class="bmw-led ${s.connected ? 'green' : 'red'}"></span> ${s.connected ? 'DeepOBD Link OK' : 'Disconnected'}</span>
          <span class="bmw-mono">EDIABAS: ${s.ediabasServerRunning ? 'UP' : 'DOWN'} • ${s.voltageV.toFixed(2)}V</span>
        </div>
      </div>
    `;

    content.querySelectorAll('[data-dtab]').forEach((el) => {
      el.addEventListener('click', () => {
        tab = (el as HTMLElement).dataset.dtab as DeepTab;
        render();
        if (tab === 'chart') drawChart();
      });
    });

    content.querySelector('#deep-eng-btn')?.addEventListener('click', () => {
      bmwState.setPowerMode(bmwState.getState().powerMode === 'running' ? 'psu' : 'running');
    });
    const th = content.querySelector('#deep-throttle') as HTMLInputElement | null;
    th?.addEventListener('input', () => {
      const val = Number(th.value);
      bmwState.setThrottle(val);
      const lbl = content.querySelector('#deep-throttle-val');
      if (lbl) lbl.textContent = `${val}%`;
    });
    content.querySelector('#deep-log-btn')?.addEventListener('click', () => {
      logging = !logging;
      render();
    });
    content.querySelector('#deep-csv-btn')?.addEventListener('click', () => {
      const header = 'time,rpm,boost_psi,coolant_c,oil_c,rail_bar,iat_c,afr,vanos_in,voltage_v';
      const body = csvRows.map((r) => `${r.time},${r.rpm},${r.boostPsi},${r.coolantC},${r.oilC},${r.railBar},${r.iatC},${r.afr},${r.vanosIn},${r.voltageV}`).join('\n');
      downloadTextFile(`deepobd_${p.chassis}_log.csv`, `${header}\n${body}`, 'text/csv;charset=utf-8');
    });
    content.querySelector('#deep-read-err')?.addEventListener('click', () => {
      const ecus = bmwState.getEffectiveEcus();
      bmwState.logTrace('DeepOBD', 'MULTI_SGBD', 'fs_lesen', `${ecus.length} ECUs`, s.faults.length ? 'WARN' : 'OKAY', 165, `Read ${s.faults.length} fault(s) across ${ecus.length} ECUs.`);
      render();
    });
    content.querySelector('#deep-clear-err')?.addEventListener('click', () => {
      bmwState.clearFaults(undefined, 'DeepOBD');
      render();
    });
    content.querySelector('#deep-dl-xml')?.addEventListener('click', () => {
      downloadTextFile(`deepobd_${p.chassis.toLowerCase()}.ccpage`, generateXml(), 'application/xml;charset=utf-8');
    });
    content.querySelector('#deep-copy-xml')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(generateXml());
    });

    if (tab === 'chart') drawChart();
  };

  render();
  startLoop();
  bmwState.subscribe(() => {
    if (windowEl.style.display === 'none') return;
    if (tab === 'gauges' || tab === 'chart') return; // Live timer handles updates smoothly
    render();
  });
}
