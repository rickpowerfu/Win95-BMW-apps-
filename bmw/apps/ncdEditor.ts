/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, downloadTextFile, escapeHtml } from '../state';
import { BMW_ICONS } from '../icons';

type NcdTab = 'tree' | 'hex' | 'compare' | 'checksum';

interface NcdEntry {
  id: string;
  section: string;
  name: string;
  label: string;
  description: string;
  offset: number;
  mask: string;
  origVal: string;
  curVal: string;
  origHex: string;
  curHex: string;
  options: { label: string; value: string; hex: string }[];
  linkedFdlId?: string;
}

function crc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function parseHexByte(s: string): number {
  const clean = s.replace(/0x/i, '').replace(/[^0-9a-f]/gi, '');
  const n = parseInt(clean || '0', 16);
  return Number.isFinite(n) ? n & 0xff : 0;
}

function byteToHex(n: number): string {
  return `0x${(n & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

function encodeTextToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function buildDemoNcdBuffer(cafd: string, entries: NcdEntry[]): Uint8Array {
  // Deterministic realistic NCD-like binary layout: 16-byte header + CAF ID + section bytes + CRC footer
  const header = encodeTextToBytes(`BMWNCD01${cafd.padEnd(28, ' ').slice(0, 28)}`);
  const maxOffset = entries.reduce((m, e) => Math.max(m, e.offset), 0);
  const size = Math.max(256, header.length + maxOffset + 32);
  const buf = new Uint8Array(size);
  buf.set(header, 0);
  for (let i = header.length; i < size; i++) {
    buf[i] = (i * 17 + 0x35) & 0xff;
  }
  entries.forEach((e) => {
    const pos = header.length + e.offset;
    if (pos < buf.length) {
      buf[pos] = parseHexByte(e.curHex);
    }
  });
  return buf;
}

function parseTextNcd(raw: string): NcdEntry[] {
  const entries: NcdEntry[] = [];
  let section = '3000 GENERAL';
  let idx = 0;
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('//') || line.startsWith('#')) continue;
    const secMatch = line.match(/^\[(.+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim();
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_.\-]+)\s*=\s*([^;]+?)(?:;\s*(.*))?$/);
    if (kv) {
      const name = kv[1].trim();
      const valRaw = kv[2].trim();
      const comment = (kv[3] || '').trim();
      const hexMatch = comment.match(/0x([0-9a-fA-F]{2})/) || valRaw.match(/werte\s*=\s*([0-9a-fA-F]{2})/i);
      const hex = hexMatch ? `0x${hexMatch[1].toUpperCase()}` : byteToHex(valRaw === 'aktiv' ? 1 : 0);
      entries.push({
        id: `txt-${idx}`,
        section,
        name,
        label: comment.replace(/^\(0x[0-9a-fA-F]+\)\s*/, '') || name,
        description: `Imported parameter from section ${section}`,
        offset: idx * 4,
        mask: '0xFF',
        origVal: valRaw,
        curVal: valRaw,
        origHex: hex,
        curHex: hex,
        options: [
          { label: valRaw, value: valRaw, hex },
          { label: 'nicht_aktiv', value: 'nicht_aktiv', hex: '0x00' },
          { label: 'aktiv', value: 'aktiv', hex: '0x01' },
        ].filter((v, i, arr) => arr.findIndex((x) => x.value === v.value) === i),
      });
      idx++;
    }
  }
  return entries;
}

export function initNcdEditor(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let activeTab: NcdTab = 'tree';
  let fileName = '';
  let sourceKind: 'vehicle' | 'file-text' | 'file-bin' = 'vehicle';
  let selectedEcuId = '';
  let search = '';
  let onlyModified = false;
  let entries: NcdEntry[] = [];
  let rawBytes = new Uint8Array(0);
  let baselineBytes = new Uint8Array(0);
  let baselineName = 'Original';
  let selectedByteIdx = 0;
  let statusMsg = 'Loaded live CAFD from active BMW vehicle.';
  let sha256Hex = '—';
  let aiBusy = false;
  let aiOutput = '';

  const headerOffset = () => (sourceKind === 'vehicle' ? 36 : 0);

  const recomputeSha256 = async () => {
    try {
      const digest = await crypto.subtle.digest('SHA-256', rawBytes);
      sha256Hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
        .join('')
        .slice(0, 32) + '…';
    } catch {
      sha256Hex = 'Unavailable';
    }
    const el = content.querySelector('#ncd-sha256');
    if (el) el.textContent = sha256Hex;
  };

  const loadFromVehicleEcu = (ecuId?: string) => {
    const p = bmwState.getProfile();
    const s = bmwState.getState();
    const codable = p.ecus.filter((e) => e.codingReady);
    const chosenId =
      ecuId && codable.some((e) => e.id === ecuId)
        ? ecuId
        : p.fdlParams[0]?.ecuId || codable[0]?.id || p.ecus[0]?.id || '';
    selectedEcuId = chosenId;
    const ecu = bmwState.getEffectiveEcu(chosenId);
    const fdlList = p.fdlParams.filter((fp) => fp.ecuId === chosenId);
    sourceKind = 'vehicle';
    fileName = `${ecu?.cafd || chosenId}.ncd`;
    baselineName = `${fileName} (Stock/Saved)`;

    entries = fdlList.map((fp, i) => {
      const savedVal = s.fdlSavedValues[fp.id] ?? fp.defaultVal;
      const curVal = s.fdlValues[fp.id] ?? savedVal;
      const savedOpt = fp.options.find((o) => o.value === savedVal) || fp.options[0];
      const curOpt = fp.options.find((o) => o.value === curVal) || savedOpt;
      return {
        id: fp.id,
        section: fp.section,
        name: fp.name,
        label: fp.label,
        description: fp.description,
        offset: 0x10 + i * 8,
        mask: '0xFF',
        origVal: savedVal,
        curVal,
        origHex: savedOpt?.hex || '0x00',
        curHex: curOpt?.hex || '0x00',
        options: fp.options,
        linkedFdlId: fp.id,
      };
    });

    const origBufferEntries = entries.map((e) => ({ ...e, curHex: e.origHex }));
    baselineBytes = buildDemoNcdBuffer(ecu?.cafd || chosenId, origBufferEntries);
    rawBytes = buildDemoNcdBuffer(ecu?.cafd || chosenId, entries);
    statusMsg = `Loaded ${fileName} from ${p.chassis} (${entries.length} FDL parameter(s), ${rawBytes.length} bytes).`;
    void recomputeSha256();
  };

  const handleFileOpen = async (file: File, asBaseline = false) => {
    const ext = file.name.toLowerCase();
    const isTextLike = ext.endsWith('.txt') || ext.endsWith('.fwl') || ext.endsWith('.trc') || ext.endsWith('.ini') || ext.endsWith('.xml');
    const ab = await file.arrayBuffer();
    const bytes = new Uint8Array(ab);

    if (asBaseline) {
      baselineBytes = bytes;
      baselineName = file.name;
      statusMsg = `Loaded comparison baseline: ${file.name} (${bytes.length} bytes).`;
      activeTab = 'compare';
      render();
      return;
    }

    // Detect if a ".ncd" file is actually ASCII text exported by E-Sys / our tool
    const sampleAscii = Array.from(bytes.slice(0, Math.min(80, bytes.length))).every(
      (b) => b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126),
    );

    fileName = file.name;
    rawBytes = new Uint8Array(bytes);
    baselineBytes = new Uint8Array(bytes);
    baselineName = `${file.name} (Original)`;

    if (isTextLike || (sampleAscii && bytes.length > 0)) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const parsed = parseTextNcd(text);
      sourceKind = 'file-text';
      entries = parsed;
      activeTab = parsed.length > 0 ? 'tree' : 'hex';
      statusMsg = `Opened ${file.name} (${parsed.length} parsed FDL entries, ${bytes.length} bytes).`;
    } else {
      sourceKind = 'file-bin';
      entries = [];
      activeTab = 'hex';
      statusMsg = `Opened binary NCD ${file.name} (${bytes.length} bytes) in Hex Inspector.`;
    }
    selectedByteIdx = 0;
    void recomputeSha256();
    render();
  };

  const diffCount = () => {
    let n = 0;
    const len = Math.max(rawBytes.length, baselineBytes.length);
    for (let i = 0; i < len; i++) {
      if (rawBytes[i] !== baselineBytes[i]) n++;
    }
    return n;
  };

  const exportBinaryNcd = () => {
    const blob = new Blob([rawBytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName.endsWith('.ncd') ? fileName : `${fileName}.ncd`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    statusMsg = `Exported binary NCD (${rawBytes.length} bytes, CRC32=${crc32(rawBytes)}).`;
    render();
  };

  const exportFwlText = () => {
    const p = bmwState.getProfile();
    const body = entries
      .map((e) => `[${e.section}]\n${e.name} = ${e.curVal} ; (${e.curHex}) ${e.label}`)
      .join('\n\n');
    downloadTextFile(
      `${fileName.replace(/\.ncd$/i, '')}.fwl.txt`,
      `; NCD Editor & Viewer Export — ${fileName}\n; Vehicle: ${p.year} ${p.chassis} ${p.model} (${p.vin})\n; CRC32: ${crc32(rawBytes)}\n\n${body || '; Binary file — switch to Hex tab to inspect bytes.'}`,
    );
    statusMsg = `Exported decoded .FWL/.TXT trace.`;
    render();
  };

  const renderHexDump = () => {
    const rows: string[] = [];
    const limit = Math.min(rawBytes.length, 4096); // keep UI crisp for very large files
    for (let base = 0; base < limit; base += 16) {
      const addr = base.toString(16).toUpperCase().padStart(6, '0');
      const hexCells: string[] = [];
      let ascii = '';
      for (let i = 0; i < 16; i++) {
        const idx = base + i;
        if (idx < rawBytes.length) {
          const b = rawBytes[idx];
          const changed = idx < baselineBytes.length && b !== baselineBytes[idx];
          const sel = idx === selectedByteIdx;
          hexCells.push(
            `<span class="ncd-byte ${changed ? 'changed' : ''} ${sel ? 'selected' : ''}" data-byte-idx="${idx}">${b.toString(16).toUpperCase().padStart(2, '0')}</span>`,
          );
          ascii += b >= 32 && b <= 126 ? escapeHtml(String.fromCharCode(b)) : '.';
        } else {
          hexCells.push('<span class="ncd-byte empty">  </span>');
          ascii += ' ';
        }
      }
      rows.push(`<div class="ncd-hex-row"><span class="ncd-hex-addr">${addr}</span><span class="ncd-hex-cols">${hexCells.join('')}</span><span class="ncd-hex-ascii">${ascii}</span></div>`);
    }
    if (rawBytes.length > limit) {
      rows.push(`<div style="color:#9ca3af;padding:6px 0;">… Showing first ${limit} of ${rawBytes.length} bytes.</div>`);
    }
    return rows.join('');
  };

  const renderCompareRows = () => {
    const diffs: { offset: number; a: number | undefined; b: number | undefined; param?: string }[] = [];
    const maxLen = Math.min(Math.max(rawBytes.length, baselineBytes.length), 8192);
    const hOff = headerOffset();
    for (let i = 0; i < maxLen; i++) {
      if (rawBytes[i] !== baselineBytes[i]) {
        const ent = entries.find((e) => hOff + e.offset === i);
        diffs.push({ offset: i, a: baselineBytes[i], b: rawBytes[i], param: ent ? `${ent.name} (${ent.label})` : undefined });
      }
    }
    if (diffs.length === 0) {
      return `<tr><td colspan="4" style="text-align:center;color:#065f46;padding:16px;font-weight:600;">No differences found between Baseline and Active NCD.</td></tr>`;
    }
    return diffs
      .map(
        (d) => `
      <tr>
        <td class="bmw-mono"><strong>0x${d.offset.toString(16).toUpperCase().padStart(4, '0')}</strong></td>
        <td class="bmw-mono" style="color:#991b1b;">${d.a !== undefined ? byteToHex(d.a) : '—'}</td>
        <td class="bmw-mono" style="color:#065f46;font-weight:700;">${d.b !== undefined ? byteToHex(d.b) : '—'}</td>
        <td>${escapeHtml(d.param || 'Raw byte modification')}</td>
      </tr>
    `,
      )
      .join('');
  };

  const render = () => {
    const p = bmwState.getProfile();
    const codableEcus = bmwState.getEffectiveEcus().filter((e) => e.codingReady);
    const changedTotal = diffCount();
    const q = search.trim().toLowerCase();
    const filtered = entries.filter((e) => {
      if (onlyModified && e.curHex === e.origHex && e.curVal === e.origVal) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.label.toLowerCase().includes(q) ||
        e.section.toLowerCase().includes(q) ||
        e.curVal.toLowerCase().includes(q) ||
        byteToHex(headerOffset() + e.offset).toLowerCase().includes(q)
      );
    });
    const selByte = rawBytes[selectedByteIdx] ?? 0;

    content.innerHTML = `
      <div class="ista-header" style="background:linear-gradient(90deg,#1a237e,#283593 60%,#0277bd);">
        <div style="display:flex;align-items:center;gap:8px;">
          <img src="${BMW_ICONS.ncdEditor}" alt="NCD Editor" style="width:26px;height:26px;border-radius:3px;" />
          <div>
            <div style="font-weight:700;font-size:12.5px;">NCD File Editor &amp; Viewer — ${escapeHtml(fileName)}</div>
            <div style="font-size:10px;opacity:0.88;">${rawBytes.length} bytes • CRC32: ${crc32(rawBytes)} • ${changedTotal} modified byte(s)</div>
          </div>
        </div>
        <span class="bmw-sim-badge">${sourceKind === 'vehicle' ? 'LIVE CAFD' : sourceKind === 'file-bin' ? 'BINARY NCD' : 'TEXT FWL'}</span>
      </div>

      <div class="bmw-toolbar" style="justify-content:space-between;">
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <label class="bmw-btn bmw-btn-primary" style="cursor:pointer;">
            📂 Open .NCD / .TXT
            <input id="ncd-file-open" type="file" accept=".ncd,.cafd,.txt,.fwl,.trc,.bin" style="display:none;" />
          </label>
          <select id="ncd-ecu-load" class="bmw-select bmw-mono" title="Load CAFD from active BMW vehicle">
            ${codableEcus
              .map(
                (e) =>
                  `<option value="${e.id}" ${sourceKind === 'vehicle' && e.id === selectedEcuId ? 'selected' : ''}>${escapeHtml(p.chassis)} · ${escapeHtml(e.name)} (${escapeHtml(e.cafd || e.sgbd)})</option>`,
              )
              .join('')}
          </select>
          <button id="ncd-sync-esys" class="bmw-btn bmw-btn-success" ${sourceKind !== 'vehicle' ? 'disabled' : ''}>Apply to E-Sys</button>
          <button id="ncd-revert-all" class="bmw-btn" ${changedTotal === 0 ? 'disabled' : ''}>Revert</button>
          <button id="ncd-exp-bin" class="bmw-btn">Export .NCD</button>
          <button id="ncd-exp-txt" class="bmw-btn">Export .FWL</button>
        </div>
      </div>

      <div class="bmw-tabs">
        <button class="bmw-tab ${activeTab === 'tree' ? 'active' : ''}" data-ncd-tab="tree">FDL Editor (${entries.length})</button>
        <button class="bmw-tab ${activeTab === 'hex' ? 'active' : ''}" data-ncd-tab="hex">Hex Viewer / Editor</button>
        <button class="bmw-tab ${activeTab === 'compare' ? 'active' : ''}" data-ncd-tab="compare">Compare / Diff (${changedTotal})</button>
        <button class="bmw-tab ${activeTab === 'checksum' ? 'active' : ''}" data-ncd-tab="checksum">Checksum &amp; AI</button>
      </div>

      <div class="bmw-body">
        ${
          activeTab === 'tree'
            ? `
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input id="ncd-search" class="bmw-input" style="flex:1;min-width:160px;" placeholder="Search parameter, section, value, or offset..." value="${escapeHtml(search)}" />
            <label style="font-size:11px;display:flex;align-items:center;gap:4px;">
              <input id="ncd-only-mod" type="checkbox" ${onlyModified ? 'checked' : ''} /> Modified only
            </label>
          </div>
          <div style="flex:1;overflow:auto;border:1px solid #888;background:#fff;">
            <table class="bmw-table">
              <thead>
                <tr>
                  <th style="width:62px;">Offset</th>
                  <th>Section / Parameter</th>
                  <th>Description</th>
                  <th style="width:175px;">Ausgelesen</th>
                  <th style="width:68px;">Hex</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filtered.length === 0
                    ? `<tr><td colspan="5" style="text-align:center;color:#666;padding:16px;">${entries.length === 0 ? 'Binary NCD opened without decoded FDL mapping. Switch to <b>Hex Viewer / Editor</b> tab to inspect and edit raw bytes, or load a vehicle CAFD / .FWL text file.' : 'No parameters match your filter.'}</td></tr>`
                    : filtered
                        .map((e) => {
                          const mod = e.curHex !== e.origHex || e.curVal !== e.origVal;
                          return `
                    <tr class="${mod ? 'selected-row' : ''}">
                      <td class="bmw-mono">0x${(headerOffset() + e.offset).toString(16).toUpperCase().padStart(4, '0')}</td>
                      <td>
                        <div class="bmw-mono" style="font-size:9.5px;color:#555;">${escapeHtml(e.section)}</div>
                        <div class="bmw-mono" style="font-weight:700;color:#1a237e;">${escapeHtml(e.name)}</div>
                      </td>
                      <td><strong>${escapeHtml(e.label)}</strong><div style="font-size:10px;color:#444;">${escapeHtml(e.description)}</div></td>
                      <td>
                        <select class="bmw-select bmw-mono" style="width:100%;" data-ncd-val="${e.id}">
                          ${e.options.map((o) => `<option value="${escapeHtml(o.value)}" ${e.curVal === o.value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
                        </select>
                      </td>
                      <td>
                        <input class="bmw-input bmw-mono" style="width:60px;text-align:center;" data-ncd-hex="${e.id}" value="${escapeHtml(e.curHex)}" maxlength="4" />
                      </td>
                    </tr>
                  `;
                        })
                        .join('')
                }
              </tbody>
            </table>
          </div>
        `
            : activeTab === 'hex'
            ? `
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#eceae4;padding:5px 8px;border:1px solid #999;font-size:11px;">
            <span class="bmw-mono"><strong>Offset:</strong> 0x${selectedByteIdx.toString(16).toUpperCase().padStart(6, '0')}</span>
            <span class="bmw-mono"><strong>Dec:</strong> ${selByte}</span>
            <span class="bmw-mono"><strong>Bin:</strong> ${selByte.toString(2).padStart(8, '0')}</span>
            <label class="bmw-mono" style="display:flex;align-items:center;gap:4px;">
              <strong>Edit Byte (Hex):</strong>
              <input id="ncd-byte-edit" class="bmw-input bmw-mono" style="width:52px;text-align:center;" value="${selByte.toString(16).toUpperCase().padStart(2, '0')}" maxlength="2" />
            </label>
            <button id="ncd-byte-apply" class="bmw-btn bmw-btn-primary">Write Byte</button>
          </div>
          <div class="ncd-hex-view">${renderHexDump()}</div>
          <div style="font-size:10px;color:#555;">Click any hex byte to inspect or edit it. <span style="background:#7c2d12;color:#fde68a;padding:0 4px;">Highlighted bytes</span> differ from baseline.</div>
        `
            : activeTab === 'compare'
            ? `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div style="font-size:11px;">Baseline: <strong class="bmw-mono">${escapeHtml(baselineName)}</strong> (${baselineBytes.length}B) vs Active: <strong class="bmw-mono">${escapeHtml(fileName)}</strong> (${rawBytes.length}B)</div>
            <label class="bmw-btn" style="cursor:pointer;">
              Compare Against File…
              <input id="ncd-baseline-open" type="file" accept=".ncd,.cafd,.txt,.fwl,.bin" style="display:none;" />
            </label>
          </div>
          <div style="flex:1;overflow:auto;border:1px solid #888;background:#fff;">
            <table class="bmw-table">
              <thead><tr><th style="width:85px;">Offset</th><th style="width:85px;">Baseline</th><th style="width:85px;">Active</th><th>Decoded Parameter</th></tr></thead>
              <tbody>${renderCompareRows()}</tbody>
            </table>
          </div>
        `
            : `
          <div class="bmw-panel">
            <div class="bmw-panel-title"><span>File Integrity &amp; Checksums</span></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11px;" class="bmw-mono">
              <div><strong>File:</strong> ${escapeHtml(fileName)}</div>
              <div><strong>Size:</strong> ${rawBytes.length} bytes</div>
              <div><strong>CRC32:</strong> ${crc32(rawBytes)}</div>
              <div><strong>SHA-256:</strong> <span id="ncd-sha256">${escapeHtml(sha256Hex)}</span></div>
              <div><strong>Modified Bytes:</strong> ${changedTotal}</div>
              <div><strong>Source:</strong> ${escapeHtml(sourceKind)}</div>
            </div>
          </div>
          <div class="bmw-panel">
            <div class="bmw-panel-title">
              <span>AI NCD / FDL Explainer (Gemini)</span>
              <button id="ncd-ai-btn" class="bmw-btn bmw-btn-primary" ${aiBusy ? 'disabled' : ''}>${aiBusy ? 'Analyzing...' : 'Explain Changes / Parameters'}</button>
            </div>
            ${aiOutput ? `<div class="bmw-ai-output">${escapeHtml(aiOutput)}</div>` : `<div style="font-size:11px;color:#555;">Summarizes the active NCD file parameters and any pending byte/value changes for your ${escapeHtml(p.chassis)} ${escapeHtml(p.model)}.</div>`}
          </div>
        `
        }
      </div>

      <div class="bmw-statusbar">
        <span>${escapeHtml(statusMsg)}</span>
        <span class="bmw-mono">CRC32: ${crc32(rawBytes)} • Δ${changedTotal}B</span>
      </div>
    `;

    content.querySelector('#ncd-file-open')?.addEventListener('change', (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) void handleFileOpen(f, false);
    });
    content.querySelector('#ncd-baseline-open')?.addEventListener('change', (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) void handleFileOpen(f, true);
    });
    content.querySelector('#ncd-ecu-load')?.addEventListener('change', (e) => {
      loadFromVehicleEcu((e.target as HTMLSelectElement).value);
      render();
    });
    content.querySelector('#ncd-sync-esys')?.addEventListener('click', () => {
      if (sourceKind !== 'vehicle') return;
      entries.forEach((ent) => {
        if (ent.linkedFdlId) bmwState.setFdlDraft(ent.linkedFdlId, ent.curVal);
      });
      statusMsg = `Synced ${entries.length} parameter(s) into E-Sys Pro draft for ${selectedEcuId}. Open E-Sys Pro to Code FDL.`;
      bmwState.logTrace('E-Sys', `${selectedEcuId}`, 'ncd_import_draft', fileName, 'OKAY', 24, statusMsg);
      render();
    });
    content.querySelector('#ncd-revert-all')?.addEventListener('click', () => {
      rawBytes = new Uint8Array(baselineBytes);
      entries.forEach((e) => {
        e.curVal = e.origVal;
        e.curHex = e.origHex;
      });
      statusMsg = 'Reverted all uncommitted NCD edits.';
      void recomputeSha256();
      render();
    });
    content.querySelector('#ncd-exp-bin')?.addEventListener('click', exportBinaryNcd);
    content.querySelector('#ncd-exp-txt')?.addEventListener('click', exportFwlText);

    content.querySelectorAll('[data-ncd-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        activeTab = (el as HTMLElement).dataset.ncdTab as NcdTab;
        render();
      });
    });

    const searchEl = content.querySelector('#ncd-search') as HTMLInputElement | null;
    searchEl?.addEventListener('input', () => {
      search = searchEl.value;
      render();
      const s2 = content.querySelector('#ncd-search') as HTMLInputElement | null;
      s2?.focus();
      s2?.setSelectionRange(search.length, search.length);
    });
    content.querySelector('#ncd-only-mod')?.addEventListener('change', (e) => {
      onlyModified = (e.target as HTMLInputElement).checked;
      render();
    });

    content.querySelectorAll('[data-ncd-val]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const id = (sel as HTMLElement).dataset.ncdVal!;
        const ent = entries.find((x) => x.id === id);
        if (!ent) return;
        const val = (e.target as HTMLSelectElement).value;
        const opt = ent.options.find((o) => o.value === val);
        ent.curVal = val;
        if (opt) {
          ent.curHex = opt.hex;
          const pos = headerOffset() + ent.offset;
          if (pos < rawBytes.length) rawBytes[pos] = parseHexByte(opt.hex);
        }
        statusMsg = `Updated ${ent.name} -> ${ent.curVal} (${ent.curHex})`;
        void recomputeSha256();
        render();
      });
    });

    content.querySelectorAll('[data-ncd-hex]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const id = (inp as HTMLElement).dataset.ncdHex!;
        const ent = entries.find((x) => x.id === id);
        if (!ent) return;
        const b = parseHexByte((e.target as HTMLInputElement).value);
        ent.curHex = byteToHex(b);
        const matchOpt = ent.options.find((o) => parseHexByte(o.hex) === b);
        if (matchOpt) ent.curVal = matchOpt.value;
        const pos = headerOffset() + ent.offset;
        if (pos < rawBytes.length) rawBytes[pos] = b;
        statusMsg = `Set ${ent.name} hex -> ${ent.curHex}`;
        void recomputeSha256();
        render();
      });
    });

    content.querySelectorAll('.ncd-byte:not(.empty)').forEach((el) => {
      el.addEventListener('click', () => {
        selectedByteIdx = Number((el as HTMLElement).dataset.byteIdx);
        render();
      });
    });
    content.querySelector('#ncd-byte-apply')?.addEventListener('click', () => {
      const inp = content.querySelector('#ncd-byte-edit') as HTMLInputElement | null;
      if (!inp || selectedByteIdx >= rawBytes.length) return;
      const b = parseHexByte(inp.value);
      rawBytes[selectedByteIdx] = b;
      const hOff = headerOffset();
      const ent = entries.find((x) => hOff + x.offset === selectedByteIdx);
      if (ent) {
        ent.curHex = byteToHex(b);
        const matchOpt = ent.options.find((o) => parseHexByte(o.hex) === b);
        if (matchOpt) ent.curVal = matchOpt.value;
      }
      statusMsg = `Wrote ${byteToHex(b)} at offset 0x${selectedByteIdx.toString(16).toUpperCase().padStart(4, '0')}`;
      void recomputeSha256();
      render();
    });

    content.querySelector('#ncd-ai-btn')?.addEventListener('click', async () => {
      aiBusy = true;
      render();
      const mods = entries.filter((e) => e.curHex !== e.origHex || e.curVal !== e.origVal);
      const list = (mods.length > 0 ? mods : entries.slice(0, 8))
        .map((e) => `- ${e.section} / ${e.name}: ${e.origVal} (${e.origHex}) -> ${e.curVal} (${e.curHex})`)
        .join('\n');
      const prompt = `You are a BMW E-Sys NCD/CAFD coding expert. File: ${fileName} (CRC32: ${crc32(rawBytes)}, ${rawBytes.length} bytes, modified bytes: ${changedTotal}).\nParameters:\n${list || 'Raw binary NCD file.'}\nBriefly summarize what these parameters/changes affect and any coding cautions (under 150 words).`;
      aiOutput = await bmwState.askGemini(prompt);
      aiBusy = false;
      render();
    });
  };

  loadFromVehicleEcu();
  render();
}
