/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, escapeHtml, PowerSupplyMode } from '../state';
import { BMW_ICONS } from '../icons';
import { ChassisCode, InterfaceType, VEHICLE_PROFILES } from '../vehicleData';

const LAUNCHER_APPS = [
  { id: 'istaPlus', name: 'ISTA+ (Rheingold)', desc: 'Full vehicle test, ECU tree, DTCs, live ABL & service functions.' },
  { id: 'esysPro', name: 'E-Sys Pro', desc: 'FA/VO editor, SVT/CAFD FDL coding, cheat sheets & .NCD backups.' },
  { id: 'tool32', name: 'Tool32 (EDIABAS)', desc: 'Direct SGBD .PRG job execution, resets & low-level commands.' },
  { id: 'winkfp', name: 'WinKFP', desc: 'Comfort & Expert Mode SP-Daten flashing, ZB updates & UIF VIN.' },
  { id: 'ediabas', name: 'EDIABAS Server', desc: 'IFHSRV32 daemon, EDIABAS.INI/OBD.INI editor & live API trace.' },
  { id: 'deepObd', name: 'DeepOBD', desc: 'Dark gauge dashboard, live logger, DTCs & XML .ccpage builder.' },
];

export function initBmwLauncher(windowEl: HTMLDivElement, openApp: (appName: string) => void): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let probeMsg = '';

  const render = () => {
    const s = bmwState.getState();
    const p = bmwState.getProfile();
    const vLed = s.voltageV >= 13.0 ? 'green' : s.voltageV >= 12.1 ? 'amber' : 'red';
    const faultCount = s.faults.length;

    content.innerHTML = `
      <div class="ista-header">
        <div style="display:flex;align-items:center;gap:8px;">
          <img src="${BMW_ICONS.bmwLauncher}" alt="BMW Tools" style="width:28px;height:28px;border-radius:4px;" />
          <div>
            <div style="font-weight:700;font-size:13px;">BMW Standard Tools &amp; ENET Suite</div>
            <div style="font-size:10px;opacity:0.85;">Unified Vehicle Interface &amp; Application Launcher</div>
          </div>
        </div>
        <span class="bmw-sim-badge">SIMULATION MODE</span>
      </div>

      <div class="bmw-body">
        <div class="bmw-panel">
          <div class="bmw-panel-title">
            <span>Vehicle Profile &amp; Interface Connection</span>
            <span class="bmw-mono" style="font-size:10px;">VIN: ${escapeHtml(p.vin)}</span>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;align-items:end;">
            <label style="display:flex;flex-direction:column;gap:2px;font-size:10.5px;font-weight:600;">
              Active BMW Chassis
              <select id="bmw-chassis-select" class="bmw-select">
                ${(Object.keys(VEHICLE_PROFILES) as ChassisCode[])
                  .map((c) => {
                    const vp = VEHICLE_PROFILES[c];
                    return `<option value="${c}" ${s.chassis === c ? 'selected' : ''}>${vp.chassis} — ${vp.year} ${escapeHtml(vp.model)}</option>`;
                  })
                  .join('')}
              </select>
            </label>

            <label style="display:flex;flex-direction:column;gap:2px;font-size:10.5px;font-weight:600;">
              OBD / Ethernet Interface
              <select id="bmw-if-select" class="bmw-select">
                <option value="ENET" ${s.interfaceType === 'ENET' ? 'selected' : ''}>ENET RJ45 / DoIP (F/G/I Series)</option>
                <option value="K+DCAN" ${s.interfaceType === 'K+DCAN' ? 'selected' : ''}>K+DCAN USB Cable (E Series)</option>
                <option value="ICOM" ${s.interfaceType === 'ICOM' ? 'selected' : ''}>ICOM Next A+B (LAN/WiFi)</option>
              </select>
            </label>

            <label style="display:flex;flex-direction:column;gap:2px;font-size:10.5px;font-weight:600;">
              Target IP:Port / COM Port
              <input id="bmw-endpoint-input" class="bmw-input bmw-mono" value="${escapeHtml(s.endpoint)}" />
            </label>

            <label style="display:flex;flex-direction:column;gap:2px;font-size:10.5px;font-weight:600;">
              Voltage Supply / Terminal 30
              <select id="bmw-power-select" class="bmw-select">
                <option value="battery" ${s.powerMode === 'battery' ? 'selected' : ''}>Battery Only (~12.3V)</option>
                <option value="psu" ${s.powerMode === 'psu' ? 'selected' : ''}>PSU Flash Charger (~13.8V)</option>
                <option value="running" ${s.powerMode === 'running' ? 'selected' : ''}>Engine Running (~14.2V)</option>
              </select>
            </label>
          </div>

          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:4px;">
            <button id="bmw-connect-btn" class="bmw-btn ${s.connected ? 'bmw-btn-danger' : 'bmw-btn-success'}">
              ${s.connecting ? 'Connecting...' : s.connected ? 'Disconnect' : 'Connect Interface'}
            </button>
            <button id="bmw-ign-btn" class="bmw-btn ${s.kl15Ignition ? 'bmw-btn-primary' : ''}">
              KL15 Ignition: ${s.kl15Ignition ? 'ON' : 'OFF'}
            </button>
            <button id="bmw-serial-btn" class="bmw-btn">Probe USB Serial (Web Serial)</button>
            <button id="bmw-seed-dtcs-btn" class="bmw-btn">Restore Demo DTCs</button>
          </div>

          ${probeMsg ? `<div class="bmw-mono" style="font-size:10.5px;background:#eef5fc;border:1px solid #9cc2e8;padding:4px 6px;">${escapeHtml(probeMsg)}</div>` : ''}
        </div>

        <div class="bmw-panel">
          <div class="bmw-panel-title">
            <span>Installed BMW Applications (6)</span>
            <span style="font-weight:400;color:#444;">Shared vehicle state &amp; live EDIABAS trace</span>
          </div>
          <div class="bmw-launcher-grid">
            ${LAUNCHER_APPS.map(
              (a) => `
              <button class="bmw-app-card" data-launch-app="${a.id}">
                <img src="${BMW_ICONS[a.id]}" alt="${escapeHtml(a.name)}" />
                <div style="min-width:0;">
                  <div style="font-weight:700;font-size:11.5px;color:#003b73;">${escapeHtml(a.name)}</div>
                  <div style="font-size:10px;color:#444;line-height:1.3;">${escapeHtml(a.desc)}</div>
                </div>
              </button>
            `,
            ).join('')}
          </div>
        </div>

        <div class="bmw-panel">
          <div class="bmw-panel-title">
            <span>Quick Vehicle Snapshot</span>
            <span>I-Level: <span class="bmw-mono">${escapeHtml(p.iLevelCurrent)}</span></span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;font-size:11px;">
            <div><strong>Engine:</strong> ${escapeHtml(p.engine)}</div>
            <div><strong>Mileage:</strong> ${p.mileageKm.toLocaleString()} km</div>
            <div><strong>ECUs Online:</strong> ${s.connected && s.kl15Ignition ? p.ecus.length : 0}/${p.ecus.length}</div>
            <div><strong>Active/Stored DTCs:</strong> <span class="bmw-badge ${faultCount > 0 ? 'fault' : 'ok'}">${faultCount}</span></div>
            <div><strong>FA Elements:</strong> ${s.faCodes.length} codes</div>
            <div><strong>Paint:</strong> ${escapeHtml(p.paintCode)}</div>
          </div>
          <div style="font-size:10px;color:#555;border-top:1px dashed #ccc;padding-top:4px;">
            Note: Browsers cannot directly access raw Ethernet DoIP/ENET sockets or FTDI K-Line cables. All vehicle telemetry, coding writes, flashing, and EDIABAS jobs run in safe interactive Simulation Mode. Web Serial can probe attached USB serial adapters on Chromium browsers.
          </div>
        </div>
      </div>

      <div class="bmw-statusbar">
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="bmw-status-pill"><span class="bmw-led ${s.connected ? 'green' : 'red'}"></span> ${s.connected ? 'CONNECTED' : 'DISCONNECTED'}</span>
          <span class="bmw-status-pill"><span class="bmw-led ${s.kl15Ignition ? 'green' : 'gray'}"></span> KL15: ${s.kl15Ignition ? 'ON' : 'OFF'}</span>
          <span class="bmw-status-pill"><span class="bmw-led ${vLed}"></span> KL30: ${s.voltageV.toFixed(2)}V</span>
        </div>
        <span class="bmw-mono">EDIABAS IFHSRV32: ${s.ediabasServerRunning ? 'RUNNING' : 'STOPPED'}</span>
      </div>
    `;

    content.querySelector('#bmw-chassis-select')?.addEventListener('change', (e) => {
      bmwState.setChassis((e.target as HTMLSelectElement).value as ChassisCode);
    });
    content.querySelector('#bmw-if-select')?.addEventListener('change', (e) => {
      const it = (e.target as HTMLSelectElement).value as InterfaceType;
      const ep = (content.querySelector('#bmw-endpoint-input') as HTMLInputElement)?.value || '';
      bmwState.setConnectionParams(it, ep);
    });
    content.querySelector('#bmw-endpoint-input')?.addEventListener('change', (e) => {
      const ep = (e.target as HTMLInputElement).value;
      bmwState.setConnectionParams(bmwState.getState().interfaceType, ep);
    });
    content.querySelector('#bmw-power-select')?.addEventListener('change', (e) => {
      bmwState.setPowerMode((e.target as HTMLSelectElement).value as PowerSupplyMode);
    });
    content.querySelector('#bmw-connect-btn')?.addEventListener('click', () => {
      void bmwState.toggleConnection();
    });
    content.querySelector('#bmw-ign-btn')?.addEventListener('click', () => {
      bmwState.setIgnition(!bmwState.getState().kl15Ignition);
    });
    content.querySelector('#bmw-serial-btn')?.addEventListener('click', async () => {
      probeMsg = await bmwState.probeWebSerial();
      render();
    });
    content.querySelector('#bmw-seed-dtcs-btn')?.addEventListener('click', () => {
      bmwState.restoreSampleFaults();
    });
    content.querySelectorAll('[data-launch-app]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const appId = (btn as HTMLElement).dataset.launchApp;
        if (appId) openApp(appId);
      });
    });
  };

  render();
  bmwState.subscribe(() => {
    if (windowEl.style.display === 'none') return;
    const active = document.activeElement;
    if (active && content.contains(active) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName)) return;
    render();
  });
}
