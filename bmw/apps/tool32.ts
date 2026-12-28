/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { bmwState, downloadTextFile, escapeHtml } from '../state';
import { BMW_ICONS } from '../icons';
import { TOOL32_JOBS, Tool32Job } from '../vehicleData';

export function initTool32(windowEl: HTMLDivElement): void {
  const content = windowEl.querySelector('.window-content') as HTMLDivElement | null;
  if (!content || content.dataset.bmwInit === '1') return;
  content.dataset.bmwInit = '1';

  let selectedEcuId = bmwState.getProfile().ecus.find((e) => e.id === 'DME')?.id || bmwState.getProfile().ecus[0].id;
  let selectedJobId = TOOL32_JOBS[0].id;
  let jobFilter = '';
  let argInput = TOOL32_JOBS[0].defaultArg;
  let outputLog = `EDIABAS ToolSet 32 (Simulated Runtime)\nSelect a .PRG SGBD file and job, then click Run Job (F5).\n------------------------------------------------------------\n`;
  let aiExplanation = '';
  let aiBusy = false;

  const ensureValidEcu = () => {
    const ecus = bmwState.getEffectiveEcus();
    if (!ecus.some((e) => e.id === selectedEcuId)) {
      selectedEcuId = ecus[0]?.id || 'DME';
    }
  };

  const runJob = async (job: Tool32Job) => {
    const st = bmwState.getState();
    const p = bmwState.getProfile();
    const ecu = bmwState.getEffectiveEcu(selectedEcuId);
    if (!ecu) return;

    const header = `\n>>> apiJob("${ecu.sgbd.replace('.PRG', '')}", "${job.name}", "${argInput}", "")\n`;

    if (!st.ediabasServerRunning) {
      outputLog += `${header}ERR_IFH_0018: IFHSRV32 server is stopped. Start EDIABAS Server first.\n`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'ERROR', 1, 'IFHSRV32 stopped');
      render();
      return;
    }

    if (!st.connected || !st.kl15Ignition) {
      outputLog += `${header}IFH-0009: NO RESPONSE FROM CONTROLUNIT (Check interface & KL15 ignition)\n`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'ERROR', 120, 'No response (KL15 OFF or disconnected)');
      render();
      return;
    }

    let body = '';
    const latency = 28 + Math.floor(Math.random() * 85);

    if (job.name === 'ident') {
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  ID_SG_ADR           = ${ecu.address}\n  ID_BMW_NR           = ${ecu.zbNumber}\n  ID_HW_NR            = ${ecu.hwNumber}\n  ID_SW_NR            = ${ecu.swfl}\n  ID_DATUM            = 14.03.2024\n  ID_E_L_TEXT         = ${ecu.fullName}`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'OKAY', latency, `ZB=${ecu.zbNumber} HW=${ecu.hwNumber}`);
    } else if (job.name === 'aif_lesen') {
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  AIF_FG_NR           = ${p.vin}\n  AIF_ZB_NR           = ${ecu.zbNumber}\n  AIF_SW_NR           = ${ecu.swfl}\n  AIF_DATUM           = 2024-03-14\n  AIF_HAENDLER_NR     = 01111\n  AIF_PROG_NR         = 0x00412`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'OKAY', latency, `AIF_FG_NR=${p.vin}`);
    } else if (job.name === 'fs_lesen' || job.name === 'fs_lesen_detail') {
      const faults = bmwState.getFaultsForEcu(ecu.id);
      if (faults.length === 0) {
        body = `Satz : 0\n  JOB_STATUS          = OKAY\n  F_ORT_NR            = 0 Entries`;
      } else {
        body =
          `Satz : 0\n  JOB_STATUS          = OKAY\n  F_COUNT             = ${faults.length}\n` +
          faults
            .map(
              (f, idx) =>
                `Satz : ${idx + 1}\n  F_ORT_NR            = 0x${f.code}\n  F_ORT_TEXT          = ${f.title}\n  F_SYMPTOM_TEXT      = ${f.status}\n  F_UW_KM             = ${f.mileageKm} km\n  F_HAEUFIGKEIT       = ${f.occurrences}\n  F_UW_UBATT          = ${f.voltageV} V`,
            )
            .join('\n');
      }
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, faults.length > 0 ? 'WARN' : 'OKAY', latency, `${faults.length} DTC(s) read`);
    } else if (job.name === 'fs_loeschen') {
      const removed = bmwState.clearFaults(ecu.id, 'Tool32');
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  DELETED_ENTRIES     = ${removed}`;
    } else if (job.name === 'status_lesen') {
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  STAT_UBATT_WERT     = ${st.voltageV.toFixed(2)} V\n  STAT_KL15_EIN       = ${st.kl15Ignition ? '1' : '0'}\n  STAT_TEMP_KUEHL_WERT= ${st.powerMode === 'running' ? '89.4' : '24.6'} degC\n  STAT_DREHZAHL_WERT  = ${st.powerMode === 'running' ? '780' : '0'} rpm\n  STAT_LD_IST_WERT    = ${st.powerMode === 'running' ? '1018' : '1013'} mbar`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'OKAY', latency, `UBATT=${st.voltageV.toFixed(2)}V`);
    } else if (job.name === 'c_fg_lesen') {
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  FG_NR               = ${p.vin}\n  CHECKSUM            = 0x4E (VALID)`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'OKAY', latency, `VIN=${p.vin}`);
    } else if (job.name === 'steuern_reset') {
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  RESET_MODE          = ${argInput || '1'} (HardReset 0x11 0x01)`;
      outputLog += `${header}${body}\n`;
      render();
      await bmwState.triggerEcuReset(ecu.id, 'Tool32');
      return;
    } else if (job.name === 'steuern_batterietausch_registrieren') {
      bmwState.markBatteryRegistered();
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  BATTERIE_KAPAZITAET = ${argInput || '90Ah_AGM'}\n  REGISTRIERUNG       = ERFOLGREICH`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'OKAY', latency, `Registered ${argInput || '90Ah_AGM'}`);
    } else if (job.name === 'status_injektor_abgleich') {
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  ZYL_1_CODE          = 574223\n  ZYL_2_CODE          = 578219\n  ZYL_3_CODE          = 573226\n  ZYL_4_CODE          = 576221\n  ZYL_5_CODE          = 579215\n  ZYL_6_CODE          = 575224`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'OKAY', latency, 'Read 6 injector IMA/ISA codes');
    } else {
      body = `Satz : 0\n  JOB_STATUS          = OKAY\n  ARG_ECHO            = ${argInput || '(none)'}\n  EXEC_RESULT         = 0x00 (SUCCESS)`;
      bmwState.logTrace('Tool32', ecu.sgbd, job.name, argInput, 'OKAY', latency, `Executed ${job.name}`);
    }

    outputLog += `${header}${body}\n`;
    render();
    const resBox = content.querySelector('.tool32-results');
    if (resBox) resBox.scrollTop = resBox.scrollHeight;
  };

  const render = () => {
    ensureValidEcu();
    const s = bmwState.getState();
    const ecus = bmwState.getEffectiveEcus();
    const selectedEcu = ecus.find((e) => e.id === selectedEcuId) || ecus[0];
    const selectedJob = TOOL32_JOBS.find((j) => j.id === selectedJobId) || TOOL32_JOBS[0];
    const filteredJobs = TOOL32_JOBS.filter(
      (j) =>
        j.name.toLowerCase().includes(jobFilter.toLowerCase()) ||
        j.category.toLowerCase().includes(jobFilter.toLowerCase()),
    );

    content.innerHTML = `
      <div class="bmw-toolbar" style="justify-content:space-between;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <img src="${BMW_ICONS.tool32}" alt="Tool32" style="width:20px;height:20px;" />
          <label style="font-size:11px;font-weight:700;">SGBD (.PRG):
            <select id="t32-ecu-sel" class="bmw-select bmw-mono">
              ${ecus.map((e) => `<option value="${e.id}" ${e.id === selectedEcuId ? 'selected' : ''}>${escapeHtml(e.sgbd)} (${escapeHtml(e.name)} ${escapeHtml(e.address)})</option>`).join('')}
            </select>
          </label>
          <button id="t32-run-btn" class="bmw-btn bmw-btn-primary">▶ Run Job (F5)</button>
          <button id="t32-clear-btn" class="bmw-btn">Clear Results</button>
          <button id="t32-export-btn" class="bmw-btn">Export .TXT</button>
        </div>
        <span class="bmw-sim-badge">SIM</span>
      </div>

      <div class="tool32-grid">
        <div class="tool32-jobs">
          <div style="padding:4px;background:#e0e0e0;border-bottom:1px solid #888;display:flex;flex-direction:column;gap:3px;">
            <strong style="font-size:10.5px;">Select Job (${filteredJobs.length})</strong>
            <input id="t32-job-filter" class="bmw-input" placeholder="Filter jobs..." value="${escapeHtml(jobFilter)}" />
          </div>
          <ul class="tool32-job-list">
            ${filteredJobs
              .map(
                (j) => `<li class="tool32-job-item ${j.id === selectedJobId ? 'active' : ''}" data-job="${j.id}">
                  <div>${escapeHtml(j.name)}</div>
                  <div style="font-size:9px;opacity:0.7;">${j.category}</div>
                </li>`,
              )
              .join('')}
          </ul>
        </div>

        <div class="bmw-panel" style="padding:6px;">
          <div class="bmw-panel-title">
            <span class="bmw-mono">${escapeHtml(selectedEcu?.sgbd || '')} :: ${escapeHtml(selectedJob.name)}</span>
            <button id="t32-ai-btn" class="bmw-btn" ${aiBusy ? 'disabled' : ''}>${aiBusy ? 'Explaining...' : 'Explain Job (AI)'}</button>
          </div>
          <div style="font-size:10.5px;color:#333;">${escapeHtml(selectedJob.summary)}</div>
          <div style="display:flex;gap:6px;align-items:center;">
            <label style="font-size:10.5px;font-weight:700;white-space:nowrap;">Arguments:</label>
            <input id="t32-arg-input" class="bmw-input bmw-mono" style="flex:1;" value="${escapeHtml(argInput)}" placeholder="${escapeHtml(selectedJob.argHint)}" />
          </div>
          ${aiExplanation ? `<div class="bmw-ai-output" style="max-height:95px;">${escapeHtml(aiExplanation)}</div>` : ''}
        </div>

        <pre class="tool32-results">${escapeHtml(outputLog)}</pre>
      </div>

      <div class="bmw-statusbar">
        <div style="display:flex;gap:6px;">
          <span class="bmw-status-pill"><span class="bmw-led ${s.ediabasServerRunning ? 'green' : 'red'}"></span> EDIABAS</span>
          <span class="bmw-status-pill"><span class="bmw-led ${s.kl15Ignition ? 'green' : 'gray'}"></span> KL15</span>
          <span class="bmw-status-pill"><span class="bmw-led ${s.voltageV >= 13.0 ? 'green' : 'amber'}"></span> ${s.voltageV.toFixed(2)}V</span>
        </div>
        <span class="bmw-mono">${escapeHtml(s.ediabasConfig.interfaceMode)} • ${escapeHtml(bmwState.getProfile().vin)}</span>
      </div>
    `;

    content.querySelector('#t32-ecu-sel')?.addEventListener('change', (e) => {
      selectedEcuId = (e.target as HTMLSelectElement).value;
      render();
    });
    content.querySelector('#t32-job-filter')?.addEventListener('input', (e) => {
      jobFilter = (e.target as HTMLInputElement).value;
      render();
      const inp = content.querySelector('#t32-job-filter') as HTMLInputElement | null;
      inp?.focus();
      inp?.setSelectionRange(jobFilter.length, jobFilter.length);
    });
    content.querySelectorAll('[data-job]').forEach((li) => {
      li.addEventListener('click', () => {
        const jId = (li as HTMLElement).dataset.job!;
        selectedJobId = jId;
        const job = TOOL32_JOBS.find((x) => x.id === jId);
        if (job) argInput = job.defaultArg;
        aiExplanation = '';
        render();
      });
      li.addEventListener('dblclick', () => {
        const jId = (li as HTMLElement).dataset.job!;
        const job = TOOL32_JOBS.find((x) => x.id === jId);
        if (job) void runJob(job);
      });
    });
    content.querySelector('#t32-arg-input')?.addEventListener('input', (e) => {
      argInput = (e.target as HTMLInputElement).value;
    });
    content.querySelector('#t32-run-btn')?.addEventListener('click', () => {
      void runJob(selectedJob);
    });
    content.querySelector('#t32-clear-btn')?.addEventListener('click', () => {
      outputLog = '';
      render();
    });
    content.querySelector('#t32-export-btn')?.addEventListener('click', () => {
      downloadTextFile(`tool32_${selectedEcu?.sgbd || 'log'}.txt`, outputLog);
    });
    content.querySelector('#t32-ai-btn')?.addEventListener('click', async () => {
      aiBusy = true;
      render();
      const prompt = `Explain the BMW Tool32 / EDIABAS job "${selectedJob.name}" on SGBD "${selectedEcu?.sgbd}" (arguments: "${selectedJob.argHint}"). State what it does, when technicians use it, and any safety precautions in 3 concise bullet points.`;
      aiExplanation = await bmwState.askGemini(prompt);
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
