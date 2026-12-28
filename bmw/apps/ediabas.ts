/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, downloadTextFile, escapeHtml } from '../state';
import { BMW_ICONS } from '../icons';

type EdiabasTab = 'monitor' | 'config' | 'obd' | 'paths';

export function initEdiabasApp(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let activeTab: EdiabasTab = 'monitor';
  let filterApp = 'ALL';
  let pingResult = '';
  let configNotice = '';

  const buildEdiabasIni = () => {
    const c = bmwState.getState().ediabasConfig;
    return `[Configuration]
Interface        = ${c.interfaceMode}
Simulation       = ${c.simulation ? '1' : '0'}
EcuPath          = ${c.ecuPath}
SimulationPath   = C:\\EDIABAS\\SIM
TracePath        = C:\\EDIABAS\\TRACE
TraceSize        = 1024
ApiTrace         = ${c.apiTraceEnabled ? c.traceLevel : '0'}
IfhTrace         = ${c.ifhTraceEnabled ? c.traceLevel : '0'}
RetryComm        = ${c.retryComm}
UbattHandling    = ${c.ubattHandling}
IgnitionHandling = ${c.ignitionHandling}

[TCP]
RemoteHost       = ${c.remoteHost}
Port             = ${c.port}
TimeoutConnect   = 2000
TimeoutReceive   = 2000
TimeResponsePending = 5000`;
  };

  const render = () => {
    const s = bmwState.getState();
    const c = s.ediabasConfig;
    const filteredTrace = s.ediabasTrace.filter((t) => filterApp === 'ALL' || t.sourceApp === filterApp);

    content.innerHTML = `
      <div class="ista-header" style="background:linear-gradient(90deg,#1d2d3a,#2c5364);">
        <div style="display:flex;align-items:center;gap:8px;">
          <img src="${BMW_ICONS.ediabas}" alt="EDIABAS" style="width:26px;height:26px;" />
          <div>
            <div style="font-weight:700;font-size:12.5px;">EDIABAS 7.3.0 &amp; IFHSRV32 Server</div>
            <div style="font-size:10px;opacity:0.85;">Interface Handler (${escapeHtml(c.interfaceMode)}) • TCP ${escapeHtml(c.remoteHost)}:${escapeHtml(c.port)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="bmw-sim-badge">${c.simulation ? 'SIM=1' : 'SIM=0'}</span>
          <span class="bmw-status-pill" style="background:#111;color:${s.ediabasServerRunning ? '#2ecc71' : '#ef4444'};border-color:#555;">
            <span class="bmw-led ${s.ediabasServerRunning ? 'green' : 'red'}"></span>
            IFHSRV32 ${s.ediabasServerRunning ? 'UP' : 'DOWN'}
          </span>
        </div>
      </div>

      <div class="bmw-toolbar">
        <button id="edi-toggle-srv" class="bmw-btn ${s.ediabasServerRunning ? 'bmw-btn-danger' : 'bmw-btn-success'}">
          ${s.ediabasServerRunning ? 'Stop IFHSRV32' : 'Start IFHSRV32'}
        </button>
        <button id="edi-ping-btn" class="bmw-btn bmw-btn-primary">Test IFH / Ping</button>
        <button id="edi-export-trc" class="bmw-btn">Export api.trc</button>
        <button id="edi-clear-trc" class="bmw-btn">Clear Trace</button>
        ${pingResult ? `<span class="bmw-mono" style="font-size:10.5px;color:#065f46;font-weight:700;">${escapeHtml(pingResult)}</span>` : ''}
      </div>

      <div class="bmw-tabs">
        <button class="bmw-tab ${activeTab === 'monitor' ? 'active' : ''}" data-tab="monitor">API Trace Monitor (${s.ediabasTrace.length})</button>
        <button class="bmw-tab ${activeTab === 'config' ? 'active' : ''}" data-tab="config">EDIABAS.INI Editor</button>
        <button class="bmw-tab ${activeTab === 'obd' ? 'active' : ''}" data-tab="obd">OBD.INI / ENET</button>
        <button class="bmw-tab ${activeTab === 'paths' ? 'active' : ''}" data-tab="paths">SGBD / ECU Files</button>
      </div>

      <div class="bmw-body">
        ${
          activeTab === 'monitor'
            ? `
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <span style="font-size:11px;font-weight:600;">Filter Source:</span>
            ${['ALL', 'ISTA+', 'E-Sys', 'Tool32', 'WinKFP', 'DeepOBD', 'EDIABAS']
              .map(
                (src) =>
                  `<button class="bmw-btn ${filterApp === src ? 'bmw-btn-primary' : ''}" data-filter-src="${src}" style="padding:2px 6px;font-size:10px;">${src}</button>`,
              )
              .join('')}
          </div>
          <div style="flex:1;overflow:auto;border:1px solid #888;background:#fff;">
            <table class="bmw-table bmw-mono">
              <thead>
                <tr>
                  <th style="width:65px;">Time</th>
                  <th style="width:68px;">Client</th>
                  <th style="width:98px;">SGBD</th>
                  <th style="width:120px;">apiJob</th>
                  <th style="width:62px;">Status</th>
                  <th style="width:52px;">ms</th>
                  <th>Result / Detail</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filteredTrace.length === 0
                    ? `<tr><td colspan="7" style="text-align:center;color:#666;padding:12px;">No EDIABAS API calls captured yet. Run a job in Tool32, ISTA+, E-Sys, WinKFP, or DeepOBD.</td></tr>`
                    : filteredTrace
                        .map(
                          (t) => `
                  <tr>
                    <td>${escapeHtml(t.timestamp)}</td>
                    <td><strong>${escapeHtml(t.sourceApp)}</strong></td>
                    <td>${escapeHtml(t.sgbd)}</td>
                    <td>${escapeHtml(t.job)}${t.args ? `(${escapeHtml(t.args)})` : ''}</td>
                    <td><span class="bmw-badge ${t.status === 'OKAY' ? 'ok' : t.status === 'PENDING' ? 'info' : t.status === 'WARN' ? 'warning' : 'fault'}">${t.status}</span></td>
                    <td>${t.latencyMs}</td>
                    <td style="font-family:Inter,sans-serif;">${escapeHtml(t.detail)}</td>
                  </tr>
                `,
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        `
            : activeTab === 'config'
            ? `
          <div class="bmw-panel">
            <div class="bmw-panel-title">
              <span>C:\\EDIABAS\\BIN\\EDIABAS.INI</span>
              <button id="edi-download-ini" class="bmw-btn">Download EDIABAS.INI</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;">
              <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
                Interface
                <select id="edi-if-mode" class="bmw-select">
                  <option value="ENET" ${c.interfaceMode === 'ENET' ? 'selected' : ''}>ENET (F/G/I Series)</option>
                  <option value="STD:OBD" ${c.interfaceMode === 'STD:OBD' ? 'selected' : ''}>STD:OBD (K+DCAN)</option>
                  <option value="STD:CAN" ${c.interfaceMode === 'STD:CAN' ? 'selected' : ''}>STD:CAN</option>
                  <option value="REMOTE" ${c.interfaceMode === 'REMOTE' ? 'selected' : ''}>REMOTE (ICOM / IFH)</option>
                </select>
              </label>
              <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
                RemoteHost
                <input id="edi-host" class="bmw-input bmw-mono" value="${escapeHtml(c.remoteHost)}" />
              </label>
              <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
                TCP Port
                <input id="edi-port" class="bmw-input bmw-mono" value="${escapeHtml(c.port)}" />
              </label>
              <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
                TraceLevel
                <select id="edi-trace-lvl" class="bmw-select">
                  <option value="0" ${c.traceLevel === '0' ? 'selected' : ''}>0 (Off)</option>
                  <option value="1" ${c.traceLevel === '1' ? 'selected' : ''}>1 (Errors Only)</option>
                  <option value="2" ${c.traceLevel === '2' ? 'selected' : ''}>2 (API Calls)</option>
                  <option value="3" ${c.traceLevel === '3' ? 'selected' : ''}>3 (Full Raw Hex)</option>
                </select>
              </label>
              <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
                EcuPath
                <input id="edi-ecupath" class="bmw-input bmw-mono" value="${escapeHtml(c.ecuPath)}" />
              </label>
              <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
                RetryComm
                <input id="edi-retry" class="bmw-input bmw-mono" value="${escapeHtml(c.retryComm)}" />
              </label>
            </div>
            <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:11px;padding-top:4px;">
              <label><input type="checkbox" id="edi-sim" ${c.simulation ? 'checked' : ''} /> Simulation = 1</label>
              <label><input type="checkbox" id="edi-apitrace" ${c.apiTraceEnabled ? 'checked' : ''} /> ApiTrace</label>
              <label><input type="checkbox" id="edi-ifhtrace" ${c.ifhTraceEnabled ? 'checked' : ''} /> IfhTrace</label>
              <label><input type="checkbox" id="edi-ubatt" ${c.ubattHandling === '1' ? 'checked' : ''} /> UbattHandling</label>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button id="edi-save-ini" class="bmw-btn bmw-btn-primary">Apply &amp; Reload EDIABAS.INI</button>
              ${configNotice ? `<span style="font-size:11px;color:#065f46;font-weight:600;">${escapeHtml(configNotice)}</span>` : ''}
            </div>
          </div>
          <div class="bmw-panel">
            <div class="bmw-panel-title"><span>Live Generated Preview</span></div>
            <pre class="tool32-results" style="height:170px;margin:0;">${escapeHtml(buildEdiabasIni())}</pre>
          </div>
        `
            : activeTab === 'obd'
            ? `
          <div class="bmw-panel">
            <div class="bmw-panel-title"><span>C:\\EDIABAS\\BIN\\OBD.INI (K+DCAN) &amp; ENET Binding</span></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <pre class="tool32-results" style="margin:0;color:#d2e8ff;">[OBD]
Port=Com4
Hardware=OBD
RETRY=ON
UBATT=ON
; FTDI latency timer recommended: 1ms
; Baudrate: 115200 (D-CAN) / 9600 (K-Line)
; Active Serial: ${escapeHtml(s.serialPortLabel || 'None (Simulated COM4)')}</pre>
              <pre class="tool32-results" style="margin:0;color:#a5f3fc;">[ENET_DOIP]
Adapter=RJ45 Ethernet (Link-Local)
LocalIP=169.254.250.10
Netmask=255.255.0.0
GatewayIP=${escapeHtml(c.remoteHost)}
ControlPort=6811
DiagnosticPort=${escapeHtml(c.port)}
AutoDiscovery=UDP/6811</pre>
            </div>
          </div>
        `
            : `
          <div class="bmw-panel">
            <div class="bmw-panel-title"><span>Loaded SGBD (.PRG) Group Files for ${bmwState.getProfile().chassis}</span></div>
            <table class="bmw-table bmw-mono">
              <thead><tr><th>SGBD File</th><th>ECU</th><th>Bus</th><th>Address</th><th>Family</th><th>Version</th></tr></thead>
              <tbody>
                ${bmwState
                  .getEffectiveEcus()
                  .map(
                    (e) => `
                  <tr>
                    <td><strong>${escapeHtml(e.sgbd)}</strong></td>
                    <td>${escapeHtml(e.name)}</td>
                    <td>${escapeHtml(e.bus)}</td>
                    <td>${escapeHtml(e.address)}</td>
                    <td>${escapeHtml(e.ecuFamily)}</td>
                    <td>v4.12 (SP-Daten)</td>
                  </tr>
                `,
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
        }
      </div>

      <div class="bmw-statusbar">
        <span>Active Vehicle: <strong>${bmwState.getProfile().chassis} ${escapeHtml(bmwState.getProfile().model)}</strong></span>
        <span class="bmw-mono">UBATT=${s.voltageV.toFixed(2)}V • KL15=${s.kl15Ignition ? '1' : '0'} • TRACE=${c.traceLevel}</span>
      </div>
    `;

    content.querySelectorAll('[data-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        activeTab = (el as HTMLElement).dataset.tab as EdiabasTab;
        render();
      });
    });

    content.querySelectorAll('[data-filter-src]').forEach((el) => {
      el.addEventListener('click', () => {
        filterApp = (el as HTMLElement).dataset.filterSrc || 'ALL';
        render();
      });
    });

    content.querySelector('#edi-toggle-srv')?.addEventListener('click', () => {
      bmwState.setEdiabasServerRunning(!bmwState.getState().ediabasServerRunning);
    });

    content.querySelector('#edi-ping-btn')?.addEventListener('click', () => {
      const st = bmwState.getState();
      if (!st.ediabasServerRunning) {
        pingResult = 'ERR_IFH_0018: IFHSRV32 stopped!';
        bmwState.logTrace('EDIABAS', 'IFHSRV32', 'ifhPing', st.ediabasConfig.interfaceMode, 'ERROR', 2, 'Server daemon is stopped.');
      } else {
        const ms = 12 + Math.floor(Math.random() * 19);
        pingResult = `IFH OK (${ms}ms) — UBATT=${st.voltageV.toFixed(2)}V`;
        bmwState.logTrace('EDIABAS', 'IFHSRV32', 'ifhPing', `${st.ediabasConfig.interfaceMode}:${st.ediabasConfig.port}`, 'OKAY', ms, `Responded with UBATT=${st.voltageV.toFixed(2)}V, IGN=${st.kl15Ignition ? 'ON' : 'OFF'}`);
      }
      render();
    });

    content.querySelector('#edi-clear-trc')?.addEventListener('click', () => {
      bmwState.clearTrace();
    });

    content.querySelector('#edi-export-trc')?.addEventListener('click', () => {
      const lines = bmwState
        .getState()
        .ediabasTrace.map((t) => `${t.timestamp} [${t.sourceApp}] ${t.sgbd}::${t.job}(${t.args}) -> ${t.status} (${t.latencyMs}ms) | ${t.detail}`)
        .join('\n');
      downloadTextFile(`api_${bmwState.getProfile().chassis}.trc`, lines || 'Empty trace');
    });

    content.querySelector('#edi-download-ini')?.addEventListener('click', () => {
      downloadTextFile('EDIABAS.INI', buildEdiabasIni());
    });

    content.querySelector('#edi-save-ini')?.addEventListener('click', () => {
      const interfaceMode = (content.querySelector('#edi-if-mode') as HTMLSelectElement).value as any;
      const remoteHost = (content.querySelector('#edi-host') as HTMLInputElement).value.trim() || '169.254.128.42';
      const port = (content.querySelector('#edi-port') as HTMLInputElement).value.trim() || '6801';
      const traceLevel = (content.querySelector('#edi-trace-lvl') as HTMLSelectElement).value as any;
      const ecuPath = (content.querySelector('#edi-ecupath') as HTMLInputElement).value.trim() || 'C:\\EDIABAS\\ECU';
      const retryComm = (content.querySelector('#edi-retry') as HTMLInputElement).value.trim() || '1';
      const simulation = (content.querySelector('#edi-sim') as HTMLInputElement).checked;
      const apiTraceEnabled = (content.querySelector('#edi-apitrace') as HTMLInputElement).checked;
      const ifhTraceEnabled = (content.querySelector('#edi-ifhtrace') as HTMLInputElement).checked;
      const ubattHandling = (content.querySelector('#edi-ubatt') as HTMLInputElement).checked ? '1' : '0';

      bmwState.updateEdiabasConfig({
        interfaceMode,
        remoteHost,
        port,
        traceLevel,
        ecuPath,
        retryComm,
        simulation,
        apiTraceEnabled,
        ifhTraceEnabled,
        ubattHandling,
      });
      bmwState.logTrace('EDIABAS', 'EDIABAS.INI', 'reload_config', `IFH=${interfaceMode}`, 'OKAY', 22, 'Configuration applied & reloaded by IFHSRV32.');
      configNotice = 'Saved & reloaded!';
      render();
      setTimeout(() => {
        configNotice = '';
      }, 2500);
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
