/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import './bmw.css';
import { BMW_ICONS } from './icons';
import { initBmwLauncher } from './apps/launcher';
import { initIstaPlus } from './apps/istaPlus';
import { initEsysPro } from './apps/esysPro';
import { initTool32 } from './apps/tool32';
import { initWinKfp } from './apps/winkfp';
import { initEdiabasApp } from './apps/ediabas';
import { initDeepObd } from './apps/deepObd';
import { initNcdEditor } from './apps/ncdEditor';

export const BMW_APP_META: Record<string, { title: string; icon: string }> = {
  bmwLauncher: { title: 'BMW Tools', icon: BMW_ICONS.bmwLauncher },
  istaPlus: { title: 'ISTA+', icon: BMW_ICONS.istaPlus },
  esysPro: { title: 'E-Sys Pro', icon: BMW_ICONS.esysPro },
  tool32: { title: 'Tool32', icon: BMW_ICONS.tool32 },
  winkfp: { title: 'WinKFP', icon: BMW_ICONS.winkfp },
  ediabas: { title: 'EDIABAS', icon: BMW_ICONS.ediabas },
  deepObd: { title: 'DeepOBD', icon: BMW_ICONS.deepObd },
  ncdEditor: { title: 'NCD Editor', icon: BMW_ICONS.ncdEditor },
};

export function hydrateBmwDesktopIcons(): void {
  Object.keys(BMW_ICONS).forEach((appId) => {
    const img = document.querySelector(`.icon[data-app="${appId}"] img`) as HTMLImageElement | null;
    if (img) {
      img.src = BMW_ICONS[appId];
    }
  });
}

export function initBmwApp(
  appName: string,
  windowEl: HTMLDivElement,
  openApp: (name: string) => void,
): boolean {
  switch (appName) {
    case 'bmwLauncher':
      initBmwLauncher(windowEl, openApp);
      return true;
    case 'istaPlus':
      initIstaPlus(windowEl);
      return true;
    case 'esysPro':
      initEsysPro(windowEl);
      return true;
    case 'tool32':
      initTool32(windowEl);
      return true;
    case 'winkfp':
      initWinKfp(windowEl);
      return true;
    case 'ediabas':
      initEdiabasApp(windowEl);
      return true;
    case 'deepObd':
      initDeepObd(windowEl);
      return true;
    case 'ncdEditor':
      initNcdEditor(windowEl);
      return true;
    default:
      return false;
  }
}
