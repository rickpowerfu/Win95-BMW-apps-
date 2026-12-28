/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, delay, downloadTextFile, escapeHtml } from '../state';
import { BMW_ICONS } from '../icons';

export function initWinKfp(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let mode: 'comfort' | 'expert' = 'comfort';
  let selectedEcuId = bmwState.getProfile().ecus[0]?.id || 'DME';
  let selectedZb = '';
  let customVin = bmwState.getProfile().vin;
  let writeUif = true;
  let bootUpdate = true;
  let overrideVoltage = false;
  let flashing = false;
  let flashProgress = 0;
  let flashStage = 'Idle — Select ECU family and ZB number to begin.';
  let flashLog = 'WinKFP V5.3.1 (SP-Daten v69.0 Simulated)\nReady. Ensure stable PSU voltage (>=13.0V) before programming.\n';
  let aiResult = '';
  let aiBusy = false;

  const ensureValid = () => {
    const ecus = bmwState.getEffectiveEcus();
    if (!ecus.some((e) => e.id === selectedEcuId)) {
      selectedEcuId = ecus[0]?.id || 'DME';
      selectedZb = ecus[0]?.availableZbs[ecus[0].availableZbs.length - 1] || '';
      customVin = bmwState.getProfile().vin;
    }
    const ecu = ecus.find((e) => e.id === selectedEcuId);
    if (ecu && (!selectedZb || !ecu.availableZbs.includes(selectedZb))) {
      selectedZb = ecu.availableZbs[ecu.availableZbs.length - 1] || ecu.zbNumber;
    }
  };

  const runFlash = async () => {
    if (flashing) return;
    const st = bmwState.getState();
    const ecu = bmwState.getEffectiveEcu(selectedEcuId);
    if (!ecu) return;

    if (!st.connected || !st.kl15Ignition) {
      flashStage = 'ERROR: Interface disconnected or KL15 ignition is OFF.';
      render();
      return;
    }

    if (st.voltageV < 13.0 && !overrideVoltage) {
      flashStage = `BLOCKED: Voltage ${st.voltageV.toFixed(2)}V < 13.0V safety threshold! Enable PSU Charger or check override.`;
      flashLog += `[ABORT] Low terminal 30 voltage (${st.voltageV.toFixed(2)}V). Refusing to flash.\n`;
      render();
      return;
    }

    flashing = true;
    const cleanZb = selectedZb.split(' ')[0];
    const steps: { pct: number; msg: string; log: string; ms: number }[] = [
      { pct: 8, msg: `Loading SP-Daten files (${ecu.ecuFamily}/${cleanZb}.0pa, .0da)...`, log: `Loaded ${cleanZb}.0pa (1420 kB) & ${cleanZb}.0da (128 kB)`, ms: 420 },
      { pct: 18, msg: `Opening diagnostic session & requesting Security Access (0x27)...`, log: `UDS 0x10 0x02 ProgrammingSession OK • Seed/Key unlocked`, ms: 450 },
      { pct: 32, msg: `Erasing flash sectors on ${ecu.name} (${ecu.address})...`, log: `UDS 0x31 EraseMemory [0x80020000 - 0x801FFFFF] OK`, ms: 600 },
      { pct: 55, msg: `Programming flash block 1/2 (TransferData 0x36 @ 64.2 kB/s)...`, log: `TransferData block 0x01–0x20 verified`, ms: 650 },
      { pct: 76, msg: `Programming calibration block 2/2 (${cleanZb}.0da)...`, log: `TransferData block 0x21–0x40 verified`, ms: 600 },
      { pct: 88, msg: `Verifying RSA signature & CRC32 checksum...`, log: `Checksum 0xA4F912C8 == VALID`, ms: 450 },
      { pct: 95, msg: writeUif ? `Writing UIF/AIF (VIN=${customVin}, ZB=${cleanZb})...` : 'Skipping UIF write per configuration.', log: writeUif ? `UIF updated: VIN=${customVin}, ZB=${cleanZb}` : 'UIF skipped', ms: 380 },
      { pct: 100, msg: `Sending Hard Reset (0x11 0x01) — Flash complete!`, log: `=== PROGRAMMING OKAY: ${ecu.name} updated to ZB ${cleanZb} ===`, ms: 350 },
    ];

    flashLog += `\n--- Start ${mode.toUpperCase()} flash: ${ecu.name} (${ecu.ecuFamily}) -> ZB ${selectedZb} ---\n`;
    for (const step of steps) {
      flashProgress = step.pct;
      flashStage = step.msg;
      flashLog += `[${bmwState.nowTime()}] ${step.log}\n`;
      render();
      await delay(step.ms);
    }

    bmwState.applyEcuFlash(ecu.id, selectedZb);
    flashing = false;
    render();
    const logEl = content.querySelector('.tool32-results');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
  };

  const render = () => {
    ensureValid();
    const s = bmwState.getState();
    const p = bmwState.getProfile();
    const ecus = bmwState.getEffectiveEcus();
    const ecu = ecus.find((e) => e.id === selectedEcuId) || ecus[0];
    const voltOk = s.voltageV >= 13.0;

    content.innerHTML = `
      <div class="ista-header" style="background:linear-gradient(90deg,#5c0f18,#8c1c28);">
        <div style="display:flex;align-items:center;gap:8px;">
          <img src="${BMW_ICONS.winkfp}" alt="WinKFP" style="width:26px;height:26px;" />
          <div>
            <div style="font-weight:700;font-size:12.5px;">WinKFP V5.3.1 — ${mode === 'comfort' ? 'Comfort Mode' : 'Expert Mode'}</div>
            <div style="font-size:10px;opacity:0.88;">BMW SP-Daten ECU Flash Programmer (${escapeHtml(p.chassis)})</div>
          </div>
        </div>
        <span class="bmw-sim-badge">SIM</span>
      </div>

      <div class="winkfp-fkeys">
        <button id="wk-f1" class="bmw-btn ${mode === 'comfort' ? 'bmw-btn-primary' : ''}"><strong>F1</strong> Comfort Mode</button>
        <button id="wk-f2" class="bmw-btn ${mode === 'expert' ? 'bmw-btn-primary' : ''}"><strong>F2</strong> Expert Mode</button>
        <button id="wk-f3" class="bmw-btn bmw-btn-danger" ${flashing ? 'disabled' : ''}><strong>F3</strong> Prog. ZB-Update</button>
        <button id="wk-psu" class="bmw-btn ${voltOk ? 'bmw-btn-success' : ''}"><strong>F7</strong> PSU: ${voltOk ? '13.8V OK' : 'Enable PSU'}</button>
      </div>

      <div class="bmw-body">
        ${
          !voltOk
            ? `<div style="background:#fee2e2;border:1px solid #ef4444;color:#991b1b;padding:5px 8px;font-size:11px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span><strong>VOLTAGE WARNING:</strong> KL30 is ${s.voltageV.toFixed(2)}V (&lt;13.0V). Flashing on battery alone risks bricking an ECU.</span>
                <label style="white-space:nowrap;font-weight:600;"><input id="wk-override-v" type="checkbox" ${overrideVoltage ? 'checked' : ''}/> Override</label>
              </div>`
            : ''
        }

        <div class="bmw-panel">
          <div class="bmw-panel-title">
            <span>Target ECU &amp; SP-Daten Assembly (ZB)</span>
            <button id="wk-ai-btn" class="bmw-btn" ${aiBusy ? 'disabled' : ''}>${aiBusy ? 'Checking...' : 'AI ZB Check'}</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;">
            <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
              ECU Family / Module
              <select id="wk-ecu-sel" class="bmw-select bmw-mono" ${flashing ? 'disabled' : ''}>
                ${ecus.map((e) => `<option value="${e.id}" ${e.id === selectedEcuId ? 'selected' : ''}>${escapeHtml(e.ecuFamily)} — ${escapeHtml(e.name)} (Cur ZB: ${escapeHtml(e.zbNumber)})</option>`).join('')}
              </select>
            </label>
            <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
              Target ZB-Number
              <select id="wk-zb-sel" class="bmw-select bmw-mono" ${flashing ? 'disabled' : ''}>
                ${(ecu?.availableZbs || []).map((z) => `<option value="${escapeHtml(z)}" ${z === selectedZb ? 'selected' : ''}>${escapeHtml(z)}</option>`).join('')}
              </select>
            </label>
            <label style="font-size:10.5px;font-weight:600;display:flex;flex-direction:column;gap:2px;">
              VIN for UIF Write
              <input id="wk-vin-inp" class="bmw-input bmw-mono" value="${escapeHtml(customVin)}" maxlength="17" ${flashing ? 'disabled' : ''} />
            </label>
          </div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:11px;padding-top:2px;">
            <label><input id="wk-uif" type="checkbox" ${writeUif ? 'checked' : ''} /> UIF write after programming</label>
            <label><input id="wk-boot" type="checkbox" ${bootUpdate ? 'checked' : ''} /> Bootsector update</label>
            <span class="bmw-mono" style="color:#444;">Files: <b>${escapeHtml(selectedZb.split(' ')[0])}.0pa / .0da</b></span>
          </div>
          ${aiResult ? `<div class="bmw-ai-output" style="max-height:105px;">${escapeHtml(aiResult)}</div>` : ''}
        </div>

        <div class="bmw-panel">
          <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:600;">
            <span>${escapeHtml(flashStage)}</span>
            <span class="bmw-mono">${flashProgress}%</span>
          </div>
          <div class="ista-progress-wrap" style="height:18px;">
            <div class="ista-progress-fill" style="width:${flashProgress}%;background:${flashing ? 'linear-gradient(90deg,#d97706,#f59e0b)' : flashProgress === 100 ? 'linear-gradient(90deg,#15803d,#22c55e)' : 'linear-gradient(90deg,#5c0f18,#8c1c28)'};"></div>
          </div>
          <div style="display:flex;gap:6px;">
            <button id="wk-start-btn" class="bmw-btn bmw-btn-danger" ${flashing ? 'disabled' : ''}>${flashing ? 'Flashing ECU...' : '▶ Start Flash (F3)'}</button>
            <button id="wk-export-log" class="bmw-btn">Export Flash Log</button>
          </div>
        </div>

        <pre class="tool32-results" style="flex:1;min-height:110px;margin:0;color:#ffd580;">${escapeHtml(flashLog)}</pre>
      </div>

      <div class="bmw-statusbar">
        <span>Active ZB: <strong class="bmw-mono">${escapeHtml(ecu?.zbNumber || '')}</strong> • SWFL: <span class="bmw-mono">${escapeHtml(ecu?.swfl || '')}</span></span>
        <span class="bmw-mono"><span class="bmw-led ${voltOk ? 'green' : 'red'}"></span> ${s.voltageV.toFixed(2)}V</span>
      </div>
    `;

    content.querySelector('#wk-f1')?.addEventListener('click', () => {
      mode = 'comfort';
      render();
    });
    content.querySelector('#wk-f2')?.addEventListener('click', () => {
      mode = 'expert';
      render();
    });
    content.querySelector('#wk-f3')?.addEventListener('click', () => void runFlash());
    content.querySelector('#wk-start-btn')?.addEventListener('click', () => void runFlash());
    content.querySelector('#wk-psu')?.addEventListener('click', () => {
      bmwState.setPowerMode(voltOk ? 'battery' : 'psu');
    });
    content.querySelector('#wk-override-v')?.addEventListener('change', (e) => {
      overrideVoltage = (e.target as HTMLInputElement).checked;
      render();
    });
    content.querySelector('#wk-ecu-sel')?.addEventListener('change', (e) => {
      selectedEcuId = (e.target as HTMLSelectElement).value;
      const next = bmwState.getEffectiveEcu(selectedEcuId);
      selectedZb = next?.availableZbs[next.availableZbs.length - 1] || next?.zbNumber || '';
      aiResult = '';
      render();
    });
    content.querySelector('#wk-zb-sel')?.addEventListener('change', (e) => {
      selectedZb = (e.target as HTMLSelectElement).value;
      render();
    });
    content.querySelector('#wk-vin-inp')?.addEventListener('input', (e) => {
      customVin = (e.target as HTMLInputElement).value.toUpperCase();
    });
    content.querySelector('#wk-uif')?.addEventListener('change', (e) => {
      writeUif = (e.target as HTMLInputElement).checked;
    });
    content.querySelector('#wk-boot')?.addEventListener('change', (e) => {
      bootUpdate = (e.target as HTMLInputElement).checked;
    });
    content.querySelector('#wk-export-log')?.addEventListener('click', () => {
      downloadTextFile(`winkfp_${ecu?.ecuFamily || 'flash'}.log`, flashLog);
    });
    content.querySelector('#wk-ai-btn')?.addEventListener('click', async () => {
      aiBusy = true;
      render();
      const prompt = `As a BMW WinKFP flashing specialist, briefly summarize compatibility and precautions for updating ${p.chassis} ${ecu?.name} (${ecu?.ecuFamily}) from ZB ${ecu?.zbNumber} to ZB ${selectedZb} (3 short bullet points, under 120 words).`;
      aiResult = await bmwState.askGemini(prompt);
      aiBusy = false;
      render();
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
