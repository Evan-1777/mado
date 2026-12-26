/* Linear / mono v0.4.0 icon set powered by tree-shaken `lucide` icon data.
   Renders clean inline SVG strings with stroke-width 1.75 matching
   --ui-icon-stroke-width. Native Windows caption glyphs stay on a 10×10 grid. */

import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Ellipsis,
  FileDown,
  FilePlus2,
  FolderOpen,
  Hash,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Replace,
  Save,
  Search,
  Settings,
  Sun,
  Upload,
  WrapText,
  Sigma,
  Columns2,
  SquarePen,
  Eye,
  X,
  type IconNode,
} from 'lucide';

function attrsToString(attrs: Record<string, string | number | undefined>): string {
  let out = '';
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined) continue;
    out += ` ${k}="${String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  }
  return out;
}

function renderLucide(nodes: IconNode, size = 16, strokeWidth = 1.75): string {
  const body = nodes.map(([tag, attrs]) => `<${tag}${attrsToString(attrs)}/>`).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export const ICON_DRAWER_OPEN = renderLucide(PanelLeft, 16);
export const ICON_DRAWER_CLOSE = renderLucide(PanelLeftClose, 16);
export const ICON_NEW = renderLucide(FilePlus2, 15);
export const ICON_OPEN = renderLucide(FolderOpen, 15);
export const ICON_SAVE = renderLucide(Save, 16);
export const ICON_EXPORT = renderLucide(FileDown, 15);
export const ICON_SETTINGS = renderLucide(Settings, 15);
export const ICON_MORE = renderLucide(Ellipsis, 16);
export const ICON_SEARCH = renderLucide(Search, 14);
export const ICON_SEARCH_MD = renderLucide(Search, 15);
export const ICON_REPLACE = renderLucide(Replace, 15);
export const ICON_THEME_SUN = renderLucide(Sun, 15);
export const ICON_THEME_MOON = renderLucide(Moon, 15);
export const ICON_WRAP = renderLucide(WrapText, 15);
export const ICON_MATH = renderLucide(Sigma, 15);
export const ICON_MODE_EDITOR = renderLucide(SquarePen, 15);
export const ICON_MODE_PREVIEW = renderLucide(Eye, 15);
export const ICON_MODE_SPLIT = renderLucide(Columns2, 15);
export const ICON_HEADING = renderLucide(Hash, 14);
export const ICON_UPLOAD = renderLucide(Upload, 24, 1.5);
export const ICON_CHECK = renderLucide(Check, 14, 2);
export const ICON_CLOSE = renderLucide(X, 16);
export const ICON_EXPAND_MORE = renderLucide(ChevronDown, 14);
export const ICON_CHEVRON_RIGHT = renderLucide(ChevronRight, 14);
export const ICON_COLLAPSE_ALL = renderLucide(ChevronsDownUp, 14);
export const ICON_EXPAND_ALL = renderLucide(ChevronsUpDown, 14);

const CAPTION_ATTRS = 'viewBox="0 0 10 10" aria-hidden="true"';

export const ICON_MINIMIZE = `<svg width="10" height="10" ${CAPTION_ATTRS}><path d="M0 5h10" stroke="currentColor"/></svg>`;
export const ICON_MAXIMIZE = `<svg width="10" height="10" ${CAPTION_ATTRS}><rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor"/></svg>`;
export const ICON_RESTORE = `<svg width="10" height="10" ${CAPTION_ATTRS}><path d="M2.5 2.5V.5h7v7h-2" fill="none" stroke="currentColor"/><rect x="0.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor"/></svg>`;
export const ICON_WIN_CLOSE = `<svg width="10" height="10" ${CAPTION_ATTRS}><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" stroke-width="1.1"/></svg>`;
