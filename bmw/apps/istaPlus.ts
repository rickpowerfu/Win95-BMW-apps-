/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, delay, downloadTextFile, escapeHtml } from '../state';
import { BMW_ICONS } from '../icons';

type IstaTab = 'tree' | 'faults' | 'service' | 'live' | 'ai';

export function initIstaPlus(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let activeTab: IstaTab = 'tree';
  let selectedEcuId: string = bmwState.getProfile().ecus[0]?.id || 'DME';
  let isScanning = false;
  let scanProgress = 0;
  let scanLabel = '';
  let serviceNotice = '';
  let aiOutput = '';
  let aiLoading = false;
  let liveTimer: number | null = null;
  let livePaused = false;
  const sparkBoost: number[] = Array(28).fill(0);
  const sparkRpm: number[] = Array(28).fill(780);

  const ensureSelectedEcu = () => {
    const ecus = bmwState.getEffectiveEcus();
    if (!ecus.some((e) => e.id === selectedEcuId)) {
      selectedEcuId = ecus[0]?.id || 'DME';
    }
  };

  const runVehicleTest = async () => {
    if (isScanning) return;
    const st = bmwState.getState();
    if (!st.connected || !st.kl15Ignition) {
      serviceNotice = 'Connect interface and turn KL15 Ignition ON before running Vehicle Test.';
      render();
      return;
    }
    isScanning = true;
    scanProgress = 0;
    const ecus = bmwState.getEffectiveEcus();
    for (let i = 0; i < ecus.length; i++) {
      const e = ecus[i];
      scanLabel = `Querying ${e.name} (${e.address} / ${e.sgbd})...`;
      scanProgress = Math.round(((i + 0.5) / ecus.length) * 100);
      render();
      await delay(210);
      const fc = bmwState.getFaultsForEcu(e.id).length;
      bmwState.logTrace('ISTA+', e.sgbd, 'fs_lesen', '', fc > 0 ? 'WARN' : 'OKAY', 45 + Math.floor(Math.random() * 55), `Found ${fc} DTC(s) on ${e.name}`);
      scanProgress = Math.round(((i + 1) / ecus.length) * 100);
    }
    isScanning = false;
    scanLabel = `Vehicle Test complete — ${bmwState.getState().faults.length} fault(s) stored.`;
    bmwState.markVehicleTestComplete();
    render();
  };

  const exportReport = () => {
    const s = bmwState.getState();
    const p = bmwState.getProfile();
    const rows = s.faults
      .map(
        (f) =>
          `<tr><td>${escapeHtml(f.ecuId)}</td><td><b>${escapeHtml(f.code)}</b></td><td>${escapeHtml(f.status.toUpperCase())}</td><td>${escapeHtml(f.title)}</td><td>${f.mileageKm} km</td><td>${escapeHtml(f.suggestedAction)}</td></tr>`,
      )
      .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>ISTA+ Report ${escapeHtml(p.vin)}</title>
<style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{color:#003b73;border-bottom:3px solid #00529b;padding-bottom:6px}table{border-collapse:collapse;width:100%;margin-top:12px}th,td{border:1px solid #aaa;padding:6px;text-align:left;font-size:13px}th{background:#e5eef7}</style></head>
<body><h1>BMW ISTA+ Diagnostic Report</h1>
<p><b>Vehicle:</b> ${p.year} ${escapeHtml(p.chassis)} ${escapeHtml(p.model)} (${escapeHtml(p.engine)})<br>
<b>VIN:</b> ${escapeHtml(p.vin)} &nbsp;|&nbsp; <b>I-Level:</b> ${escapeHtml(p.iLevelCurrent)} &nbsp;|&nbsp; <b>Mileage:</b> ${p.mileageKm.toLocaleString()} km<br>
<b>KL30 Voltage:</b> ${s.voltageV.toFixed(2)}V &nbsp;|&nbsp; <b>Interface:</b> ${escapeHtml(s.interfaceType)} (Simulation Mode)</p>
<h2>Fault Memory (${s.faults.length})</h2>
<table><tr><th>ECU</th><th>Code</th><th>Status</th><th>Description</th><th>Mileage</th><th>Test Plan</th></tr>${rows || '<tr><td colspan="6">No fault codes stored.</td></tr>'}</table></body></html>`;
    downloadTextFile(`ISTA_Report_${p.chassis}_${p.vin.slice(-7)}.html`, html, 'text/html;charset=utf-8');
  };

  const computeLiveMetrics = () => {
    const t = bmwState.getState().activeThrottlePct;
    const baseRpm = bmwState.getState().powerMode === 'running' ? 760 + t * 54 : 0;
    const rpm = Math.round(baseRpm + (baseRpm > 0 ? (Math.random() - 0.5) * 45 : 0));
    const boostMbar = rpm > 0 ? Math.round(1010 + t * 14.5 + (Math.random() - 0.5) * 20) : 1013;
    const coolant = rpm > 0 ? (88 + t * 0.08 + Math.random() * 0.8).toFixed(1) : '24.5';
    const oil = rpm > 0 ? (96 + t * 0.14 + Math.random() * 0.9).toFixed(1) : '25.0';
    const rail = rpm > 0 ? (50 + t * 1.45 + (Math.random() - 0.5) * 2).toFixed(1) : '4.8';
    const lambda = rpm > 0 ? (1.0 - t * 0.0018 + (Math.random() - 0.5) * 0.01).toFixed(3) : '---';
    return { rpm, boostMbar, coolant, oil, rail, lambda };
  };

  const buildSparklineSvg = (data: number[], maxVal: number, color: string) => {
    const w = 220;
    const h = 44;
    const pts = data
      .map((v, i) => {
        const x = (i / Math.max(1, data.length - 1)) * w;
        const y = h - Math.max(0, Math.min(1, v / maxVal)) * (h - 6) - 3;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:44px;background:#0e1720;border:1px solid #445;"><polyline fill="none" stroke="${color}" stroke-width="2" points="${pts}" /></svg>`;
  };

  const syncLiveTimer = () => {
    if (activeTab === 'live' && !liveTimer) {
      liveTimer = window.setInterval(() => {
        if (windowEl.style.display === 'none' || activeTab !== 'live' || livePaused) return;
        const m = computeLiveMetrics();
        sparkRpm.push(m.rpm);
        sparkRpm.shift();
        sparkBoost.push(Math.max(0, m.boostMbar - 1000));
        sparkBoost.shift();
        const box = content.querySelector('#ista-live-container');
        if (box) {
          box.innerHTML = renderLiveGrid(m);
        }
      }, 650);
    } else if (activeTab !== 'live' && liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
  };

  const renderLiveGrid = (m: ReturnType<typeof computeLiveMetrics>) => `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;">
      <div class="bmw-panel"><span style="font-size:10px;color:#555;">Engine Speed</span><strong class="bmw-mono" style="font-size:18px;color:#003b73;">${m.rpm} RPM</strong></div>
      <div class="bmw-panel"><span style="font-size:10px;color:#555;">Charge Pressure</span><strong class="bmw-mono" style="font-size:18px;color:#0b6b37;">${m.boostMbar} mbar</strong></div>
      <div class="bmw-panel"><span style="font-size:10px;color:#555;">Coolant Temp</span><strong class="bmw-mono" style="font-size:18px;">${m.coolant} °C</strong></div>
      <div class="bmw-panel"><span style="font-size:10px;color:#555;">Oil Temp</span><strong class="bmw-mono" style="font-size:18px;">${m.oil} °C</strong></div>
      <div class="bmw-panel"><span style="font-size:10px;color:#555;">Rail Pressure</span><strong class="bmw-mono" style="font-size:18px;">${m.rail} bar</strong></div>
      <div class="bmw-panel"><span style="font-size:10px;color:#555;">Lambda (Bank 1)</span><strong class="bmw-mono" style="font-size:18px;">${m.lambda}</strong></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">
      <div class="bmw-panel">
        <div class="bmw-panel-title"><span>RPM Trace (0–7000)</span></div>
        ${buildSparklineSvg(sparkRpm, 7000, '#38bdf8')}
      </div>
      <div class="bmw-panel">
        <div class="bmw-panel-title"><span>Boost Overpressure (0–1600 mbar)</span></div>
        ${buildSparklineSvg(sparkBoost, 1600, '#22c55e')}
      </div>
    </div>
  `;

  const render = () => {
    ensureSelectedEcu();
    const s = bmwState.getState();
    const p = bmwState.getProfile();
    const ecus = bmwState.getEffectiveEcus();
    const selectedEcu = ecus.find((e) => e.id === selectedEcuId) || ecus[0];
    const selectedFaults = selectedEcu ? bmwState.getFaultsForEcu(selectedEcu.id) : [];

    content.innerHTML = `
      <div class="ista-header">
        <div style="display:flex;align-items:center;gap:8px;">
          <img src="${BMW_ICONS.istaPlus}" alt="ISTA+" style="width:26px;height:26px;" />
          <div>
            <div style="font-weight:700;font-size:12.5px;">ISTA+ 4.42 (Rheingold) — ${escapeHtml(p.chassis)} ${escapeHtml(p.model)}</div>
            <div style="font-size:10px;opacity:0.88;">VIN: ${escapeHtml(p.vin)} • I-Level: ${escapeHtml(p.iLevelCurrent)} • ${p.mileageKm.toLocaleString()} km</div>
          </div>
        </div>
        <span class="bmw-sim-badge">SIM</span>
      </div>

      <div class="bmw-toolbar">
        <button id="ista-run-test" class="bmw-btn bmw-btn-primary" ${isScanning ? 'disabled' : ''}>${isScanning ? 'Scanning...' : '▶ Run Vehicle Test'}</button>
        <button id="ista-clear-all" class="bmw-btn bmw-btn-danger" ${s.faults.length === 0 ? 'disabled' : ''}>Delete Fault Memory (${s.faults.length})</button>
        <button id="ista-restore-dtcs" class="bmw-btn">Restore Demo DTCs</button>
        <button id="ista-export-btn" class="bmw-btn">Export HTML Report</button>
      </div>

      ${
        isScanning || scanLabel
          ? `<div style="padding:4px 8px;background:#e8eef5;border-bottom:1px solid #aaa;font-size:10.5px;">
              <div style="display:flex;justify-content:space-between;margin-bottom:2px;">
                <span>${escapeHtml(scanLabel)}</span>
                <span class="bmw-mono">${scanProgress}%</span>
              </div>
              <div class="ista-progress-wrap"><div class="ista-progress-fill" style="width:${scanProgress}%"></div></div>
            </div>`
          : ''
      }

      <div class="bmw-tabs">
        <button class="bmw-tab ${activeTab === 'tree' ? 'active' : ''}" data-tab="tree">Control Unit Tree</button>
        <button class="bmw-tab ${activeTab === 'faults' ? 'active' : ''}" data-tab="faults">Fault Memory (${s.faults.length})</button>
        <button class="bmw-tab ${activeTab === 'service' ? 'active' : ''}" data-tab="service">Service Functions</button>
        <button class="bmw-tab ${activeTab === 'live' ? 'active' : ''}" data-tab="live">Live Data (ABL)</button>
        <button class="bmw-tab ${activeTab === 'ai' ? 'active' : ''}" data-tab="ai">AI Test Plan</button>
      </div>

      <div class="bmw-body">
        ${serviceNotice ? `<div style="background:#fff3cd;border:1px solid #e0a800;padding:5px 8px;font-size:11px;">${escapeHtml(serviceNotice)}</div>` : ''}
        ${
          activeTab === 'tree'
            ? `
          <div style="font-size:10.5px;color:#444;display:flex;gap:10px;flex-wrap:wrap;">
            <span><span class="bmw-led green"></span> OK</span>
            <span><span class="bmw-led amber"></span> Stored / Intermittent DTC</span>
            <span><span class="bmw-led red"></span> Present Fault</span>
            <span><span class="bmw-led blue"></span> Resetting</span>
            <span><span class="bmw-led gray"></span> Not Responding (KL15 OFF)</span>
          </div>
          <div class="ista-ecu-grid">
            ${ecus
              .map((e) => {
                const h = bmwState.getEcuHealth(e.id);
                const fc = bmwState.getFaultsForEcu(e.id).length;
                return `
                  <div class="ista-ecu-node ${h} ${e.id === selectedEcuId ? 'selected' : ''}" data-ecu="${e.id}">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <strong style="font-size:11.5px;">${escapeHtml(e.name)}</strong>
                      <span class="bmw-mono" style="font-size:9.5px;color:#333;">${escapeHtml(e.address)}</span>
                    </div>
                    <div style="font-size:9.5px;color:#333;">${escapeHtml(e.bus)} • ${escapeHtml(e.sgbd)}</div>
                    <div style="font-size:9.5px;font-weight:700;margin-top:2px;">
                      ${h === 'offline' ? 'OFFLINE' : h === 'rebooting' ? 'RESETTING...' : fc > 0 ? `${fc} Fault(s)` : 'OK — No Faults'}
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
          ${
            selectedEcu
              ? `
            <div class="bmw-panel">
              <div class="bmw-panel-title">
                <span>${escapeHtml(selectedEcu.fullName)} (${escapeHtml(selectedEcu.name)})</span>
                <div style="display:flex;gap:5px;">
                  <button id="ista-clear-ecu" class="bmw-btn" ${selectedFaults.length === 0 ? 'disabled' : ''}>Clear ECU Faults</button>
                  <button id="ista-reset-ecu" class="bmw-btn">Reset ECU</button>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:4px;font-size:10.5px;" class="bmw-mono">
                <div><strong>SGBD:</strong> ${escapeHtml(selectedEcu.sgbd)}</div>
                <div><strong>Bus:</strong> ${escapeHtml(selectedEcu.bus)}</div>
                <div><strong>ZB-No:</strong> ${escapeHtml(selectedEcu.zbNumber)}</div>
                <div><strong>HW-No:</strong> ${escapeHtml(selectedEcu.hwNumber)}</div>
                <div><strong>SWFL:</strong> ${escapeHtml(selectedEcu.swfl)}</div>
                <div><strong>CAFD:</strong> ${escapeHtml(selectedEcu.cafd || 'N/A')}</div>
              </div>
              <div style="font-size:11px;color:#333;">${escapeHtml(selectedEcu.description)}</div>
            </div>
          `
              : ''
          }
        `
            : activeTab === 'faults'
            ? `
          <div style="overflow:auto;border:1px solid #999;background:#fff;flex:1;">
            <table class="bmw-table">
              <thead>
                <tr>
                  <th>ECU</th>
                  <th>Hex Code</th>
                  <th>Status</th>
                  <th>Description</th>
                  <th>Freeze Frame</th>
                  <th>Suggested Action</th>
                </tr>
              </thead>
              <tbody>
                ${
                  s.faults.length === 0
                    ? `<tr><td colspan="6" style="text-align:center;color:#065f46;padding:16px;font-weight:600;">No fault codes stored in vehicle memory.</td></tr>`
                    : s.faults
                        .map(
                          (f) => `
                  <tr>
                    <td class="bmw-mono"><strong>${escapeHtml(f.ecuId)}</strong></td>
                    <td class="bmw-mono"><strong>${escapeHtml(f.code)}</strong></td>
                    <td><span class="bmw-badge ${f.status === 'present' ? 'fault' : 'warning'}">${f.status}</span></td>
                    <td><strong>${escapeHtml(f.title)}</strong><div style="color:#444;font-size:10px;">${escapeHtml(f.description)}</div></td>
                    <td class="bmw-mono" style="font-size:10px;">${f.mileageKm} km<br>${f.rpm} rpm / ${f.voltageV}V<br>${f.envTempC}°C / x${f.occurrences}</td>
                    <td style="font-size:10.5px;">${escapeHtml(f.suggestedAction)}</td>
                  </tr>
                `,
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        `
            : activeTab === 'service'
            ? `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;">
            <div class="bmw-panel">
              <div class="bmw-panel-title"><span>Battery Registration (IBS/DME)</span></div>
              <div style="font-size:11px;color:#444;">Registers a newly installed 12V AGM battery in the DME energy management histogram.</div>
              <button class="bmw-btn bmw-btn-primary" data-svc="battery">Register 90Ah AGM Battery</button>
              ${s.ecuOverrides.DME?.batteryRegisteredAt ? `<span style="font-size:10px;color:#065f46;">Last registered: ${s.ecuOverrides.DME.batteryRegisteredAt}</span>` : ''}
            </div>
            <div class="bmw-panel">
              <div class="bmw-panel-title"><span>Electric Coolant Pump Bleed</span></div>
              <div style="font-size:11px;color:#444;">Runs automated coolant venting routine at 100% duty cycle (requires KL15 ON + PSU).</div>
              <button class="bmw-btn bmw-btn-primary" data-svc="bleed">Start Bleeding Procedure</button>
            </div>
            <div class="bmw-panel">
              <div class="bmw-panel-title"><span>Reset Transmission Adaptations</span></div>
              <div style="font-size:11px;color:#444;">Clears EGS/DKG clutch pressure &amp; shift timing adaptation tables.</div>
              <button class="bmw-btn bmw-btn-primary" data-svc="egs">Reset EGS Adaptations</button>
            </div>
            <div class="bmw-panel">
              <div class="bmw-panel-title"><span>Reset FRM/FEM Lamp Lockout</span></div>
              <div style="font-size:11px;color:#444;">Resets short-circuit counter (&ge;50) on lighting driver outputs.</div>
              <button class="bmw-btn bmw-btn-primary" data-svc="frm">Reset Short-Circuit Counter</button>
            </div>
          </div>
        `
            : activeTab === 'live'
            ? `
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#e8eef5;padding:6px 8px;border:1px solid #b5c4d6;">
            <label style="font-size:11px;font-weight:600;display:flex;align-items:center;gap:6px;">
              Sim Throttle:
              <input id="ista-throttle" type="range" min="0" max="100" value="${s.activeThrottlePct}" />
              <span id="ista-throttle-val" class="bmw-mono">${s.activeThrottlePct}%</span>
            </label>
            <button id="ista-live-run" class="bmw-btn ${s.powerMode === 'running' ? '' : 'bmw-btn-success'}">
              ${s.powerMode === 'running' ? 'Engine Running' : 'Start Simulated Engine'}
            </button>
            <button id="ista-live-pause" class="bmw-btn">${livePaused ? 'Resume' : 'Pause'}</button>
          </div>
          <div id="ista-live-container">${renderLiveGrid(computeLiveMetrics())}</div>
        `
            : `
          <div class="bmw-panel">
            <div class="bmw-panel-title">
              <span>AI Diagnostic Test Plan (Gemini)</span>
              <button id="ista-ai-btn" class="bmw-btn bmw-btn-primary" ${aiLoading ? 'disabled' : ''}>${aiLoading ? 'Analyzing DTCs...' : 'Generate Test Plan'}</button>
            </div>
            <div style="font-size:11px;color:#444;">Sends the active ${escapeHtml(p.chassis)} (${escapeHtml(p.engine)}) fault memory to Gemini to produce a prioritized BMW repair &amp; verification workflow.</div>
            ${aiOutput ? `<div class="bmw-ai-output">${escapeHtml(aiOutput)}</div>` : `<div style="font-size:11px;color:#777;font-style:italic;">Click "Generate Test Plan" to analyze ${s.faults.length} current fault code(s).</div>`}
          </div>
        `
        }
      </div>

      <div class="bmw-statusbar">
        <div style="display:flex;gap:6px;">
          <span class="bmw-status-pill"><span class="bmw-led ${s.connected ? 'green' : 'red'}"></span> ${escapeHtml(s.interfaceType)}</span>
          <span class="bmw-status-pill"><span class="bmw-led ${s.voltageV >= 13.0 ? 'green' : 'amber'}"></span> ${s.voltageV.toFixed(2)}V</span>
          <span class="bmw-status-pill">KL15: ${s.kl15Ignition ? 'ON' : 'OFF'}</span>
        </div>
        <span>Last Test: ${s.lastVehicleTestAt || 'Not run'}</span>
      </div>
    `;

    content.querySelectorAll('[data-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        activeTab = (el as HTMLElement).dataset.tab as IstaTab;
        syncLiveTimer();
        render();
      });
    });

    content.querySelector('#ista-run-test')?.addEventListener('click', () => void runVehicleTest());
    content.querySelector('#ista-clear-all')?.addEventListener('click', () => {
      bmwState.clearFaults(undefined, 'ISTA+');
      serviceNotice = 'All fault memories cleared across vehicle.';
      render();
    });
    content.querySelector('#ista-restore-dtcs')?.addEventListener('click', () => {
      bmwState.restoreSampleFaults();
      serviceNotice = 'Demo fault codes restored.';
    });
    content.querySelector('#ista-export-btn')?.addEventListener('click', exportReport);

    content.querySelectorAll('[data-ecu]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedEcuId = (el as HTMLElement).dataset.ecu || selectedEcuId;
        render();
      });
    });

    content.querySelector('#ista-clear-ecu')?.addEventListener('click', () => {
      bmwState.clearFaults(selectedEcuId, 'ISTA+');
      serviceNotice = `Cleared faults for ${selectedEcuId}.`;
      render();
    });
    content.querySelector('#ista-reset-ecu')?.addEventListener('click', () => {
      void bmwState.triggerEcuReset(selectedEcuId, 'ISTA+');
    });

    content.querySelectorAll('[data-svc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const svc = (btn as HTMLElement).dataset.svc;
        if (svc === 'battery') {
          bmwState.markBatteryRegistered();
          bmwState.logTrace('ISTA+', 'DME', 'steuern_batterietausch_registrieren', '90Ah_AGM', 'OKAY', 210, 'New 90Ah AGM battery registered.');
          serviceNotice = '90Ah AGM battery registered in DME/IBS successfully.';
        } else if (svc === 'bleed') {
          bmwState.logTrace('ISTA+', 'DME', 'steuern_routine_el_wasserpumpe', '100%', 'OKAY', 320, 'Electric coolant pump bleed cycle started (12 min timer).');
          serviceNotice = 'Electric coolant pump bleeding routine active (simulated).';
        } else if (svc === 'egs') {
          bmwState.logTrace('ISTA+', 'EGS', 'steuern_adaption_loeschen', 'ALL', 'OKAY', 180, 'Transmission shift adaptations reset.');
          serviceNotice = 'EGS/DKG transmission adaptations reset. Drive gently for 50 km.';
        } else if (svc === 'frm') {
          bmwState.logTrace('ISTA+', 'FEM/FRM', 'steuern_reset_kurzschlussabschaltung', '0x04', 'OKAY', 150, 'Lamp short-circuit counter reset to 0.');
          serviceNotice = 'Short-circuit lockout counter reset to 0.';
        }
        render();
      });
    });

    const throttle = content.querySelector('#ista-throttle') as HTMLInputElement | null;
    throttle?.addEventListener('input', () => {
      const val = Number(throttle.value);
      bmwState.setThrottle(val);
      const lbl = content.querySelector('#ista-throttle-val');
      if (lbl) lbl.textContent = `${val}%`;
    });
    content.querySelector('#ista-live-run')?.addEventListener('click', () => {
      bmwState.setPowerMode(bmwState.getState().powerMode === 'running' ? 'psu' : 'running');
    });
    content.querySelector('#ista-live-pause')?.addEventListener('click', () => {
      livePaused = !livePaused;
      render();
    });

    content.querySelector('#ista-ai-btn')?.addEventListener('click', async () => {
      aiLoading = true;
      render();
      const faultSummary =
        s.faults.length > 0
          ? s.faults.map((f) => `- [${f.ecuId}] ${f.code} (${f.status}): ${f.title} — ${f.description}`).join('\n')
          : 'No active DTCs stored.';
      const prompt = `You are a BMW Master Technician writing a concise ISTA+ ABL Test Plan for a ${p.year} ${p.chassis} ${p.model} (${p.engine}, ${p.mileageKm} km).\n\nFault memory:\n${faultSummary}\n\nProvide a short, numbered troubleshooting and verification plan (under 180 words).`;
      aiOutput = await bmwState.askGemini(prompt);
      aiLoading = false;
      render();
    });

    syncLiveTimer();
  };

  render();
  bmwState.subscribe(() => {
    if (windowEl.style.display === 'none') return;
    if (activeTab === 'live') {
      // Avoid flickering slider while dragging live view
      const pills = content.querySelectorAll('.bmw-status-pill');
      if (pills[1]) {
        const v = bmwState.getState().voltageV;
        pills[1].innerHTML = `<span class="bmw-led ${v >= 13.0 ? 'green' : 'amber'}"></span> ${v.toFixed(2)}V`;
      }
      return;
    }
    const active = document.activeElement;
    if (active && content.contains(active) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName)) return;
    render();
  });
}
