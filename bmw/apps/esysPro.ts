/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, delay, downloadTextFile, escapeHtml } from '../state';
import { BMW_ICONS } from '../icons';
import { SALAPA_CATALOG } from '../vehicleData';

type EsysSection = 'coding' | 'fa' | 'cheats' | 'vcm' | 'ai';

export function initEsysPro(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let section: EsysSection = 'coding';
  let selectedEcuId = '';
  let codingProgress = 0;
  let codingBusy = false;
  let statusMsg = 'Token active: Launcher PRO v3.7 • PSdZData Lite loaded';
  let faInput = '';
  let aiQuery = '';
  let aiResponse = '';
  let aiBusy = false;

  const ensureValidEcu = () => {
    const p = bmwState.getProfile();
    const codable = p.ecus.filter((e) => e.codingReady);
    if (!codable.some((e) => e.id === selectedEcuId)) {
      selectedEcuId = p.fdlParams[0]?.ecuId || codable[0]?.id || p.ecus[0]?.id || '';
    }
  };

  const exportFaXml = () => {
    const p = bmwState.getProfile();
    const s = bmwState.getState();
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<faList>
  <id name="FA_${p.chassis}" />
  <standardFA>
    <header createdBy="E-Sys Pro" date="${new Date().toISOString().slice(0, 10)}" vinLong="${p.vin}" />
    <series>${p.chassis}</series>
    <typeKey>${p.chassis}</typeKey>
    <paintCode>${p.paintCode.split(' ')[0]}</paintCode>
    <fabricCode>${p.interiorCode.split(' ')[0]}</fabricCode>
    <eWords />
    <saCodes>
${s.faCodes.map((c) => `      <saCode>${c}</saCode>`).join('\n')}
    </saCodes>
  </standardFA>
</faList>`;
    downloadTextFile(`FA_${p.chassis}_${p.vin.slice(-7)}.xml`, xml, 'application/xml;charset=utf-8');
    statusMsg = `Exported FA_${p.chassis}.xml (${s.faCodes.length} SALAPA elements).`;
    render();
  };

  const exportNcd = () => {
    const p = bmwState.getProfile();
    const ecu = bmwState.getEffectiveEcu(selectedEcuId);
    const params = p.fdlParams.filter((x) => x.ecuId === selectedEcuId);
    const s = bmwState.getState();
    const body = params
      .map((fp) => {
        const val = s.fdlValues[fp.id] || fp.defaultVal;
        const opt = fp.options.find((o) => o.value === val);
        return `[${fp.section}]\n${fp.name} = ${val} ; (${opt?.hex || '0x00'}) ${fp.label}`;
      })
      .join('\n\n');
    downloadTextFile(`${ecu?.cafd || selectedEcuId}.ncd.txt`, `; E-Sys Pro NCD Backup — ${p.vin}\n; ECU: ${ecu?.name || selectedEcuId}\n\n${body}`);
    statusMsg = `Saved NCD backup for ${ecu?.name || selectedEcuId}.`;
    render();
  };

  const executeCodeFdl = async (targetEcuId: string) => {
    if (codingBusy) return;
    const st = bmwState.getState();
    if (!st.connected || !st.kl15Ignition) {
      statusMsg = 'Error: Connect interface & turn KL15 Ignition ON before coding.';
      render();
      return;
    }
    const diff = bmwState.getFdlDiffCount(targetEcuId);
    if (diff === 0) {
      statusMsg = `No pending FDL changes on ${targetEcuId}. Modify a parameter first.`;
      render();
      return;
    }
    codingBusy = true;
    codingProgress = 12;
    statusMsg = `Reading SVT & verifying CAF signature for ${targetEcuId}...`;
    render();
    await delay(300);
    codingProgress = 48;
    statusMsg = `Writing ${diff} FDL parameter(s) via ENET/UDS...`;
    render();
    await delay(420);
    codingProgress = 82;
    statusMsg = `Executing CAF commit & ECU reset on ${targetEcuId}...`;
    render();
    await delay(320);
    const written = bmwState.commitFdlCoding(targetEcuId);
    codingProgress = 100;
    codingBusy = false;
    statusMsg = `CAF coded successfully! (${written} parameter(s) written to ${targetEcuId}, ECU reset OK)`;
    await bmwState.triggerEcuReset(targetEcuId, 'E-Sys');
    render();
  };

  const render = () => {
    ensureValidEcu();
    const s = bmwState.getState();
    const p = bmwState.getProfile();
    const totalDiffs = bmwState.getFdlDiffCount();
    const ecuParams = p.fdlParams.filter((fp) => fp.ecuId === selectedEcuId);
    const codableEcus = bmwState.getEffectiveEcus().filter((e) => e.codingReady);

    content.innerHTML = `
      <div class="ista-header" style="background:linear-gradient(90deg,#162b49,#20467a);">
        <div style="display:flex;align-items:center;gap:8px;">
          <img src="${BMW_ICONS.esysPro}" alt="E-Sys Pro" style="width:26px;height:26px;" />
          <div>
            <div style="font-weight:700;font-size:12.5px;">E-Sys Pro 3.38 + Launcher PRO — ${escapeHtml(p.chassis)}</div>
            <div style="font-size:10px;opacity:0.85;">Target: ${escapeHtml(p.iLevelCurrent)} • PSdZData v4.46 • Token Valid</div>
          </div>
        </div>
        <span class="bmw-sim-badge">SIM</span>
      </div>

      <div class="bmw-toolbar">
        <button id="esys-read-fa" class="bmw-btn">Read FA</button>
        <button id="esys-read-svt" class="bmw-btn">Read SVT</button>
        <button id="esys-code-fdl" class="bmw-btn bmw-btn-primary" ${codingBusy || totalDiffs === 0 ? 'disabled' : ''}>
          ${codingBusy ? 'Coding...' : `Code FDL (${totalDiffs} pending)`}
        </button>
        <button id="esys-revert-btn" class="bmw-btn" ${totalDiffs === 0 ? 'disabled' : ''}>Revert Draft</button>
        <button id="esys-export-ncd" class="bmw-btn">Backup .NCD</button>
      </div>

      ${
        codingBusy || codingProgress === 100
          ? `<div style="padding:3px 8px;background:#e4ecf5;border-bottom:1px solid #999;">
               <div class="ista-progress-wrap"><div class="ista-progress-fill" style="width:${codingProgress}%"></div></div>
             </div>`
          : ''
      }

      <div class="esys-split">
        <div class="esys-sidebar">
          <div style="font-size:9.5px;font-weight:700;color:#4a607a;padding:2px 4px;text-transform:uppercase;">Expert Mode</div>
          <button class="esys-nav-btn ${section === 'coding' ? 'active' : ''}" data-sec="coding">Coding (SVT/CAFD)</button>
          <button class="esys-nav-btn ${section === 'fa' ? 'active' : ''}" data-sec="fa">FA-Editor (VO)</button>
          <button class="esys-nav-btn ${section === 'cheats' ? 'active' : ''}" data-sec="cheats">FDL CheatSheets</button>
          <button class="esys-nav-btn ${section === 'vcm' ? 'active' : ''}" data-sec="vcm">VCM Master</button>
          <div style="font-size:9.5px;font-weight:700;color:#4a607a;padding:8px 4px 2px 4px;text-transform:uppercase;">Assistant</div>
          <button class="esys-nav-btn ${section === 'ai' ? 'active' : ''}" data-sec="ai">AI Coding Assist</button>
        </div>

        <div class="bmw-body">
          ${
            section === 'coding'
              ? `
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <label style="font-size:11px;font-weight:700;">ECU / CAFD:
                <select id="esys-ecu-select" class="bmw-select bmw-mono">
                  ${codableEcus
                    .map((e) => {
                      const cnt = p.fdlParams.filter((fp) => fp.ecuId === e.id).length;
                      const d = bmwState.getFdlDiffCount(e.id);
                      return `<option value="${e.id}" ${e.id === selectedEcuId ? 'selected' : ''}>${escapeHtml(e.name)} — ${escapeHtml(e.cafd || e.sgbd)} (${cnt} FDL${d ? `, *${d}` : ''})</option>`;
                    })
                    .join('')}
                </select>
              </label>
              <button id="esys-code-this" class="bmw-btn bmw-btn-success" ${codingBusy || bmwState.getFdlDiffCount(selectedEcuId) === 0 ? 'disabled' : ''}>Code Selected ECU</button>
            </div>
            <div style="flex:1;overflow:auto;border:1px solid #888;background:#fff;">
              <table class="bmw-table">
                <thead>
                  <tr>
                    <th>Section / Parameter</th>
                    <th>Description</th>
                    <th style="width:185px;">Ausgelesen (Werte)</th>
                    <th style="width:65px;">State</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    ecuParams.length === 0
                      ? `<tr><td colspan="4" style="padding:14px;text-align:center;color:#666;">No editable FDL entries mapped for ${escapeHtml(selectedEcuId)} on this chassis. Select KOMBI, FEM/FRM/BDC, HU_NBT, or ACSM.</td></tr>`
                      : ecuParams
                          .map((fp) => {
                            const cur = s.fdlValues[fp.id] ?? fp.defaultVal;
                            const saved = s.fdlSavedValues[fp.id] ?? fp.defaultVal;
                            const dirty = cur !== saved;
                            return `
                      <tr class="${dirty ? 'selected-row' : ''}">
                        <td>
                          <div style="font-size:9.5px;color:#555;" class="bmw-mono">${escapeHtml(fp.section)}</div>
                          <div class="bmw-mono" style="font-weight:700;color:#003b73;">${escapeHtml(fp.name)}</div>
                        </td>
                        <td><strong>${escapeHtml(fp.label)}</strong><div style="font-size:10px;color:#444;">${escapeHtml(fp.description)}</div></td>
                        <td>
                          <select class="bmw-select bmw-mono" style="width:100%;" data-fdl-id="${fp.id}">
                            ${fp.options
                              .map(
                                (o) => `<option value="${escapeHtml(o.value)}" ${cur === o.value ? 'selected' : ''}>${escapeHtml(o.label)} [${o.hex}]</option>`,
                              )
                              .join('')}
                          </select>
                        </td>
                        <td><span class="bmw-badge ${dirty ? 'warning' : 'ok'}">${dirty ? 'MODIFIED' : 'CODED'}</span></td>
                      </tr>
                    `;
                          })
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          `
              : section === 'fa'
              ? `
            <div class="bmw-panel">
              <div class="bmw-panel-title">
                <span>Vehicle Order (FA / SALAPA-Elements) — ${p.chassis}</span>
                <button id="esys-export-fa" class="bmw-btn">Export FA .XML</button>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <input id="esys-fa-input" class="bmw-input bmw-mono" style="width:110px;text-transform:uppercase;" placeholder="e.g. 2TB" maxlength="3" value="${escapeHtml(faInput)}" />
                <button id="esys-fa-add" class="bmw-btn bmw-btn-primary">Add VO Code</button>
                <span style="font-size:10.5px;color:#555;">Click &times; on any chip to remove. Changes persist locally.</span>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:5px;padding-top:4px;">
                ${s.faCodes
                  .map((code) => {
                    const info = SALAPA_CATALOG.find((c) => c.code === code);
                    return `<span class="fa-chip" title="${escapeHtml(info?.label || 'Custom Option')}">${escapeHtml(code)} <button data-rm-fa="${code}" title="Remove">&times;</button></span>`;
                  })
                  .join('')}
              </div>
            </div>
            <div class="bmw-panel" style="flex:1;overflow:auto;">
              <div class="bmw-panel-title"><span>SALAPA Option Quick-Catalog</span></div>
              <table class="bmw-table">
                <thead><tr><th>Code</th><th>Description</th><th>Category</th><th>Action</th></tr></thead>
                <tbody>
                  ${SALAPA_CATALOG.map((item) => {
                    const has = s.faCodes.includes(item.code);
                    return `
                      <tr>
                        <td class="bmw-mono"><strong>${item.code}</strong></td>
                        <td>${escapeHtml(item.label)}</td>
                        <td>${item.category}</td>
                        <td><button class="bmw-btn" data-toggle-fa="${item.code}">${has ? 'Remove' : 'Add'}</button></td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `
              : section === 'cheats'
              ? `
            <div class="bmw-panel">
              <div class="bmw-panel-title">
                <span>One-Click FDL CheatCodes for ${p.chassis}</span>
                <button id="esys-apply-all-cheats" class="bmw-btn bmw-btn-success" ${totalDiffs === 0 ? 'disabled' : ''}>Code All Pending (${totalDiffs})</button>
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;">
                ${p.fdlParams
                  .map((fp) => {
                    const cur = s.fdlValues[fp.id] ?? fp.defaultVal;
                    const altOpt = fp.options.find((o) => o.value !== fp.defaultVal) || fp.options[0];
                    const isCustom = cur !== fp.defaultVal;
                    return `
                      <div class="bmw-panel" style="background:${isCustom ? '#eef6ff' : '#fafafa'};">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                          <strong style="font-size:11px;">${escapeHtml(fp.label)}</strong>
                          <span class="bmw-badge ${isCustom ? 'info' : 'ok'}">${escapeHtml(fp.ecuId)}</span>
                        </div>
                        <div style="font-size:10px;color:#444;">${escapeHtml(fp.description)}</div>
                        <button class="bmw-btn ${isCustom ? '' : 'bmw-btn-primary'}" data-cheat-id="${fp.id}" data-cheat-val="${escapeHtml(isCustom ? fp.defaultVal : altOpt.value)}">
                          ${isCustom ? 'Restore Stock' : `Enable: ${escapeHtml(altOpt.label)}`}
                        </button>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          `
              : section === 'vcm'
              ? `
            <div class="bmw-panel">
              <div class="bmw-panel-title"><span>Vehicle Configuration Management (VCM)</span></div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11px;">
                <div><strong>VIN Long:</strong> <span class="bmw-mono">${escapeHtml(p.vin)}</span></div>
                <div><strong>I-Step (Shipment):</strong> <span class="bmw-mono">${escapeHtml(p.iLevelFactory)}</span></div>
                <div><strong>I-Step (Current):</strong> <span class="bmw-mono">${escapeHtml(p.iLevelCurrent)}</span></div>
                <div><strong>I-Step (Target):</strong> <span class="bmw-mono">${escapeHtml(p.iLevelCurrent)}</span></div>
                <div><strong>FA Elements:</strong> ${s.faCodes.length}</div>
                <div><strong>Last Coding Time:</strong> ${s.lastCodingAt || 'Never'}</div>
              </div>
            </div>
            <div class="bmw-panel">
              <div class="bmw-panel-title"><span>SVT Actual (Installed Control Units)</span></div>
              <table class="bmw-table bmw-mono">
                <thead><tr><th>ECU</th><th>HWEL</th><th>BTLD</th><th>SWFL</th><th>CAFD</th></tr></thead>
                <tbody>
                  ${bmwState
                    .getEffectiveEcus()
                    .map(
                      (e) => `<tr><td><strong>${escapeHtml(e.name)}</strong></td><td>${escapeHtml(e.hwNumber)}</td><td>${escapeHtml(e.btld)}</td><td>${escapeHtml(e.swfl)}</td><td>${escapeHtml(e.cafd || '—')}</td></tr>`,
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
              : `
            <div class="bmw-panel">
              <div class="bmw-panel-title"><span>AI Coding Assistant (Gemini)</span></div>
              <div style="font-size:11px;color:#444;">Ask for FDL coding parameters, VO retrofit codes, or E-Sys steps for your <strong>${p.year} ${p.chassis} ${escapeHtml(p.model)}</strong>.</div>
              <div style="display:flex;gap:6px;">
                <input id="esys-ai-input" class="bmw-input" style="flex:1;" placeholder="e.g. How do I VO code 2TB Sport Auto or fold mirrors on lock?" value="${escapeHtml(aiQuery)}" />
                <button id="esys-ai-send" class="bmw-btn bmw-btn-primary" ${aiBusy ? 'disabled' : ''}>${aiBusy ? 'Thinking...' : 'Ask AI'}</button>
              </div>
              ${aiResponse ? `<div class="bmw-ai-output">${escapeHtml(aiResponse)}</div>` : ''}
            </div>
          `
          }
        </div>
      </div>

      <div class="bmw-statusbar">
        <span>${escapeHtml(statusMsg)}</span>
        <span class="bmw-mono">Pending: ${totalDiffs} • KL30: ${s.voltageV.toFixed(2)}V</span>
      </div>
    `;

    content.querySelectorAll('[data-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        section = (btn as HTMLElement).dataset.sec as EsysSection;
        render();
      });
    });

    content.querySelector('#esys-read-fa')?.addEventListener('click', () => {
      bmwState.logTrace('E-Sys', 'VCM', 'read_fa', bmwState.getProfile().chassis, 'OKAY', 44, `Read ${bmwState.getState().faCodes.length} SALAPA elements.`);
      statusMsg = `FA read OK (${bmwState.getState().faCodes.length} VO codes).`;
      section = 'fa';
      render();
    });
    content.querySelector('#esys-read-svt')?.addEventListener('click', () => {
      bmwState.logTrace('E-Sys', 'VCM', 'read_svt_actual', bmwState.getProfile().chassis, 'OKAY', 92, `Read ${bmwState.getEffectiveEcus().length} ECUs.`);
      statusMsg = `SVT Actual read OK (${bmwState.getEffectiveEcus().length} ECUs).`;
      render();
    });
    content.querySelector('#esys-code-fdl')?.addEventListener('click', () => {
      void executeCodeFdl(selectedEcuId);
    });
    content.querySelector('#esys-code-this')?.addEventListener('click', () => {
      void executeCodeFdl(selectedEcuId);
    });
    content.querySelector('#esys-revert-btn')?.addEventListener('click', () => {
      bmwState.resetFdlDraft();
      statusMsg = 'Reverted uncommitted FDL draft values.';
    });
    content.querySelector('#esys-export-ncd')?.addEventListener('click', exportNcd);
    content.querySelector('#esys-ecu-select')?.addEventListener('change', (e) => {
      selectedEcuId = (e.target as HTMLSelectElement).value;
      render();
    });
    content.querySelectorAll('[data-fdl-id]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const id = (sel as HTMLElement).dataset.fdlId!;
        bmwState.setFdlDraft(id, (e.target as HTMLSelectElement).value);
      });
    });

    content.querySelector('#esys-export-fa')?.addEventListener('click', exportFaXml);
    content.querySelector('#esys-fa-input')?.addEventListener('input', (e) => {
      faInput = (e.target as HTMLInputElement).value.toUpperCase();
    });
    content.querySelector('#esys-fa-add')?.addEventListener('click', () => {
      if (bmwState.addFaCode(faInput)) {
        statusMsg = `Added VO element ${faInput}.`;
        faInput = '';
      } else {
        statusMsg = 'Enter a valid unique 3-character SALAPA code (e.g. 2TB).';
      }
      render();
    });
    content.querySelectorAll('[data-rm-fa]').forEach((btn) => {
      btn.addEventListener('click', () => {
        bmwState.removeFaCode((btn as HTMLElement).dataset.rmFa!);
      });
    });
    content.querySelectorAll('[data-toggle-fa]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = (btn as HTMLElement).dataset.toggleFa!;
        if (bmwState.getState().faCodes.includes(code)) bmwState.removeFaCode(code);
        else bmwState.addFaCode(code);
      });
    });

    content.querySelectorAll('[data-cheat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.cheatId!;
        const val = (btn as HTMLElement).dataset.cheatVal!;
        bmwState.setFdlDraft(id, val);
        const fp = p.fdlParams.find((x) => x.id === id);
        if (fp) selectedEcuId = fp.ecuId;
        statusMsg = `Staged FDL change for ${fp?.name || id}. Click "Code All Pending" to write.`;
        render();
      });
    });
    content.querySelector('#esys-apply-all-cheats')?.addEventListener('click', async () => {
      const targetEcus = [...new Set(p.fdlParams.filter((fp) => s.fdlValues[fp.id] !== s.fdlSavedValues[fp.id]).map((fp) => fp.ecuId))];
      for (const eId of targetEcus) {
        await executeCodeFdl(eId);
      }
    });

    content.querySelector('#esys-ai-input')?.addEventListener('input', (e) => {
      aiQuery = (e.target as HTMLInputElement).value;
    });
    content.querySelector('#esys-ai-send')?.addEventListener('click', async () => {
      if (!aiQuery.trim()) return;
      aiBusy = true;
      render();
      const prompt = `You are a BMW E-Sys Pro coding specialist. Vehicle: ${p.year} ${p.chassis} ${p.model} (Current FA: ${s.faCodes.join(',')}).\nUser question: ${aiQuery}\nGive exact ECU/CAFD/FDL parameter names or SALAPA VO steps concisely (under 180 words).`;
      aiResponse = await bmwState.askGemini(prompt);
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
