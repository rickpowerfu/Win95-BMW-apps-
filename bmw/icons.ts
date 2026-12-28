/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export const BMW_ICONS: Record<string, string> = {
  bmwLauncher: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="2" y="2" width="44" height="44" rx="6" fill="#1c2331" stroke="#c0c0c0" stroke-width="2"/>
      <circle cx="24" cy="24" r="16" fill="#0d1117" stroke="#e6edf3" stroke-width="2.5"/>
      <path d="M24 10 A14 14 0 0 1 38 24 L24 24 Z" fill="#1c69d4"/>
      <path d="M24 38 A14 14 0 0 1 10 24 L24 24 Z" fill="#1c69d4"/>
      <path d="M24 10 A14 14 0 0 0 10 24 L24 24 Z" fill="#ffffff"/>
      <path d="M24 38 A14 14 0 0 0 38 24 L24 24 Z" fill="#ffffff"/>
      <circle cx="24" cy="24" r="14" fill="none" stroke="#111" stroke-width="1"/>
      <rect x="14" y="38" width="20" height="5" rx="1" fill="#00b359"/>
    </svg>
  `),
  istaPlus: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="2" y="4" width="44" height="40" rx="3" fill="#e5e8ec" stroke="#003b73" stroke-width="2.5"/>
      <rect x="4" y="6" width="40" height="9" fill="#00529b"/>
      <circle cx="9" cy="10.5" r="2.5" fill="#fff"/>
      <circle cx="15" cy="10.5" r="2.5" fill="#5aa9ff"/>
      <rect x="7" y="19" width="10" height="8" fill="#1a9b47" stroke="#0e5b29"/>
      <rect x="20" y="19" width="10" height="8" fill="#d9a100" stroke="#7a5b00"/>
      <rect x="33" y="19" width="8" height="8" fill="#d42b2b" stroke="#7a1414"/>
      <path d="M12 27 V33 H37 V27 M25 27 V37" stroke="#00529b" stroke-width="2.2" fill="none"/>
      <rect x="17" y="35" width="16" height="6" rx="1" fill="#00529b"/>
      <text x="25" y="40" font-family="Arial,sans-serif" font-size="5" fill="#fff" text-anchor="middle" font-weight="bold">ISTA+</text>
    </svg>
  `),
  esysPro: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="3" y="3" width="42" height="42" rx="4" fill="#1f3a60" stroke="#d0d8e4" stroke-width="2"/>
      <rect x="7" y="7" width="34" height="8" fill="#0f2340"/>
      <text x="24" y="13.5" font-family="Consolas,monospace" font-size="7" fill="#58d5ff" text-anchor="middle" font-weight="bold">E-SYS</text>
      <rect x="8" y="19" width="10" height="20" fill="#d9e2ec"/>
      <rect x="21" y="19" width="19" height="4" fill="#4da3ff"/>
      <rect x="21" y="26" width="19" height="4" fill="#ffffff"/>
      <rect x="21" y="33" width="19" height="4" fill="#00d27f"/>
      <path d="M10 23 h6 M10 28 h6 M10 33 h6" stroke="#1f3a60" stroke-width="1.5"/>
    </svg>
  `),
  tool32: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="3" y="3" width="42" height="42" rx="2" fill="#c0c0c0" stroke="#000" stroke-width="2"/>
      <rect x="5" y="5" width="38" height="8" fill="#000080"/>
      <text x="24" y="11" font-family="Arial,sans-serif" font-size="6.5" fill="#fff" text-anchor="middle" font-weight="bold">TOOL32</text>
      <rect x="6" y="16" width="36" height="25" fill="#111"/>
      <text x="9" y="24" font-family="Consolas,monospace" font-size="6" fill="#00ff66">&gt; fs_lesen</text>
      <text x="9" y="31" font-family="Consolas,monospace" font-size="5.5" fill="#ffff66">JOB: OKAY</text>
      <text x="9" y="38" font-family="Consolas,monospace" font-size="5.5" fill="#00d5ff">0x12 MSD80</text>
    </svg>
  `),
  winkfp: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="3" y="3" width="42" height="42" rx="3" fill="#d4d0c8" stroke="#404040" stroke-width="2"/>
      <rect x="5" y="5" width="38" height="8" fill="#6b0f1a"/>
      <text x="24" y="11" font-family="Arial,sans-serif" font-size="6.5" fill="#fff" text-anchor="middle" font-weight="bold">WinKFP</text>
      <rect x="8" y="18" width="32" height="10" fill="#222" stroke="#555"/>
      <rect x="10" y="20" width="21" height="6" fill="#ff9900"/>
      <path d="M27 30 l-5 7 h5 l-2 6 8-9 h-5 l3-4z" fill="#e63946" stroke="#111" stroke-width="0.8"/>
      <text x="10" y="40" font-family="Consolas,monospace" font-size="6" fill="#000" font-weight="bold">ZB</text>
    </svg>
  `),
  ediabas: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="3" y="4" width="42" height="40" rx="3" fill="#2c3e50" stroke="#95a5a6" stroke-width="2"/>
      <rect x="7" y="8" width="34" height="9" rx="1" fill="#1a252f" stroke="#2ecc71"/>
      <circle cx="12" cy="12.5" r="2.2" fill="#2ecc71"/>
      <circle cx="19" cy="12.5" r="2.2" fill="#f1c40f"/>
      <text x="32" y="14.5" font-family="Consolas,monospace" font-size="5.5" fill="#2ecc71" text-anchor="middle">IFH</text>
      <rect x="7" y="20" width="34" height="9" rx="1" fill="#1a252f" stroke="#3498db"/>
      <text x="24" y="26.5" font-family="Consolas,monospace" font-size="6" fill="#5dade2" text-anchor="middle">EDIABAS</text>
      <rect x="7" y="32" width="34" height="8" rx="1" fill="#1a252f" stroke="#7f8c8d"/>
      <text x="24" y="38" font-family="Consolas,monospace" font-size="5.5" fill="#ecf0f1" text-anchor="middle">:6801 ENET</text>
    </svg>
  `),
  deepObd: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="3" y="2" width="42" height="44" rx="8" fill="#121820" stroke="#00c8ff" stroke-width="2.5"/>
      <path d="M11 30 A14 14 0 1 1 37 30" fill="none" stroke="#2c3e50" stroke-width="5" stroke-linecap="round"/>
      <path d="M11 30 A14 14 0 0 1 31 12" fill="none" stroke="#00e676" stroke-width="5" stroke-linecap="round"/>
      <path d="M31 12 A14 14 0 0 1 37 30" fill="none" stroke="#ff5252" stroke-width="5" stroke-linecap="round"/>
      <line x1="24" y1="26" x2="32" y2="16" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="24" cy="26" r="3" fill="#00c8ff"/>
      <text x="24" y="40" font-family="Arial,sans-serif" font-size="6.2" fill="#00e676" text-anchor="middle" font-weight="bold">DeepOBD</text>
    </svg>
  `),
  ncdEditor: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
      <rect x="4" y="3" width="40" height="42" rx="3" fill="#1a237e" stroke="#d0d8e4" stroke-width="2"/>
      <rect x="7" y="6" width="34" height="8" fill="#0277bd"/>
      <text x="24" y="12.2" font-family="Consolas,monospace" font-size="6.8" fill="#fff" text-anchor="middle" font-weight="bold">.NCD</text>
      <rect x="7" y="17" width="34" height="24" fill="#0d1117" stroke="#5c6bc0"/>
      <text x="10" y="25" font-family="Consolas,monospace" font-size="5.6" fill="#79c0ff">00 1A FF</text>
      <text x="10" y="32" font-family="Consolas,monospace" font-size="5.6" fill="#fde68a">01 00 4F</text>
      <text x="10" y="39" font-family="Consolas,monospace" font-size="5.6" fill="#7ee787">FF 03 0A</text>
    </svg>
  `),
};
