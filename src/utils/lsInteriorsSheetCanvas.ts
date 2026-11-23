import { jsPDF } from 'jspdf';
import { CalculationResult, WindowInput } from '../engine/types';

export interface WindowVariantInfo {
  letter: string;      // 'a', 'b', 'c', or '' if no variant
  siNo: string;        // '1a', '2a', '3', etc.
  windowLabel: string; // 'W1a', 'W2a', 'W3', etc.
}

export type WindowVariantInput =
  | CalculationResult
  | { input: WindowInput; convertedHeightMM?: number; convertedWidthMM?: number }
  | WindowInput;

export function extractWindowInput(item: WindowVariantInput): WindowInput {
  if (item && typeof item === 'object' && 'input' in item && item.input) {
    return item.input;
  }
  return item as WindowInput;
}

export function getWindowTypeKey(input: WindowInput): string {
  if (!input) return 'sliding_2-track';
  if (input.windowType === 'sliding') {
    return `sliding_${input.frameType || '2-track'}`;
  }
  if (input.windowType === 'open') {
    return `open_${input.casementSubtype || 'single'}`;
  }
  if (input.windowType === 'ventilator') {
    const subtype = input.ventilatorSubtype || 'normal';
    if (subtype === 'fan') {
      return `ventilator_fan_${input.ventilatorFanSide || 'left'}`;
    }
    return 'ventilator_normal';
  }
  if (input.windowType === 'fixed') {
    return 'fixed';
  }
  return input.windowType || 'sliding_2-track';
}

/**
 * Returns a normalized grouping key based on the raw user input dimensions (ignoring custom offsets).
 * This ensures different window types sharing the exact same input dimensions (e.g. 48" x 60"
 * sliding with 5mm offset and 48" x 60" ventilator with 0mm offset) are correctly matched together.
 */
export function getWindowDimensionKey(item: WindowVariantInput): string {
  const inp = extractWindowInput(item);
  if (!inp) return 'default';
  const unit = inp.unit || 'inch';

  if (unit === 'cm') {
    const rawH = inp.heightCm !== undefined && inp.heightCm !== null && inp.heightCm > 0
      ? inp.heightCm
      : (inp.heightInch ? Number((inp.heightInch * 2.54).toFixed(1)) : 0);
    const rawW = inp.widthCm !== undefined && inp.widthCm !== null && inp.widthCm > 0
      ? inp.widthCm
      : (inp.widthInch ? Number((inp.widthInch * 2.54).toFixed(1)) : 0);
    return `cm_${rawH}x${rawW}`;
  }

  if (unit === 'mm') {
    const rawH = inp.heightMM !== undefined && inp.heightMM !== null && inp.heightMM > 0
      ? inp.heightMM
      : (inp.heightInch ? Math.round(inp.heightInch * 25.4) : 0);
    const rawW = inp.widthMM !== undefined && inp.widthMM !== null && inp.widthMM > 0
      ? inp.widthMM
      : (inp.widthInch ? Math.round(inp.widthInch * 25.4) : 0);
    return `mm_${rawH}x${rawW}`;
  }

  // inch (default)
  const rawH = inp.heightInch !== undefined && inp.heightInch !== null && inp.heightInch > 0
    ? inp.heightInch
    : (inp.heightMM ? Number((inp.heightMM / 25.4).toFixed(3)) : 0);
  const rawW = inp.widthInch !== undefined && inp.widthInch !== null && inp.widthInch > 0
    ? inp.widthInch
    : (inp.widthMM ? Number((inp.widthMM / 25.4).toFixed(3)) : 0);
  const normH = Math.round(rawH * 100) / 100;
  const normW = Math.round(rawW * 100) / 100;
  return `inch_${normH}x${normW}`;
}

/**
 * Computes window variant labels based on architectural logic:
 * - If multiple windows have the EXACT SAME input dimensions (Height & Width) AND DIFFERENT window types:
 *   Append variant letter 'a', 'b', 'c'... (e.g. '1a', '2a', '3b', '8c')
 * - If windows have different input dimensions (or same type):
 *   No letter is appended (e.g. '1', '2', '3')
 *
 * Accepts CalculationResult[], WindowInput[], or { input: WindowInput }[]
 */
/**
 * Resolves base window numbers (1, 2, 3...) for an array of windows.
 * - Respects explicit `inp.windowNumber` if provided and > 0.
 * - Groups sequential manual variant letters (e.g. 'b' after 'a', 'c' after 'b') under the same base window number.
 * - Otherwise increments cleanly to the next sequential window number.
 */
export function resolveWindowNumbers(windows: WindowInput[]): number[] {
  if (!windows || windows.length === 0) return [];
  const resolved = new Array<number>(windows.length);

  for (let i = 0; i < windows.length; i++) {
    const curr = windows[i];
    const currLetter = curr?.variantLetter?.toLowerCase().trim() || '';

    if (curr?.windowNumber !== undefined && curr.windowNumber > 0) {
      resolved[i] = curr.windowNumber;
    } else if (i > 0 && currLetter && currLetter !== 'a') {
      // Continuation variant (b, c, d...) shares the base window number of the preceding window
      resolved[i] = resolved[i - 1];
    } else {
      if (i === 0) {
        resolved[0] = 1;
      } else {
        const maxPrev = Math.max(...resolved.slice(0, i));
        resolved[i] = maxPrev + 1;
      }
    }
  }

  return resolved;
}

export function computeWindowVariantLabels(
  items: Array<WindowVariantInput>
): WindowVariantInfo[] {
  if (!items || items.length === 0) return [];

  const inputs = items.map(extractWindowInput);
  const resolvedNums = resolveWindowNumbers(inputs);

  return inputs.map((inp, idx) => {
    const num = resolvedNums[idx];
    const manualLetter = inp?.variantLetter ? inp.variantLetter.toLowerCase().trim() : '';

    if (manualLetter) {
      return {
        letter: manualLetter,
        siNo: `${num}${manualLetter}`,
        windowLabel: `W${num}${manualLetter}`
      };
    }

    return {
      letter: '',
      siNo: String(num),
      windowLabel: `W${num}`
    };
  });
}

export interface LSInteriorsExportOptions {
  customerName?: string;
  customerPhone?: string;
  date?: string;
  includeMeshColumn?: boolean;
  includeInterlockColumn?: boolean;
  includeMullionColumn?: boolean;
  mullionDeductionMM?: number; // Customizable deduction from Sash Height (default: 6 mm)
  customModelColors?: Partial<Record<WindowColorCategoryKey, string>>;
}

export interface LSFlattenedRow {
  siNo: string;
  siteHeight: string;
  siteWidth: string;
  modelName: string;
  materialMM?: string;
  outerFrameMM: string;
  sashCutMM: string;
  sashPcs?: string;
  sashHPcs?: string;
  sashWPcs?: string;
  mullionMM?: string;
  mullionPcs?: string;
  interlockMM?: string;
  mirrorCutMM: string;
  glassPcs?: string;
  glassType?: string;
  meshCutMM?: string;
  windowType?: string;
  casementSubtype?: string;
  isFixed?: boolean;
}

export type LSColumnId =
  | 'sino'
  | 'height'
  | 'x'
  | 'width'
  | 'model'
  | 'materialMM'
  | 'outerFrame'
  | 'sashCut'
  | 'sashPcs'
  | 'sashHPcs'
  | 'sashWPcs'
  | 'mullion'
  | 'mullionPcs'
  | 'interlock'
  | 'mirrorCut'
  | 'glassPcs'
  | 'glassType'
  | 'meshCut';

export const LS_COLOR_MAP: Record<LSColumnId, { pdf: [number, number, number]; canvas: string }> = {
  sino: { pdf: [15, 23, 42], canvas: '#0f172a' },
  height: { pdf: [2, 132, 199], canvas: '#0284c7' },
  x: { pdf: [71, 85, 105], canvas: '#475569' },
  width: { pdf: [3, 105, 161], canvas: '#0369a1' },
  model: { pdf: [7, 89, 133], canvas: '#075985' },
  materialMM: { pdf: [7, 89, 133], canvas: '#075985' },
  outerFrame: { pdf: [2, 132, 199], canvas: '#0284c7' },
  sashCut: { pdf: [3, 105, 161], canvas: '#0369a1' },
  sashPcs: { pdf: [3, 105, 161], canvas: '#0369a1' },
  sashHPcs: { pdf: [3, 105, 161], canvas: '#0369a1' },
  sashWPcs: { pdf: [3, 105, 161], canvas: '#0369a1' },
  mullion: { pdf: [12, 74, 110], canvas: '#0c4a6e' },
  mullionPcs: { pdf: [12, 74, 110], canvas: '#0c4a6e' },
  interlock: { pdf: [2, 132, 199], canvas: '#0284c7' },
  mirrorCut: { pdf: [3, 105, 161], canvas: '#0369a1' },
  glassPcs: { pdf: [3, 105, 161], canvas: '#0369a1' },
  glassType: { pdf: [3, 105, 161], canvas: '#0369a1' },
  meshCut: { pdf: [2, 132, 199], canvas: '#0284c7' }
};

/**
 * Blue-tone heading colors for each column in the L.S. Interiors Order Sheet.
 */
export const LS_COLUMN_COLORS_PDF: [number, number, number][] = [
  [15, 23, 42],
  [2, 132, 199],
  [71, 85, 105],
  [3, 105, 161],
  [7, 89, 133],
  [2, 132, 199],
  [3, 105, 161],
  [3, 105, 161],
  [2, 132, 199],
  [2, 132, 199]
];

export const LS_COLUMN_COLORS_CANVAS: string[] = [
  '#0f172a',
  '#0284c7',
  '#475569',
  '#0369a1',
  '#075985',
  '#0284c7',
  '#0369a1',
  '#0369a1',
  '#0284c7',
  '#0284c7'
];

export interface LSModelColor {
  pdf: [number, number, number];
  canvas: string;
  name: string;
}

export interface LSModelBgColor {
  pdf: [number, number, number];
  canvas: string;
  name: string;
}

/**
 * 10 Canonical Window Model Categories for Unique Row Coloring and Customization
 */
export type WindowColorCategoryKey =
  | 'track'               // 2T, 2.5T, 3T, 4T Sliding Windows (58mm, 66mm)
  | 'sliding_door'        // 85mm Sliding Doors ([SL/SL/DOOR], [SL/SL/SL/DOOR], [SL/SL/DOOR/MESH])
  | 'single_open'         // Single Open Casement Window ([OP])
  | 'double_open'         // Double Open Casement Window ([OP/OP])
  | 'triple_open'         // 3-Open Casement Window ([OP/OP/OP])
  | 'open_door'           // 108mm Single Open Door ([OP/DOOR (WITH BOTTOM)], [OP/DOOR (WITHOUT BOTTOM)])
  | 'fixed'               // Fixed Window Direct Glazing ([FIXED])
  | 'ventilator_normal'   // Ventilator Normal ([VENT])
  | 'ventilator_fan_left' // Ventilator Fan Left ([VENT (FAN L)])
  | 'ventilator_fan_right'; // Ventilator Fan Right ([VENT (FAN R)])

export interface WindowColorConfig {
  key: WindowColorCategoryKey;
  labelEn: string;
  labelTa: string;
  shortCode: string;
  defaultHex: string;
  defaultRgb: [number, number, number];
  description: string;
}

export const STORAGE_KEY_WINDOW_COLORS = 'window_builder_custom_model_colors';

/**
 * Converts a 3 or 6 digit hex color code to an [r, g, b] tuple (0-255)
 */
export function hexToRgb(hex: string): [number, number, number] {
  if (!hex || typeof hex !== 'string') return [224, 242, 254];
  let clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  const num = parseInt(clean, 16);
  if (isNaN(num)) return [224, 242, 254];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * 10 Distinct Unique Pastel Default Colors for Each Window Type.
 * Tested for high-contrast (>12:1) readability with dark black ink (#0f172a).
 */
export const DEFAULT_WINDOW_COLOR_CONFIGS: Record<WindowColorCategoryKey, WindowColorConfig> = {
  track: {
    key: 'track',
    labelEn: 'Sliding Windows (Track)',
    labelTa: 'ஸ்லைடிங் ஜன்னல்கள்',
    shortCode: '[SL/SL]',
    defaultHex: '#e0f2fe',
    defaultRgb: [224, 242, 254],
    description: '2T, 2.5T, 3T, 4T (58mm & 66mm)'
  },
  sliding_door: {
    key: 'sliding_door',
    labelEn: 'Sliding Doors (85mm)',
    labelTa: 'ஸ்லைடிங் கதவுகள் (85mm)',
    shortCode: '[SL/DOOR]',
    defaultHex: '#ccfbf1',
    defaultRgb: [204, 251, 241],
    description: '85mm Heavy Doors (2T, 2.5T, 3T)'
  },
  single_open: {
    key: 'single_open',
    labelEn: 'Single Open Window',
    labelTa: 'தனி திறப்பு ஜன்னல்',
    shortCode: '[OP]',
    defaultHex: '#dcfce7',
    defaultRgb: [220, 252, 231],
    description: 'Single Open Casement Window (58mm)'
  },
  double_open: {
    key: 'double_open',
    labelEn: 'Double Open Window',
    labelTa: 'இரட்டை திறப்பு ஜன்னல்',
    shortCode: '[OP/OP]',
    defaultHex: '#ecfccb',
    defaultRgb: [236, 252, 203],
    description: 'Double Open Casement Window with Mullion'
  },
  triple_open: {
    key: 'triple_open',
    labelEn: '3-Open Window',
    labelTa: '3-திறப்பு ஜன்னல்',
    shortCode: '[OP/OP/OP]',
    defaultHex: '#d1fae5',
    defaultRgb: [209, 250, 229],
    description: '3-Open Window with 2 Mullions'
  },
  open_door: {
    key: 'open_door',
    labelEn: 'Single Open Door',
    labelTa: 'சிங்கிள் ஓபன் டோர்',
    shortCode: '[OP/DOOR]',
    defaultHex: '#fef3c7',
    defaultRgb: [254, 243, 199],
    description: 'Single Open Door with / without bottom'
  },
  fixed: {
    key: 'fixed',
    labelEn: 'Fixed Window',
    labelTa: 'நிலையான ஜன்னல்',
    shortCode: '[FIXED]',
    defaultHex: '#f3e8ff',
    defaultRgb: [243, 232, 255],
    description: 'Fixed Window Direct Glazing'
  },
  ventilator_normal: {
    key: 'ventilator_normal',
    labelEn: 'Ventilator (Normal)',
    labelTa: 'வென்டிலேட்டர் (Normal)',
    shortCode: '[VENT]',
    defaultHex: '#ffe4e6',
    defaultRgb: [255, 228, 230],
    description: 'Louvered Ventilator without fan'
  },
  ventilator_fan_left: {
    key: 'ventilator_fan_left',
    labelEn: 'Ventilator (Fan Left)',
    labelTa: 'வென்டிலேட்டர் (Fan Left)',
    shortCode: '[VENT (L)]',
    defaultHex: '#ffedd5',
    defaultRgb: [255, 237, 213],
    description: 'Ventilator with Fan on Left'
  },
  ventilator_fan_right: {
    key: 'ventilator_fan_right',
    labelEn: 'Ventilator (Fan Right)',
    labelTa: 'வென்டிலேட்டர் (Fan Right)',
    shortCode: '[VENT (R)]',
    defaultHex: '#e0e7ff',
    defaultRgb: [224, 231, 255],
    description: 'Ventilator with Fan on Right'
  }
};

/**
 * Curated palette of high-legibility pastel swatches for quick color customization
 */
export const PASTEL_COLOR_PALETTE = [
  { name: 'Sky Blue', hex: '#e0f2fe' },
  { name: 'Ice Teal', hex: '#ccfbf1' },
  { name: 'Mint Green', hex: '#dcfce7' },
  { name: 'Light Lime', hex: '#ecfccb' },
  { name: 'Soft Emerald', hex: '#d1fae5' },
  { name: 'Warm Amber', hex: '#fef3c7' },
  { name: 'Soft Lavender', hex: '#f3e8ff' },
  { name: 'Rose Pink', hex: '#ffe4e6' },
  { name: 'Apricot Peach', hex: '#ffedd5' },
  { name: 'Periwinkle Blue', hex: '#e0e7ff' },
  { name: 'Light Slate', hex: '#f1f5f9' },
  { name: 'Clean White', hex: '#ffffff' }
];

/**
 * 1-Click Preset Themes for quick styling
 */
export const COLOR_THEME_PRESETS: Record<
  string,
  { id: string; nameEn: string; nameTa: string; colors: Record<WindowColorCategoryKey, string> }
> = {
  unique: {
    id: 'unique',
    nameEn: 'Unique Colors (Default)',
    nameTa: 'தனித்தனி வண்ணங்கள்',
    colors: {
      track: '#e0f2fe',
      sliding_door: '#ccfbf1',
      single_open: '#dcfce7',
      double_open: '#ecfccb',
      triple_open: '#d1fae5',
      open_door: '#fef3c7',
      fixed: '#f3e8ff',
      ventilator_normal: '#ffe4e6',
      ventilator_fan_left: '#ffedd5',
      ventilator_fan_right: '#e0e7ff'
    }
  },
  classic_blue: {
    id: 'classic_blue',
    nameEn: 'Classic Blue Theme',
    nameTa: 'நீல வண்ணம்',
    colors: {
      track: '#f0f9ff',
      sliding_door: '#e0f2fe',
      single_open: '#f0f9ff',
      double_open: '#e0f2fe',
      triple_open: '#e0f2fe',
      open_door: '#e0f2fe',
      fixed: '#e0f2fe',
      ventilator_normal: '#e0f2fe',
      ventilator_fan_left: '#f0f9ff',
      ventilator_fan_right: '#e0f2fe'
    }
  },
  monochrome: {
    id: 'monochrome',
    nameEn: 'Clean White / Minimal',
    nameTa: 'வெள்ளை',
    colors: {
      track: '#ffffff',
      sliding_door: '#ffffff',
      single_open: '#ffffff',
      double_open: '#ffffff',
      triple_open: '#ffffff',
      open_door: '#ffffff',
      fixed: '#ffffff',
      ventilator_normal: '#ffffff',
      ventilator_fan_left: '#ffffff',
      ventilator_fan_right: '#ffffff'
    }
  }
};

/**
 * Retrieves stored custom model colors from localStorage with fallback to default unique colors
 */
export const getCustomModelColors = (): Record<WindowColorCategoryKey, string> => {
  const defaults: Record<WindowColorCategoryKey, string> = {
    track: DEFAULT_WINDOW_COLOR_CONFIGS.track.defaultHex,
    sliding_door: DEFAULT_WINDOW_COLOR_CONFIGS.sliding_door.defaultHex,
    single_open: DEFAULT_WINDOW_COLOR_CONFIGS.single_open.defaultHex,
    double_open: DEFAULT_WINDOW_COLOR_CONFIGS.double_open.defaultHex,
    triple_open: DEFAULT_WINDOW_COLOR_CONFIGS.triple_open.defaultHex,
    open_door: DEFAULT_WINDOW_COLOR_CONFIGS.open_door.defaultHex,
    fixed: DEFAULT_WINDOW_COLOR_CONFIGS.fixed.defaultHex,
    ventilator_normal: DEFAULT_WINDOW_COLOR_CONFIGS.ventilator_normal.defaultHex,
    ventilator_fan_left: DEFAULT_WINDOW_COLOR_CONFIGS.ventilator_fan_left.defaultHex,
    ventilator_fan_right: DEFAULT_WINDOW_COLOR_CONFIGS.ventilator_fan_right.defaultHex
  };

  if (typeof window === 'undefined' || !window.localStorage) {
    return defaults;
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY_WINDOW_COLORS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        return { ...defaults, ...parsed };
      }
    }
  } catch (_) {}

  return defaults;
};

/**
 * Saves customized model colors to localStorage
 */
export const saveCustomModelColors = (colors: Partial<Record<WindowColorCategoryKey, string>>): void => {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const current = getCustomModelColors();
      const updated = { ...current, ...colors };
      localStorage.setItem(STORAGE_KEY_WINDOW_COLORS, JSON.stringify(updated));
    } catch (_) {}
  }
};

/**
 * Maps any window model name, row, or calculation result to its canonical color category
 */
export const getWindowModelCategory = (
  input: string | LSFlattenedRow | CalculationResult | undefined | null
): WindowColorCategoryKey => {
  if (!input) return 'track';

  let modelName = '';
  if (typeof input === 'string') {
    modelName = input.trim();
  } else if ('modelName' in input && typeof input.modelName === 'string') {
    modelName = input.modelName.trim();
  } else if ('input' in input) {
    const res = input as CalculationResult;
    if (res.input.windowType === 'ventilator') {
      if (res.input.ventilatorSubtype === 'fan') {
        return res.input.ventilatorFanSide === 'right'
          ? 'ventilator_fan_right'
          : 'ventilator_fan_left';
      }
      return 'ventilator_normal';
    }
    modelName = getLSModelName(res).trim();
  }

  const cleanModel = modelName.replace(/^W\d+[a-z]?\s*[•\-]\s*/i, '').trim();
  const upper = cleanModel.toUpperCase();

  // 1. Single Open Door (108mm)
  if (upper.includes('OP/DOOR') || upper.includes('OPEN DOOR')) {
    return 'open_door';
  }

  // 2. Sliding Door (85mm)
  if (
    upper.includes('SL/SL/DOOR') ||
    upper.includes('SL/SL/SL/DOOR') ||
    upper.includes('SL/SL/DOOR/MESH') ||
    upper.includes('SL/SL/MESH/DOOR') ||
    upper.includes('SLIDING DOOR') ||
    upper.endsWith('DOOR')
  ) {
    return 'sliding_door';
  }

  // 3. Ventilators
  if (upper.includes('VENT') || upper.includes('FAN')) {
    if (
      upper.includes('RIGHT') ||
      upper.includes('FAN R') ||
      upper.endsWith(' R') ||
      upper.endsWith('RIGHT') ||
      upper.includes('FAN-R') ||
      upper.includes('(R)') ||
      upper.includes('(RIGHT)') ||
      upper.includes('FAN R]')
    ) {
      return 'ventilator_fan_right';
    }
    if (
      upper.includes('LEFT') ||
      upper.includes('FAN L') ||
      upper.endsWith(' L') ||
      upper.endsWith('LEFT') ||
      upper.includes('FAN-L') ||
      upper.includes('(L)') ||
      upper.includes('(LEFT)') ||
      upper.includes('FAN L]')
    ) {
      return 'ventilator_fan_left';
    }
    return 'ventilator_normal';
  }

  // 4. Fixed Window
  if (upper.includes('FIXED')) {
    return 'fixed';
  }

  // 5. 3-Open Casement Window
  if (upper.includes('OP/OP/OP') || upper.includes('3-OPEN') || upper.includes('TRIPLE')) {
    return 'triple_open';
  }

  // 6. Double Open Casement Window
  if (upper.includes('OP/OP') || upper.includes('DOUBLE')) {
    return 'double_open';
  }

  // 7. Single Open Casement Window
  if (
    upper.includes('[OP]') ||
    upper === 'OP' ||
    upper.includes('SINGLE') ||
    (upper.includes('OPEN') && !upper.includes('DOOR'))
  ) {
    return 'single_open';
  }

  // 8. Track / Sliding variations (2T, 2.5T, 3T, 4T)
  return 'track';
};

/**
 * Legacy lookup map preserved for direct access, now populated with unique distinct colors.
 */
export const LS_MODEL_BG_COLOR_MAP: Record<string, LSModelBgColor> = {
  '2T SLIDING DOOR': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  '2.5T SLIDING DOOR (MESH)': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  '3T SLIDING DOOR': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  'SL/SL/DOOR': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  'SL/SL/DOOR/MESH': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  'SL/SL/MESH/DOOR': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  'SL/SL/SL/DOOR': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  'DOOR': { pdf: [204, 251, 241], canvas: '#ccfbf1', name: 'Door Ice Teal' },
  'TRACK': { pdf: [224, 242, 254], canvas: '#e0f2fe', name: 'Track Sky Blue' },
  '2T SLIDING': { pdf: [224, 242, 254], canvas: '#e0f2fe', name: 'Track Sky Blue' },
  '2.5T SLIDING (MESH)': { pdf: [224, 242, 254], canvas: '#e0f2fe', name: 'Track Sky Blue' },
  '3T SLIDING': { pdf: [224, 242, 254], canvas: '#e0f2fe', name: 'Track Sky Blue' },
  '4T SLIDING': { pdf: [224, 242, 254], canvas: '#e0f2fe', name: 'Track Sky Blue' },
  'SLIDING WINDOW': { pdf: [224, 242, 254], canvas: '#e0f2fe', name: 'Track Sky Blue' },
  'FIXED WINDOW': { pdf: [243, 232, 255], canvas: '#f3e8ff', name: 'Fixed Lavender' },
  'SINGLE WINDOW': { pdf: [220, 252, 231], canvas: '#dcfce7', name: 'Single Mint Green' },
  'SINGLE CASEMENT': { pdf: [220, 252, 231], canvas: '#dcfce7', name: 'Single Mint Green' },
  'DOUBLE WINDOW': { pdf: [236, 252, 203], canvas: '#ecfccb', name: 'Double Light Lime' },
  'DOUBLE CASEMENT': { pdf: [236, 252, 203], canvas: '#ecfccb', name: 'Double Light Lime' },
  '3-OPEN WINDOW': { pdf: [209, 250, 229], canvas: '#d1fae5', name: '3-Open Emerald' },
  'ventilator/normal': { pdf: [255, 228, 230], canvas: '#ffe4e6', name: 'Ventilator Rose Pink' },
  'ventilator with fans Left': { pdf: [255, 237, 213], canvas: '#ffedd5', name: 'Fan Left Apricot' },
  'ventilator with fans Right': { pdf: [224, 231, 255], canvas: '#e0e7ff', name: 'Fan Right Periwinkle' },
};

/**
 * Returns the dedicated unique background tint for a window model type,
 * supporting customized color palettes and user overrides.
 */
export const getLSModelBgColor = (
  input: string | LSFlattenedRow | CalculationResult | undefined | null,
  customColors?: Partial<Record<WindowColorCategoryKey, string>>
): LSModelBgColor => {
  if (!input) {
    return { pdf: [255, 255, 255], canvas: '#ffffff', name: 'Clean White' };
  }

  const category = getWindowModelCategory(input);
  const config = DEFAULT_WINDOW_COLOR_CONFIGS[category];

  // 1. Argument override
  let hex = customColors?.[category];

  // 2. LocalStorage override
  if (!hex && typeof window !== 'undefined' && window.localStorage) {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_WINDOW_COLORS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed[category] === 'string') {
          hex = parsed[category];
        }
      }
    } catch (_) {}
  }

  // 3. Default unique color
  if (!hex) {
    hex = config ? config.defaultHex : '#e0f2fe';
  }

  const rgb = hexToRgb(hex);
  return {
    pdf: rgb,
    canvas: hex,
    name: config ? config.labelEn : 'Window Model'
  };
};

/**
 * Blue-toned text colors distinguish window models in the order sheet.
 */
export const LS_MODEL_COLOR_MAP: Record<string, LSModelColor> = {
  '2T SLIDING': { pdf: [2, 132, 199], canvas: '#0284c7', name: 'Deep Sky Blue' },
  '2.5T SLIDING (MESH)': { pdf: [2, 132, 199], canvas: '#0284c7', name: 'Deep Sky Blue' },
  '3T SLIDING': { pdf: [3, 105, 161], canvas: '#0369a1', name: 'Blue' },
  '4T SLIDING': { pdf: [3, 105, 161], canvas: '#0369a1', name: 'Blue' },
  'SLIDING WINDOW': { pdf: [2, 132, 199], canvas: '#0284c7', name: 'Deep Sky Blue' },
  'FIXED WINDOW': { pdf: [7, 89, 133], canvas: '#075985', name: 'Navy Blue' },
  'SINGLE WINDOW': { pdf: [3, 105, 161], canvas: '#0369a1', name: 'Blue' },
  'SINGLE CASEMENT': { pdf: [3, 105, 161], canvas: '#0369a1', name: 'Blue' },
  'DOUBLE WINDOW': { pdf: [12, 74, 110], canvas: '#0c4a6e', name: 'Deep Navy' },
  'DOUBLE CASEMENT': { pdf: [12, 74, 110], canvas: '#0c4a6e', name: 'Deep Navy' },
  '3-OPEN WINDOW': { pdf: [12, 74, 110], canvas: '#0c4a6e', name: 'Deep Navy' },
  'ventilator/normal': { pdf: [2, 132, 199], canvas: '#0284c7', name: 'Deep Sky Blue' },
  'ventilator with fans Left': { pdf: [3, 105, 161], canvas: '#0369a1', name: 'Blue' },
  'ventilator with fans Right': { pdf: [7, 89, 133], canvas: '#075985', name: 'Navy Blue' },
};

/**
 * Returns the dedicated unique color for any window model type.
 */
export const getLSModelColor = (
  input: string | LSFlattenedRow | CalculationResult | undefined | null
): LSModelColor => {
  if (!input) {
    return { pdf: [7, 89, 133], canvas: '#075985', name: 'Navy Blue' };
  }

  let modelName = '';
  if (typeof input === 'string') {
    modelName = input.trim();
  } else if ('modelName' in input && typeof input.modelName === 'string') {
    modelName = input.modelName.trim();
  } else if ('input' in input) {
    const res = input as CalculationResult;
    if (res.input.windowType === 'ventilator') {
      if (res.input.ventilatorSubtype === 'fan') {
        return res.input.ventilatorFanSide === 'right'
          ? LS_MODEL_COLOR_MAP['ventilator with fans Right']
          : LS_MODEL_COLOR_MAP['ventilator with fans Left'];
      }
      return LS_MODEL_COLOR_MAP['ventilator/normal'];
    }
    modelName = getLSModelName(res).trim();
  }

  // Strip prefix like "W1a • " or "W2 • " if present
  const cleanModel = modelName.replace(/^W\d+[a-z]?\s*[•\-]\s*/i, '').trim();
  const upper = cleanModel.toUpperCase();

  // 1. Sliding / Track variations ([SL/SL/SL/SL], [SL/SL/MESH], [SL/SL], 4T, 3T, 2.5T, 2T)
  if (upper.includes('SL/SL/SL/SL') || upper.startsWith('4T') || upper.includes('4T') || upper.includes('4 TRACK')) {
    return LS_MODEL_COLOR_MAP['4T SLIDING'];
  }
  if (upper.includes('MESH') || upper.includes('SL/SL/MESH') || upper.startsWith('2.5T') || upper.includes('2.5T')) {
    return LS_MODEL_COLOR_MAP['2.5T SLIDING (MESH)'];
  }
  if (upper.startsWith('3T') || upper.includes('3T') || upper.includes('3.5T')) {
    return LS_MODEL_COLOR_MAP['3T SLIDING'];
  }
  if (upper.includes('SL/SL') || upper.startsWith('2T') || upper.includes('2T') || upper.includes('TRACK')) {
    return LS_MODEL_COLOR_MAP['2T SLIDING'];
  }

  // 2. Fixed Window
  if (upper.includes('FIXED')) {
    return LS_MODEL_COLOR_MAP['FIXED WINDOW'];
  }

  // 3. Open Casement / Double & 3-Open Window variations ([OP/OP], [OP/OP/OP], DOUBLE, 3-OPEN, TRIPLE)
  if (upper.includes('OP/OP') || upper.includes('DOUBLE') || upper.includes('3-OPEN') || upper.includes('TRIPLE')) {
    return LS_MODEL_COLOR_MAP['DOUBLE WINDOW'];
  }
  if (
    upper.includes('[OP]') ||
    upper === 'OP' ||
    upper.includes('SINGLE') ||
    upper.includes('CASEMENT') ||
    (upper.includes('OPEN') && !upper.includes('3-OPEN'))
  ) {
    return LS_MODEL_COLOR_MAP['SINGLE WINDOW'];
  }

  // 4. Ventilator variations (Fan Left vs Fan Right vs Normal)
  if (upper.includes('VENT') || upper.includes('VENTILATOR') || upper.includes('FAN')) {
    if (
      upper.includes('RIGHT') ||
      upper.includes('FAN R') ||
      upper.endsWith(' R') ||
      upper.endsWith('RIGHT') ||
      upper.includes('FAN-R') ||
      upper.includes('(R)') ||
      upper.includes('(RIGHT)') ||
      upper.includes('FAN R]')
    ) {
      return LS_MODEL_COLOR_MAP['ventilator with fans Right'];
    }
    if (
      upper.includes('LEFT') ||
      upper.includes('FAN L') ||
      upper.endsWith(' L') ||
      upper.endsWith('LEFT') ||
      upper.includes('FAN-L') ||
      upper.includes('(L)') ||
      upper.includes('(LEFT)') ||
      upper.includes('FAN L]')
    ) {
      return LS_MODEL_COLOR_MAP['ventilator with fans Left'];
    }
    return LS_MODEL_COLOR_MAP['ventilator/normal'];
  }

  // 5. Generic Sliding
  if (upper.includes('SLIDING') || upper.includes('SL/')) {
    return LS_MODEL_COLOR_MAP['SLIDING WINDOW'];
  }

  return { pdf: [7, 89, 133], canvas: '#075985', name: 'Navy Blue' };
};

/**
 * Sanitizes strings for standard PDF WinAnsi / Latin-1 fonts
 */
export const cleanText = (str: string | number | undefined | null): string => {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/→/g, '->')
    .replace(/×/g, 'x')
    .replace(/²/g, '2')
    .replace(/±/g, '+/-')
    .replace(/’/g, "'")
    .replace(/‘/g, "'")
    .replace(/”/g, '"')
    .replace(/“/g, '"')
    .replace(/•/g, '-')
    .trim();
};

export interface CutDimensionParts {
  h: string;
  w?: string;
}

/**
 * Parses cut dimension text into separate Height and Width components.
 * Examples:
 *  - "1529 H × 1224 W" -> { h: "1529", w: "1224" }
 *  - "1529 x 1224"     -> { h: "1529", w: "1224" }
 *  - "1523 mm"         -> { h: "1523" }
 *  - "1523"            -> { h: "1523" }
 *  - "-"               -> { h: "-" }
 */
export const parseCutDimensions = (rawText: string | undefined | null): CutDimensionParts => {
  if (!rawText) return { h: '-' };
  const cleaned = cleanText(rawText).trim();
  if (!cleaned || cleaned === '-' || cleaned.toUpperCase() === 'N/A') return { h: '-' };

  // 2-dimension cuts: H and W (handles e.g. "1529 H × 1224 W", "1529 x 1224", "1529 × 1224", "1529*1224")
  const match2D = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:H|h)?\s*(?:[xX*])\s*(\d+(?:\.\d+)?)\s*(?:W|w)?/);
  if (match2D) {
    return { h: match2D[1], w: match2D[2] };
  }

  // 1-dimension cuts: e.g. "1523 mm", "1523mm", "1523"
  const match1D = cleaned.match(/^(\d+(?:\.\d+)?)(?:\s*mm)?/i);
  if (match1D) {
    return { h: match1D[1] };
  }

  return { h: cleaned };
};

/**
 * Formats cut dimensions for vector PDF cells cleanly (e.g. "1442 x 1149")
 * Removes redundant 'H' and 'W' labels because the sub-column header directly above already specifies "Height X Width",
 * enabling massive, high-contrast bold fonts (+40% larger) that workshop cutters can read clearly.
 */
export const formatCellCutText = (rawText: string | undefined | null): string => {
  if (!rawText) return '-';
  const cleaned = cleanText(rawText);
  if (!cleaned || cleaned === '-') return '-';
  return cleaned
    .replace(/\s*H\s*[x×]\s*/i, ' x ')
    .replace(/\s*W$/i, '')
    .trim();
};

/**
 * Formats cut dimensions for Canvas PNG / Preview cells cleanly (e.g. "1442 × 1149")
 */
export const formatCanvasCellCutText = (rawText: string | undefined | null): string => {
  if (!rawText) return '-';
  const str = String(rawText).trim();
  if (!str || str === '-') return '-';
  return str
    .replace(/\s*H\s*[x×]\s*/i, ' × ')
    .replace(/\s*W$/i, '')
    .trim();
};

/**
 * Formats inch number into fractional workshop format e.g. 48 1/8", 48 1/2", 36"
 */
export const formatInchWithFraction = (val: number | undefined | null): string => {
  if (val === undefined || val === null || isNaN(val) || val <= 0) return '';
  const whole = Math.floor(val);
  const frac = val - whole;

  if (frac < 0.01) return `${whole}"`;

  // Standard workshop eighths check
  const eighths = Math.round(frac * 8);
  if (Math.abs(frac - eighths / 8) < 0.02) {
    if (eighths === 8) return `${whole + 1}"`;
    if (eighths === 4) return whole > 0 ? `${whole} 1/2"` : `1/2"`;
    if (eighths === 2) return whole > 0 ? `${whole} 1/4"` : `1/4"`;
    if (eighths === 6) return whole > 0 ? `${whole} 3/4"` : `3/4"`;
    return whole > 0 ? `${whole} ${eighths}/8"` : `${eighths}/8"`;
  }

  return `${parseFloat(val.toFixed(2))}"`;
};

/**
 * Returns workshop-recognized model name for a calculation result
 */
export const getLSModelName = (r: CalculationResult, customSuffix?: string): string => {
  const { frameType, windowType, casementSubtype, ventilatorSubtype, ventilatorFanSide } = r.input;
  let base = '';

  if (windowType === 'ventilator') {
    if (ventilatorSubtype === 'fan') {
      const side = ventilatorFanSide === 'right' ? 'Right' : 'Left';
      base = `ventilator with fans ${side}`;
    } else {
      base = 'ventilator/normal';
    }
  } else if (windowType === 'sliding') {
    if (r.input.profileSeries === '85mm' || r.frame?.profileDepthMM === 85) {
      if (frameType === '2.5-track') {
        base = '2.5T SLIDING DOOR (MESH)';
      } else if (frameType === '3-track' || frameType === '3.5-track') {
        base = '3T SLIDING DOOR';
      } else {
        base = '2T SLIDING DOOR';
      }
    } else if (frameType === '2-track') {
      base = '2T SLIDING';
    } else if (frameType === '2.5-track') {
      base = '2.5T SLIDING (MESH)';
    } else if (frameType === '3-track' || frameType === '3.5-track') {
      base = '3T SLIDING';
    } else if (frameType === '4-track') {
      base = '4T SLIDING';
    } else {
      base = 'SLIDING WINDOW';
    }
  } else if (windowType === 'open') {
    if (r.input.profileSeries === '108mm' || casementSubtype === 'door_with_bottom' || casementSubtype === 'door_without_bottom') {
      if (casementSubtype === 'door_without_bottom') {
        base = 'SINGLE OPEN DOOR (WITHOUT BOTTOM)';
      } else {
        base = 'SINGLE OPEN DOOR (WITH BOTTOM)';
      }
    } else if (casementSubtype === 'triple') {
      base = '3-OPEN WINDOW';
    } else if (casementSubtype === 'double') {
      base = 'DOUBLE WINDOW';
    } else {
      base = 'SINGLE WINDOW';
    }
  } else if (windowType === 'fixed') {
    base = 'FIXED WINDOW';
  } else {
    base = 'WINDOW';
  }

  if (customSuffix) {
    return `${base} ${customSuffix}`;
  }
  return base;
};

/**
 * Standardized short form codes for L.S. Interiors Order Sheet (Vector PDF & Canvas PNG)
 * - sliding window (2 track) -> [SL/SL]
 * - sliding window (2.5 track mesh) -> [SL/SL/MESH]
 * - sliding window (3 track) -> [SL/SL/SL]
 * - sliding window (4 track) -> [SL/SL/SL/SL]
 * - open window (single window) -> [OP]
 * - open window (double window) -> [OP/OP]
 * - open window (3-open window) -> [OP/OP/OP]
 * - fixed window -> [FIXED]
 * - ventilator -> [VENT] (or [VENT/FAN R] / [VENT/FAN L])
 */
export const getLSModelShortForm = (
  input: CalculationResult | WindowInput | string
): string => {
  if (typeof input === 'string') {
    const clean = input.replace(/^W\d+[a-z]?\s*[•\-]\s*/i, '').trim().toUpperCase();
    if (clean.includes('OP/DOOR') || (clean.includes('OPEN') && clean.includes('DOOR')) || clean.includes('108MM')) {
      if (clean.includes('WITHOUT') || clean.includes('NO BOTTOM') || clean.includes('W/O') || clean.includes('WOB')) {
        return '[OP/DOOR (WITHOUT BOTTOM)]';
      }
      return '[OP/DOOR (WITH BOTTOM)]';
    }
    if (clean.includes('SL/SL/DOOR/MESH') || clean.includes('SL/SL/MESH/DOOR') || (clean.includes('DOOR') && clean.includes('MESH'))) return '[SL/SL/DOOR/MESH]';
    if (clean.includes('SL/SL/SL/DOOR') || (clean.includes('DOOR') && (clean.includes('3T') || clean.includes('3 TRACK') || clean.includes('3-TRACK')))) return '[SL/SL/SL/DOOR]';
    if (clean.includes('DOOR') || clean.includes('SL/SL/DOOR') || clean.includes('85MM')) return '[SL/SL/DOOR]';
    if (clean.includes('MESH') || clean.includes('2.5T')) return '[SL/SL/MESH]';
    if (clean.includes('4T') || clean.includes('4 TRACK') || clean.includes('SL/SL/SL/SL')) return '[SL/SL/SL/SL]';
    if (clean.includes('3T') || clean.includes('3.5T') || clean.includes('3 TRACK') || clean.includes('SL/SL/SL')) return '[SL/SL/SL]';
    if (clean.includes('2T') || clean.includes('SLIDING') || clean.includes('SL/SL')) return '[SL/SL]';
    if (clean.includes('3-OPEN') || clean.includes('TRIPLE') || clean.includes('OP/OP/OP')) return '[OP/OP/OP]';
    if (clean.includes('DOUBLE') || clean.includes('OP/OP')) return '[OP/OP]';
    if (clean.includes('SINGLE') || clean.includes('CASEMENT') || clean.includes('OPEN') || clean === '[OP]' || clean === 'OP') return '[OP]';
    if (clean.includes('FIXED')) return '[FIXED]';
    if (clean.includes('VENTILATOR') || clean.includes('VENT') || clean.includes('FAN')) {
      if (clean.includes('RIGHT') || clean.includes('FAN R')) return '[VENT/FAN R]';
      if (clean.includes('LEFT') || clean.includes('FAN L')) return '[VENT/FAN L]';
      if (clean.includes('FAN')) return '[VENT/FAN]';
      return '[VENT]';
    }
    return '[' + clean + ']';
  }

  const winInput: WindowInput = 'input' in input ? input.input : input;
  const { frameType, windowType, casementSubtype, ventilatorSubtype, ventilatorFanSide } = winInput;

  if (windowType === 'sliding') {
    if (winInput.profileSeries === '85mm') {
      if (frameType === '2.5-track') return '[SL/SL/DOOR/MESH]';
      if (frameType === '3-track' || frameType === '3.5-track') return '[SL/SL/SL/DOOR]';
      return '[SL/SL/DOOR]';
    }
    if (frameType === '2-track') return '[SL/SL]';
    if (frameType === '2.5-track') return '[SL/SL/MESH]';
    if (frameType === '3-track' || frameType === '3.5-track') return '[SL/SL/SL]';
    if (frameType === '4-track') return '[SL/SL/SL/SL]';
    return '[SL/SL]';
  }

  if (windowType === 'open') {
    if (winInput.profileSeries === '108mm' || casementSubtype === 'door_with_bottom' || casementSubtype === 'door_without_bottom' || winInput.openDoorCategory) {
      if (casementSubtype === 'door_without_bottom' || winInput.openDoorCategory === 'without_bottom') {
        return '[OP/DOOR (WITHOUT BOTTOM)]';
      }
      return '[OP/DOOR (WITH BOTTOM)]';
    }
    if (casementSubtype === 'triple') return '[OP/OP/OP]';
    if (casementSubtype === 'double') return '[OP/OP]';
    return '[OP]';
  }

  if (windowType === 'fixed') {
    return '[FIXED]';
  }

  if (windowType === 'ventilator') {
    if (ventilatorSubtype === 'fan') {
      return ventilatorFanSide === 'right' ? '[VENT/FAN R]' : '[VENT/FAN L]';
    }
    return '[VENT]';
  }

  return '[WIN]';
};

/**
 * Checks if a batch of results contains any 2.5-track or mosquito mesh window
 */
export const has2_5TrackInResults = (results: CalculationResult[]): boolean => {
  if (!results || results.length === 0) return false;
  return results.some(
    (r) => r.input.frameType === '2.5-track' || (r.additionalPanels && r.additionalPanels.length > 0)
  );
};

/**
 * Checks if a batch of results contains any sliding window (2-track, 2.5-track, 3-track, 3.5-track)
 */
export const hasSlidingInResults = (results: CalculationResult[]): boolean => {
  if (!results || results.length === 0) return false;
  return results.some((r) => r.input.windowType === 'sliding');
};

/**
 * Checks if a batch of results contains any double window or 3-open window (open casement with mullion)
 */
export const hasDoubleWindowInResults = (results: CalculationResult[]): boolean => {
  if (!results || results.length === 0) return false;
  return results.some(
    (r) => r.input.windowType === 'open' && (r.input.casementSubtype === 'double' || r.input.casementSubtype === 'triple')
  );
};

/**
 * Converts CalculationResults into printable rows for L.S. Interiors order sheet
 * Includes: Site Size, Model Name, Outer Frame mm, Sash Cut mm, optional Mullion mm, optional Interlock mm, Mirror Cut mm, and optional 2.5T Mesh mm
 */
export const prepareLSRows = (
  results: CalculationResult[],
  options: LSInteriorsExportOptions = {}
): LSFlattenedRow[] => {
  const hasMesh = options.includeMeshColumn ?? false;
  const hasInterlock = options.includeInterlockColumn ?? hasSlidingInResults(results);
  const hasMullion = options.includeMullionColumn ?? hasDoubleWindowInResults(results);
  const mullionDed = options.mullionDeductionMM !== undefined ? options.mullionDeductionMM : 6;
  const rows: LSFlattenedRow[] = [];

  const variantLabels = computeWindowVariantLabels(results);

  results.forEach((r, idx) => {
    const variant = variantLabels[idx] || {
      letter: '',
      siNo: String(idx + 1),
      windowLabel: `W${idx + 1}`
    };
    const siteH = r.input.unit === 'cm'
      ? `${r.input.heightCm ?? Number((r.input.heightInch * 2.54).toFixed(1))} cm`
      : r.input.unit === 'mm'
        ? `${r.input.heightMM ?? Math.round(r.input.heightInch * 25.4)} mm`
        : formatInchWithFraction(r.input.heightInch);

    const siteW = r.input.unit === 'cm'
      ? `${r.input.widthCm ?? Number((r.input.widthInch * 2.54).toFixed(1))} cm`
      : r.input.unit === 'mm'
        ? `${r.input.widthMM ?? Math.round(r.input.widthInch * 25.4)} mm`
        : formatInchWithFraction(r.input.widthInch);

    // Outer Frame cut mm: Jambs (H) x Top/Bottom Track (W)
    const outerFrame = `${r.frame.leftRightCutMM} H × ${r.frame.topBottomCutMM} W`;

    // Sash / Shutter cut mm: Vertical Styles (H) x Rails (W)
    const sashCut =
      r.panel && r.panel.count > 0
        ? `${r.panel.heightMM} H × ${r.panel.widthMM} W`
        : '-';

    // Number of sash pieces:
    // Each sash has 4 profile pieces: 2 Height (vertical stiles) + 2 Width (horizontal rails)
    // Separate counts: H Pcs = panelCount × 2 × qty, W Pcs = panelCount × 2 × qty
    const qty = r.input.quantity && r.input.quantity > 0 ? r.input.quantity : 1;
    const sashPcsCount =
      r.panel && r.panel.count > 0
        ? String(r.panel.count * 4 * qty)
        : '-';
    const sashHPcsCount =
      r.panel && r.panel.count > 0
        ? String(r.panel.count * 2 * qty)
        : '-';
    const sashWPcsCount =
      r.panel && r.panel.count > 0
        ? String(r.panel.count * 2 * qty)
        : '-';

    // Mullion cut mm: Frame Height - 6 mm (customizable: Height - 6, no sash height), applicable to open window double & 3-open
    let mullionCut: string | undefined = undefined;
    let mullionPcs: string | undefined = undefined;
    if (hasMullion) {
      if (r.input.windowType === 'open' && (r.input.casementSubtype === 'double' || r.input.casementSubtype === 'triple') && r.frame && r.frame.heightMM > 0) {
        const val = Math.max(0, r.frame.heightMM - mullionDed);
        mullionCut = `${val} mm`;
        const multiplier = r.input.casementSubtype === 'triple' ? 2 : 1;
        mullionPcs = String(multiplier * (r.input.quantity && r.input.quantity > 0 ? r.input.quantity : 1));
      } else {
        mullionCut = '-';
        mullionPcs = '-';
      }
    }

    // Interlock cut mm: Sash Height - 5 mm (applicable only to sliding windows: 2-track, 2.5-track, 3-track)
    let interlockCut: string | undefined = undefined;
    if (hasInterlock) {
      if (r.input.windowType === 'sliding' && r.panel && r.panel.count > 0) {
        const val = r.interlockMM ?? Math.max(0, r.panel.heightMM - 5);
        interlockCut = `${val} mm`;
      } else {
        interlockCut = '-';
      }
    }

    // Mirror / Glass cut mm: Glass Height x Glass Width
    const mirrorCut =
      r.input.windowType === 'ventilator' || !r.mirror || r.mirror.count === 0
        ? '-'
        : `${r.mirror.heightMM} H × ${r.mirror.widthMM} W`;

    // Number of glass pieces:
    const glassPcsCount =
      r.input.windowType === 'ventilator' || !r.mirror || r.mirror.count === 0
        ? '-'
        : String(r.mirror.count * (r.input.quantity && r.input.quantity > 0 ? r.input.quantity : 1));

    // Optional 2.5T Mesh Sash Cut mm: Mesh Height x Mesh Width
    let meshCut: string | undefined = undefined;
    if (hasMesh) {
      if (r.additionalPanels && r.additionalPanels.length > 0) {
        const mesh = r.additionalPanels[0];
        meshCut = `${mesh.heightMM} H × ${mesh.widthMM} W`;
      } else {
        meshCut = '-';
      }
    }

    // Material mm: 85 mm for 85mm door, 66 mm for 66mm sliding, 58 mm for standard sliding, 108 mm for 108mm open door, '-' for others
    const isSliding = r.input.windowType === 'sliding';
    const is85mmSliding = isSliding && (r.input.profileSeries === '85mm' || r.frame.profileDepthMM === 85);
    const is66mmSliding = !is85mmSliding && isSliding && (r.input.profileSeries === '66mm' || r.input.profileSeries === '65mm' || r.frame.profileDepthMM === 66 || r.frame.profileDepthMM === 65);
    const isOpenDoor = r.input.windowType === 'open' && (r.input.profileSeries === '108mm' || r.frame.profileDepthMM === 108 || r.input.casementSubtype === 'door_with_bottom' || r.input.casementSubtype === 'door_without_bottom');
    const materialMM = is85mmSliding ? '85 mm' : (is66mmSliding ? '66 mm' : (isSliding ? '58 mm' : (isOpenDoor ? '108 mm' : '-')));

    const isFixed = r.input.windowType === 'fixed';
    const modelShortForm = getLSModelShortForm(r);

    rows.push({
      siNo: variant.siNo,
      siteHeight: siteH,
      siteWidth: siteW,
      modelName: modelShortForm,
      materialMM: materialMM,
      outerFrameMM: outerFrame,
      sashCutMM: sashCut,
      sashPcs: sashPcsCount,
      sashHPcs: sashHPcsCount,
      sashWPcs: sashWPcsCount,
      mullionMM: mullionCut,
      mullionPcs: mullionPcs,
      interlockMM: interlockCut,
      mirrorCutMM: mirrorCut,
      glassPcs: glassPcsCount,
      glassType: '', // Empty column: clients fill it out
      meshCutMM: meshCut,
      windowType: r.input.windowType,
      casementSubtype: r.input.casementSubtype,
      isFixed
    });
  });

  return rows;
};

/**
 * Standard L.S. Interiors Order Sheet Page Configuration
 * 14 spacious rows per page, neatly separated across 2 pages for standard 28-row sheets
 */
export const LS_SHEET_PAGE_SIZE = 14;

/**
 * Draws a True Vector L.S. Interiors Page directly in jsPDF (Infinite Resolution / Razor-sharp Print Quality)
 */
export const renderLSInteriorsVectorPage = (
  doc: jsPDF,
  pageRows: LSFlattenedRow[],
  options: LSInteriorsExportOptions = {},
  pageIndex: number = 0,
  totalPages: number = 1
): void => {
  const inkDark: [number, number, number] = [15, 41, 82]; // #0f2952 (deep navy)
  const inkGrid: [number, number, number] = [30, 58, 138]; // #1e3a8a

  const marginX = 7;
  const marginTop = 7;
  const boxW = 196; // Exact total table width in mm (A4 width 210mm - 14mm margins)
  const headerH = 14;
  const tableHeaderH = 9.8;
  const rowH = 18.35;
  const numRows = 14;
  const totalBoxH = headerH + tableHeaderH + numRows * rowH; // 280.7 mm

  // 1. Outer Border Box (Vector Rectangle) - Crisp 0.55mm Frame
  doc.setDrawColor(...inkDark);
  doc.setLineWidth(0.55);
  doc.rect(marginX, marginTop, boxW, totalBoxH);

  // 2. Header Bottom Divider Line
  const headerBottomY = marginTop + headerH;
  doc.setLineWidth(0.42);
  doc.line(marginX, headerBottomY, marginX + boxW, headerBottomY);

  // 3. Header Text - Responsive Branding with Anti-Collision Protection
  const customerName = options.customerName?.trim() || '';
  const customerPhone = options.customerPhone?.trim() || '';
  const dateStr = options.date?.trim() || new Date().toLocaleDateString('en-GB');

  // Customer Name (Left - Top Line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...inkDark);
  doc.text('Customer Name :', marginX + 3, marginTop + 4.8, { baseline: 'middle' });

  if (customerName) {
    let custSize = 10.5;
    doc.setFontSize(custSize);
    doc.setTextColor(29, 78, 216); // blue-700
    const custClean = cleanText(customerName);
    // Center title begins at x=73mm. marginX + 36 = 43mm. Max allowed customer width is 29mm.
    while (doc.getTextWidth(custClean) > 29 && custSize > 6.0) {
      custSize -= 0.4;
      doc.setFontSize(custSize);
    }
    doc.text(custClean, marginX + 36, marginTop + 4.8, { baseline: 'middle' });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('.....................................', marginX + 36, marginTop + 4.8, { baseline: 'middle' });
  }

  // Customer Phone (Left - Bottom Line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...inkDark);
  doc.text('Customer Phone:', marginX + 3, marginTop + 10.2, { baseline: 'middle' });

  if (customerPhone) {
    let phoneSize = 10.5;
    doc.setFontSize(phoneSize);
    doc.setTextColor(29, 78, 216); // blue-700
    const phoneClean = cleanText(customerPhone);
    while (doc.getTextWidth(phoneClean) > 29 && phoneSize > 6.0) {
      phoneSize -= 0.4;
      doc.setFontSize(phoneSize);
    }
    doc.text(phoneClean, marginX + 36, marginTop + 10.2, { baseline: 'middle' });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('.....................................', marginX + 36, marginTop + 10.2, { baseline: 'middle' });
  }

  // L.S.INTERIORS (Center Title - Exactly centered at x=105mm)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(24);
  doc.setTextColor(...inkDark);
  doc.text('L.S.INTERIORS', 105, marginTop + headerH / 2, { align: 'center', baseline: 'middle' });

  // Date (Right - Top Line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...inkDark);
  if (dateStr) {
    doc.text(`Date :  ${cleanText(dateStr)}`, marginX + boxW - 3, marginTop + 4.8, { align: 'right', baseline: 'middle' });
  } else {
    doc.text('Date : ........................', marginX + boxW - 3, marginTop + 4.8, { align: 'right', baseline: 'middle' });
  }

  // Subtitle / Label (Right - Bottom Line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(29, 78, 216);
  doc.text(`WORKSHOP ORDER SHEET (Pg ${pageIndex + 1}/${totalPages})`, marginX + boxW - 3, marginTop + 10.2, { align: 'right', baseline: 'middle' });

  // 4. Columns & Widths - ALL CONFIGURATIONS SUM TO EXACTLY 196 MM
  const includeMesh = options.includeMeshColumn ?? false;
  const includeInterlock = options.includeInterlockColumn ?? (pageRows.some(r => r.interlockMM !== undefined) || false);
  const includeMullion = options.includeMullionColumn ?? (pageRows.some(r => r.mullionMM !== undefined) || false);
  const mullionDed = options.mullionDeductionMM ?? 6;
  const mullionSubHeader = `H - ${mullionDed}`;

  interface ColumnDef {
    id: LSColumnId;
    header: string;
    subHeader?: string;
    width: number;
    colorPdf: [number, number, number];
  }

  let cols: ColumnDef[] = [];

  if (includeMullion && includeInterlock && includeMesh) {
    // 17 Columns (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 7, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 11, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 11, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 20, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 10, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 17, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 15, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 13, colorPdf: LS_COLOR_MAP.mullion.pdf },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 7, colorPdf: LS_COLOR_MAP.mullionPcs.pdf },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 14, colorPdf: LS_COLOR_MAP.interlock.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 17, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 7, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 11, colorPdf: LS_COLOR_MAP.glassType.pdf },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 14, colorPdf: LS_COLOR_MAP.meshCut.pdf }
    ];
  } else if (includeMullion && includeInterlock && !includeMesh) {
    // 16 Columns (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 7, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 12, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 12, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 21, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 11, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 18, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 16, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 14, colorPdf: LS_COLOR_MAP.mullion.pdf },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.mullionPcs.pdf },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 15, colorPdf: LS_COLOR_MAP.interlock.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 18, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 14, colorPdf: LS_COLOR_MAP.glassType.pdf }
    ];
  } else if (includeMullion && !includeInterlock && includeMesh) {
    // 16 Columns (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 7, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 12, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 12, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 21, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 11, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 18, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 16, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 14, colorPdf: LS_COLOR_MAP.mullion.pdf },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.mullionPcs.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 18, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 14, colorPdf: LS_COLOR_MAP.glassType.pdf },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 15, colorPdf: LS_COLOR_MAP.meshCut.pdf }
    ];
  } else if (!includeMullion && includeInterlock && includeMesh) {
    // 15 Columns (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 7, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 12, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 12, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 22, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 11, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 20, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 17, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 16, colorPdf: LS_COLOR_MAP.interlock.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 19, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 14, colorPdf: LS_COLOR_MAP.glassType.pdf },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 16, colorPdf: LS_COLOR_MAP.meshCut.pdf }
    ];
  } else if (includeMullion && !includeInterlock && !includeMesh) {
    // 15 Columns (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 7, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 12, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 12, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 22, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 11, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 20, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 17, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 15, colorPdf: LS_COLOR_MAP.mullion.pdf },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.mullionPcs.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 20, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 22, colorPdf: LS_COLOR_MAP.glassType.pdf }
    ];
  } else if (!includeMullion && includeInterlock && !includeMesh) {
    // 14 Columns (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 8, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 13, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 13, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 22, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 11, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 21, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 18, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 17, colorPdf: LS_COLOR_MAP.interlock.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 20, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 23, colorPdf: LS_COLOR_MAP.glassType.pdf }
    ];
  } else if (!includeMullion && !includeInterlock && includeMesh) {
    // 14 Columns (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 8, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 13, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 13, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 22, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 11, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 21, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 18, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 21, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 8, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 21, colorPdf: LS_COLOR_MAP.glassType.pdf },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 18, colorPdf: LS_COLOR_MAP.meshCut.pdf }
    ];
  } else {
    // 13 Columns Standard (Sum = 196 mm)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 8, colorPdf: LS_COLOR_MAP.sino.pdf },
      { id: 'height', header: 'Height', width: 13, colorPdf: LS_COLOR_MAP.height.pdf },
      { id: 'x', header: 'X', width: 4, colorPdf: LS_COLOR_MAP.x.pdf },
      { id: 'width', header: 'Width', width: 13, colorPdf: LS_COLOR_MAP.width.pdf },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 23, colorPdf: LS_COLOR_MAP.model.pdf },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 12, colorPdf: LS_COLOR_MAP.materialMM.pdf },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 22, colorPdf: LS_COLOR_MAP.outerFrame.pdf },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 19, colorPdf: LS_COLOR_MAP.sashCut.pdf },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashHPcs.pdf },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 9, colorPdf: LS_COLOR_MAP.sashWPcs.pdf },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 22, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 9, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 33, colorPdf: LS_COLOR_MAP.glassType.pdf }
    ];
  }

  const modelColumnIndex = cols.findIndex((col) => col.id === 'model');
  const materialColumnIndex = cols.findIndex((col) => col.id === 'materialMM');
  const outerFrameColumnIndex = cols.findIndex((col) => col.id === 'outerFrame');
  if (
    modelColumnIndex >= 0 &&
    materialColumnIndex === modelColumnIndex + 1 &&
    outerFrameColumnIndex >= 0
  ) {
    const [modelColumn, materialColumn] = cols.splice(modelColumnIndex, 2);
    const updatedOuterFrameIndex = cols.findIndex((col) => col.id === 'outerFrame');
    cols.splice(updatedOuterFrameIndex + 1, 0, modelColumn, materialColumn);
  }

  const colX: number[] = [marginX];
  for (let i = 0; i < cols.length; i++) {
    colX.push(colX[i] + cols[i].width);
  }

  // Table Header Row Bottom Divider Line
  const tableHeaderTopY = headerBottomY;
  const tableHeaderBottomY = tableHeaderTopY + tableHeaderH;
  const subHeaderDividerY = tableHeaderTopY + 4.9;

  // Crisp Light Slate Background for Table Header Row
  doc.setFillColor(241, 245, 249);
  doc.rect(marginX, tableHeaderTopY, boxW, tableHeaderH, 'F');

  doc.setDrawColor(...inkDark);
  doc.setLineWidth(0.42);
  doc.line(marginX, tableHeaderBottomY, marginX + boxW, tableHeaderBottomY);

  // Divider line dividing main column and sub-column (colX[4] to marginX + boxW)
  doc.setLineWidth(0.32);
  doc.line(colX[4], subHeaderDividerY, marginX + boxW, subHeaderDividerY);

  // Column Headers Text with Proportional Safe Scaling (No Letter Overlays)
  for (let c = 0; c < cols.length; c++) {
    const col = cols[c];
    const centerX = colX[c] + col.width / 2;
    const colColor = col.colorPdf;

    if (col.id === 'model' && cols[c + 1]?.id === 'materialMM') {
      // Main grouped header spanning across both model and materialMM
      const combinedW = cols[c].width + cols[c + 1].width;
      const combinedCenterX = colX[c] + combinedW / 2;
      doc.setFont('helvetica', 'bold');
      let headerSize = 7.5;
      doc.setFontSize(headerSize);
      while (doc.getTextWidth(cleanText(col.header)) > (combinedW - 2.5) && headerSize > 4.5) {
        headerSize -= 0.2;
        doc.setFontSize(headerSize);
      }
      doc.setTextColor(...colColor);
      doc.text(cleanText(col.header), combinedCenterX, tableHeaderTopY + 2.6, { align: 'center', baseline: 'middle' });

      // Sub-column header for Type
      doc.setFont('helvetica', 'bold');
      let typeFontSize = 6.8;
      doc.setFontSize(typeFontSize);
      const typeText = cleanText(col.subHeader || 'Type');
      while (doc.getTextWidth(typeText) > (col.width - 2.0) && typeFontSize > 4.0) {
        typeFontSize -= 0.2;
        doc.setFontSize(typeFontSize);
      }
      doc.text(typeText, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else if (col.id === 'materialMM') {
      // Sub-column header for material mm - Single Clean Line (No Vertical Letter Overlay)
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...colColor);
      let subFontSize = 5.8;
      doc.setFontSize(subFontSize);
      const matLabel = 'Material mm';
      while (doc.getTextWidth(matLabel) > (col.width - 1.2) && subFontSize > 3.8) {
        subFontSize -= 0.2;
        doc.setFontSize(subFontSize);
      }
      doc.text(matLabel, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else if (col.id === 'sashCut' && cols[c + 1]?.id === 'sashHPcs') {
      // Main grouped header spanning sashCut + sashHPcs + sashWPcs
      const sashGroupCols = [cols[c]];
      if (cols[c + 1]?.id === 'sashHPcs') sashGroupCols.push(cols[c + 1]);
      if (cols[c + 2]?.id === 'sashWPcs') sashGroupCols.push(cols[c + 2]);
      const combinedW = sashGroupCols.reduce((s, cc) => s + cc.width, 0);
      const combinedCenterX = colX[c] + combinedW / 2;
      doc.setFont('helvetica', 'bold');
      let headerSize = 7.5;
      doc.setFontSize(headerSize);
      while (doc.getTextWidth(cleanText(col.header)) > (combinedW - 2.5) && headerSize > 4.5) {
        headerSize -= 0.2;
        doc.setFontSize(headerSize);
      }
      doc.setTextColor(...colColor);
      doc.text(cleanText(col.header), combinedCenterX, tableHeaderTopY + 2.6, { align: 'center', baseline: 'middle' });

      // Sub-column header for sash cut
      doc.setFont('helvetica', 'bold');
      let subFontSize = 6.2;
      doc.setFontSize(subFontSize);
      const subText = cleanText(col.subHeader || 'H × W');
      while (doc.getTextWidth(subText) > (col.width - 1.8) && subFontSize > 3.8) {
        subFontSize -= 0.2;
        doc.setFontSize(subFontSize);
      }
      doc.text(subText, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else if (col.id === 'sashHPcs' || col.id === 'sashWPcs') {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...colColor);
      const label = col.id === 'sashHPcs' ? 'H Pcs' : 'W Pcs';
      let subFontSize = 5.6;
      doc.setFontSize(subFontSize);
      while (doc.getTextWidth(label) > (col.width - 1.2) && subFontSize > 3.6) {
        subFontSize -= 0.2;
        doc.setFontSize(subFontSize);
      }
      doc.text(label, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else if (col.id === 'mullion' && cols[c + 1]?.id === 'mullionPcs') {
      const combinedW = cols[c].width + cols[c + 1].width;
      const combinedCenterX = colX[c] + combinedW / 2;
      doc.setFont('helvetica', 'bold');
      let headerSize = 7.5;
      doc.setFontSize(headerSize);
      while (doc.getTextWidth(cleanText(col.header)) > (combinedW - 2.5) && headerSize > 4.5) {
        headerSize -= 0.2;
        doc.setFontSize(headerSize);
      }
      doc.setTextColor(...colColor);
      doc.text(cleanText(col.header), combinedCenterX, tableHeaderTopY + 2.6, { align: 'center', baseline: 'middle' });

      doc.setFont('helvetica', 'bold');
      let subFontSize = 6.2;
      doc.setFontSize(subFontSize);
      const subText = cleanText(col.subHeader || '');
      while (doc.getTextWidth(subText) > (col.width - 1.8) && subFontSize > 3.8) {
        subFontSize -= 0.2;
        doc.setFontSize(subFontSize);
      }
      doc.text(subText, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else if (col.id === 'mullionPcs' || col.id === 'glassPcs') {
      doc.setFont('helvetica', 'bold');
      let pcsFontSize = 5.8;
      doc.setFontSize(pcsFontSize);
      const pcsText = cleanText(col.subHeader || 'No.Pcs');
      while (doc.getTextWidth(pcsText) > (col.width - 1.2) && pcsFontSize > 3.6) {
        pcsFontSize -= 0.2;
        doc.setFontSize(pcsFontSize);
      }
      doc.setTextColor(...colColor);
      doc.text(pcsText, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else if (col.id === 'mirrorCut' && cols[c + 1]?.id === 'glassPcs') {
      const combinedW = cols[c].width + cols[c + 1].width;
      const combinedCenterX = colX[c] + combinedW / 2;
      doc.setFont('helvetica', 'bold');
      let headerSize = 7.5;
      doc.setFontSize(headerSize);
      while (doc.getTextWidth(cleanText(col.header)) > (combinedW - 2.5) && headerSize > 4.5) {
        headerSize -= 0.2;
        doc.setFontSize(headerSize);
      }
      doc.setTextColor(...colColor);
      doc.text(cleanText(col.header), combinedCenterX, tableHeaderTopY + 2.6, { align: 'center', baseline: 'middle' });

      doc.setFont('helvetica', 'bold');
      let subFontSize = 6.2;
      doc.setFontSize(subFontSize);
      const subText = cleanText(col.subHeader || 'H × W');
      while (doc.getTextWidth(subText) > (col.width - 1.8) && subFontSize > 3.8) {
        subFontSize -= 0.2;
        doc.setFontSize(subFontSize);
      }
      doc.text(subText, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else if (col.subHeader) {
      doc.setFont('helvetica', 'bold');
      let headerFontSize = 7.0;
      doc.setFontSize(headerFontSize);
      const headerText = cleanText(col.header);
      while (doc.getTextWidth(headerText) > (col.width - 1.8) && headerFontSize > 4.2) {
        headerFontSize -= 0.2;
        doc.setFontSize(headerFontSize);
      }
      doc.setTextColor(...colColor);
      doc.text(headerText, centerX, tableHeaderTopY + 2.6, { align: 'center', baseline: 'middle' });

      let subFontSize = 6.0;
      doc.setFontSize(subFontSize);
      const subText = cleanText(col.subHeader);
      while (doc.getTextWidth(subText) > (col.width - 1.8) && subFontSize > 3.8) {
        subFontSize -= 0.2;
        doc.setFontSize(subFontSize);
      }
      doc.setTextColor(...colColor);
      doc.text(subText, centerX, subHeaderDividerY + 2.5, { align: 'center', baseline: 'middle' });
    } else {
      // Single full-height header
      doc.setFont('helvetica', 'bold');
      let fullFontSize = 7.8;
      doc.setFontSize(fullFontSize);
      const headerText = cleanText(col.header);
      while (doc.getTextWidth(headerText) > (col.width - 1.6) && fullFontSize > 4.0) {
        fullFontSize -= 0.2;
        doc.setFontSize(fullFontSize);
      }
      doc.setTextColor(...colColor);
      doc.text(headerText, centerX, tableHeaderTopY + tableHeaderH / 2, { align: 'center', baseline: 'middle' });
    }
  }

  // 5. High-Precision Responsive Cell Drawing (Zero Overlay, Values Never Cross Column Lines)
  const drawCellText = (
    text: string,
    centerX: number,
    centerY: number,
    baseFontSize: number,
    maxWidth: number,
    color: [number, number, number],
    align: 'center' | 'left' = 'center',
    leftX?: number,
    isBold: boolean = false
  ) => {
    if (!text || text === '') return;
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    let currentSize = baseFontSize;
    doc.setFontSize(currentSize);
    let textW = doc.getTextWidth(text);
    // Instant proportional auto-scaling: guarantees text never crosses the column line
    if (textW > maxWidth && maxWidth > 0) {
      currentSize = Math.max(3.2, currentSize * (maxWidth / textW));
      doc.setFontSize(currentSize);
      textW = doc.getTextWidth(text);
      while (textW > maxWidth && currentSize > 2.8) {
        currentSize -= 0.15;
        doc.setFontSize(currentSize);
        textW = doc.getTextWidth(text);
      }
    }
    doc.setTextColor(...color);
    if (align === 'center') {
      doc.text(text, centerX, centerY, { align: 'center', baseline: 'middle' });
    } else {
      doc.text(text, leftX ?? (centerX - maxWidth / 2), centerY, { align: 'left', baseline: 'middle' });
    }
  };

  const cellTextColorPdf: [number, number, number] = [15, 23, 42];

  // Helper for drawing cut dimension blocks: splits "Height x Width" into 2 stacked lines
  // so text never scales down horizontally and instead renders in massive ~13pt bold font
  const drawCellCutBlock = (
    rawText: string | null | undefined,
    centerX: number,
    centerY: number,
    maxWidth: number,
    color: [number, number, number],
    isBold: boolean = true
  ) => {
    const cut = parseCutDimensions(rawText);
    if (!cut.w || cut.h === '-') {
      drawCellText(cut.h, centerX, centerY, 13.0, maxWidth, color, 'center', undefined, isBold);
    } else {
      drawCellText(cut.h, centerX, centerY - 3.4, 13.0, maxWidth, color, 'center', undefined, isBold);
      drawCellText(cut.w, centerX, centerY + 3.4, 13.0, maxWidth, color, 'center', undefined, isBold);
    }
  };

  // 6. Data Rows (14 Rows) - Formed as Prominent Enclosed Boxes with Unique Model Background Colors
  for (let r = 0; r < numRows; r++) {
    const rowTopY = tableHeaderBottomY + r * rowH;
    const rowBottomY = rowTopY + rowH;
    const centerY = rowTopY + rowH / 2;

    const row = pageRows[r];
    const isFixed = Boolean(row && (row.isFixed ?? (row.windowType === 'fixed' || row.modelName?.toUpperCase().includes('FIXED'))));

    if (row) {
      const bg = getLSModelBgColor(row, options.customModelColors);
      doc.setFillColor(...bg.pdf);
      doc.rect(marginX, rowTopY, boxW, rowH, 'F');
    }

    doc.setDrawColor(...inkDark);
    doc.setLineWidth(0.38);
    doc.line(marginX, rowBottomY, marginX + boxW, rowBottomY);

    // Multiplier 'X' in Column 2 (Large & Bold 16pt)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16.0);
    if (row) {
      doc.setTextColor(...cellTextColorPdf);
    } else {
      doc.setTextColor(203, 213, 225);
    }
    doc.text('X', colX[2] + cols[2].width / 2, centerY, { align: 'center', baseline: 'middle' });

    if (row) {
      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        const centerX = colX[c] + col.width / 2;
        // Available width with clean 0.5mm margin on each side: maximizes readable font size
        const availableW = Math.max(2.0, col.width - 1.0);

        switch (col.id) {
          case 'sino':
            if (row.siNo) {
              drawCellText(row.siNo, centerX, centerY, 13.5, availableW, cellTextColorPdf, 'center', undefined, true);
            }
            break;
          case 'height':
            if (row.siteHeight) {
              drawCellText(cleanText(row.siteHeight), centerX, centerY, 13.5, availableW, cellTextColorPdf, 'center', undefined, true);
            }
            break;
          case 'x':
            break;
          case 'width':
            if (row.siteWidth) {
              drawCellText(cleanText(row.siteWidth), centerX, centerY, 13.5, availableW, cellTextColorPdf, 'center', undefined, true);
            }
            break;
          case 'model':
            if (row.modelName) {
              const isDoor = row.modelName.includes('DOOR');
              const modelColor = isDoor
                ? ([2, 132, 199] as [number, number, number])
                : cellTextColorPdf;
              if (row.modelName.includes('OP/DOOR') && (row.modelName.includes('WITH BOTTOM') || row.modelName.includes('WITHOUT BOTTOM'))) {
                const isWithout = row.modelName.includes('WITHOUT');
                const subText = isWithout ? 'WITHOUT BOTTOM' : 'WITH BOTTOM';
                drawCellText(
                  '[OP/DOOR]',
                  centerX,
                  centerY - 3.2,
                  11.5,
                  availableW,
                  modelColor,
                  'center',
                  undefined,
                  true
                );
                drawCellText(
                  subText,
                  centerX,
                  centerY + 3.4,
                  9.0,
                  availableW,
                  [15, 23, 42],
                  'center',
                  undefined,
                  true
                );
              } else {
                drawCellText(
                  cleanText(row.modelName),
                  centerX,
                  centerY,
                  12.0,
                  availableW,
                  modelColor,
                  'center',
                  undefined,
                  true
                );
              }
            }
            break;
          case 'materialMM':
            if (row.materialMM) {
              drawCellText(
                cleanText(row.materialMM),
                centerX,
                centerY,
                12.5,
                availableW,
                cellTextColorPdf,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'outerFrame':
            if (row.outerFrameMM) {
              drawCellCutBlock(
                row.outerFrameMM,
                centerX,
                centerY,
                availableW,
                cellTextColorPdf,
                true
              );
            }
            break;
          case 'sashCut':
            if (row.sashCutMM) {
              drawCellCutBlock(
                row.sashCutMM,
                centerX,
                centerY,
                availableW,
                cellTextColorPdf,
                true
              );
            }
            break;
          case 'sashHPcs':
            if (row.sashHPcs) {
              drawCellText(
                row.sashHPcs,
                centerX,
                centerY,
                13.5,
                availableW,
                cellTextColorPdf,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'sashWPcs':
            if (row.sashWPcs) {
              drawCellText(
                row.sashWPcs,
                centerX,
                centerY,
                13.5,
                availableW,
                cellTextColorPdf,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'mullion':
            if (row.mullionMM) {
              drawCellCutBlock(
                row.mullionMM,
                centerX,
                centerY,
                availableW,
                cellTextColorPdf,
                true
              );
            }
            break;
          case 'mullionPcs':
            if (row.mullionPcs) {
              drawCellText(
                row.mullionPcs,
                centerX,
                centerY,
                13.5,
                availableW,
                cellTextColorPdf,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'interlock':
            if (row.interlockMM) {
              drawCellCutBlock(
                row.interlockMM,
                centerX,
                centerY,
                availableW,
                cellTextColorPdf,
                true
              );
            }
            break;
          case 'mirrorCut':
            if (row.mirrorCutMM) {
              drawCellCutBlock(
                row.mirrorCutMM,
                centerX,
                centerY,
                availableW,
                cellTextColorPdf,
                true
              );
            }
            break;
          case 'glassPcs':
            if (row.glassPcs) {
              drawCellText(
                row.glassPcs,
                centerX,
                centerY,
                13.5,
                availableW,
                cellTextColorPdf,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'glassType':
            if (row.glassType) {
              drawCellText(
                row.glassType,
                centerX,
                centerY,
                11.5,
                availableW,
                cellTextColorPdf,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'meshCut':
            if (includeMesh && row.meshCutMM) {
              drawCellCutBlock(
                row.meshCutMM,
                centerX,
                centerY,
                availableW,
                cellTextColorPdf,
                true
              );
            }
            break;
        }
      }
    }
  }

  // 7. Vertical Column Dividers - Precise Alignment
  doc.setDrawColor(...inkDark);
  doc.setLineWidth(0.38);
  for (let c = 1; c < colX.length - 1; c++) {
    const isSubColDivider =
      (cols[c - 1]?.id === 'model' && cols[c]?.id === 'materialMM') ||
      (cols[c - 1]?.id === 'sashCut' && cols[c]?.id === 'sashHPcs') ||
      (cols[c - 1]?.id === 'sashHPcs' && cols[c]?.id === 'sashWPcs') ||
      (cols[c - 1]?.id === 'mullion' && cols[c]?.id === 'mullionPcs') ||
      (cols[c - 1]?.id === 'mirrorCut' && cols[c]?.id === 'glassPcs');
    const startY = isSubColDivider ? subHeaderDividerY : tableHeaderTopY;
    doc.line(colX[c], startY, colX[c], marginTop + totalBoxH);
  }

  // 8. Bottom Page Footer
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...inkDark);
  const footerY = totalBoxH + marginTop + 4.2;
  doc.text(`Page ${pageIndex + 1} of ${totalPages}   •   L.S. INTERIORS WORKSHOP ORDER SHEET`, marginX + 3, footerY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.0);
  doc.setTextColor(100, 116, 139);
  doc.text(`Workshop Supervisor / QC Signature: ____________________________________`, marginX + boxW - 3, footerY, { align: 'right' });
};
export const generateLSInteriorsSheetCanvas = (
  results: CalculationResult[],
  options: LSInteriorsExportOptions = {},
  pageIndex: number = 0,
  pageSize: number = 14
): HTMLCanvasElement | null => {
  if (typeof document === 'undefined') {
    return null;
  }

  const canvas = document.createElement('canvas');
  // Ultra-crisp 300 DPI A4 resolution (2480 × 3508 px)
  const width = 2480;
  const height = 3508;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // High-res pixel scale
  const marginX = 76;
  const marginTop = 76;
  const boxW = width - marginX * 2; // 2328 px
  const headerH = 158;
  const tableHeaderH = 110;
  const rowH = 215;
  const numRows = pageSize; // 14 rows
  const tableH = tableHeaderH + numRows * rowH; // 110 + 14 * 215 = 3120 px
  const totalBoxH = headerH + tableH; // 3278 px

  const inkDark = '#0f2952';

  // Outer Rectangle Border - 6px Bold Frame
  ctx.strokeStyle = inkDark;
  ctx.lineWidth = 6;
  ctx.strokeRect(marginX, marginTop, boxW, totalBoxH);

  // Header Section Divider Line
  const headerBottomY = marginTop + headerH;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(marginX, headerBottomY);
  ctx.lineTo(marginX + boxW, headerBottomY);
  ctx.stroke();

  // Header Content - Responsive Anti-Collision Branding & Typography
  const customerName = options.customerName?.trim() || '';
  const customerPhone = options.customerPhone?.trim() || '';
  const dateStr = options.date?.trim() || new Date().toLocaleDateString('en-GB');

  // Customer Name (Left - Top Line)
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 30px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Customer Name :', marginX + 32, marginTop + 55);

  if (customerName) {
    let custSize = 34;
    ctx.font = `bold ${custSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillStyle = '#1d4ed8';
    const custClean = cleanText(customerName);
    // Center title is at width / 2 = 1240. MarginX + 340 = 416. Max available is ~450px.
    const maxCustW = width / 2 - (marginX + 340) - 70;
    while (ctx.measureText(custClean).width > maxCustW && custSize > 18) {
      custSize -= 1;
      ctx.font = `bold ${custSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    }
    ctx.fillText(custClean, marginX + 340, marginTop + 55);
  } else {
    ctx.fillStyle = '#64748b';
    ctx.font = '30px monospace';
    ctx.fillText('....................................', marginX + 340, marginTop + 55);
  }

  // Customer Phone (Left - Bottom Line)
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 30px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Customer Phone:', marginX + 32, marginTop + 115);

  if (customerPhone) {
    let phoneSize = 34;
    ctx.font = `bold ${phoneSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillStyle = '#1d4ed8';
    const phoneClean = cleanText(customerPhone);
    const maxPhoneW = width / 2 - (marginX + 340) - 70;
    while (ctx.measureText(phoneClean).width > maxPhoneW && phoneSize > 18) {
      phoneSize -= 1;
      ctx.font = `bold ${phoneSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    }
    ctx.fillText(phoneClean, marginX + 340, marginTop + 115);
  } else {
    ctx.fillStyle = '#64748b';
    ctx.font = '30px monospace';
    ctx.fillText('....................................', marginX + 340, marginTop + 115);
  }

  // L.S.INTERIORS (Center Title - Exactly centered at width / 2)
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 78px "Plus Jakarta Sans", "Arial Black", sans-serif';
  ctx.fillText('L.S.INTERIORS', width / 2, marginTop + headerH / 2);

  // Date (Right - Top Line)
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 30px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = inkDark;

  if (dateStr) {
    ctx.fillText(`Date :  ${dateStr}`, marginX + boxW - 32, marginTop + 55);
  } else {
    ctx.fillText('Date : ........................', marginX + boxW - 32, marginTop + 55);
  }

  // Columns & Widths - ALL CONFIGURATIONS SUM TO EXACTLY 2328 PX MATCHING boxW
  const includeMesh = options.includeMeshColumn ?? false;
  const includeInterlock = options.includeInterlockColumn ?? hasSlidingInResults(results);
  const includeMullion = options.includeMullionColumn ?? hasDoubleWindowInResults(results);
  const mullionDed = options.mullionDeductionMM ?? 6;
  const mullionSubHeader = `H - ${mullionDed}`;

  const effectiveOptions: LSInteriorsExportOptions = {
    ...options,
    includeInterlockColumn: includeInterlock,
    includeMullionColumn: includeMullion,
    mullionDeductionMM: mullionDed
  };
  const flattenedRows = prepareLSRows(results, effectiveOptions);
  const totalPages = Math.max(1, Math.ceil(flattenedRows.length / pageSize));

  // Subtitle (Right - Bottom Line)
  ctx.font = 'bold 24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = '#1d4ed8';
  ctx.fillText(`WORKSHOP ORDER SHEET (Pg ${pageIndex + 1}/${totalPages})`, marginX + boxW - 32, marginTop + 115);

  interface CanvasColumnDef {
    id: LSColumnId;
    header: string;
    subHeader?: string;
    width: number;
    colorCanvas: string;
  }

  let cols: CanvasColumnDef[] = [];

  if (includeMullion && includeInterlock && includeMesh) {
    // 17 Columns (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 83, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 131, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 131, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 238, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 119, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 202, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 178, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 154, colorCanvas: LS_COLOR_MAP.mullion.canvas },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 83, colorCanvas: LS_COLOR_MAP.mullionPcs.canvas },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 166, colorCanvas: LS_COLOR_MAP.interlock.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 202, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 83, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 131, colorCanvas: LS_COLOR_MAP.glassType.canvas },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 165, colorCanvas: LS_COLOR_MAP.meshCut.canvas }
    ];
  } else if (includeMullion && includeInterlock && !includeMesh) {
    // 16 Columns (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 83, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 143, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 143, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 249, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 131, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 214, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 190, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 166, colorCanvas: LS_COLOR_MAP.mullion.canvas },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.mullionPcs.canvas },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 178, colorCanvas: LS_COLOR_MAP.interlock.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 214, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 165, colorCanvas: LS_COLOR_MAP.glassType.canvas }
    ];
  } else if (includeMullion && !includeInterlock && includeMesh) {
    // 16 Columns (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 83, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 143, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 143, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 249, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 131, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 214, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 190, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 166, colorCanvas: LS_COLOR_MAP.mullion.canvas },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.mullionPcs.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 214, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 166, colorCanvas: LS_COLOR_MAP.glassType.canvas },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 177, colorCanvas: LS_COLOR_MAP.meshCut.canvas }
    ];
  } else if (!includeMullion && includeInterlock && includeMesh) {
    // 15 Columns (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 83, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 143, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 143, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 261, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 131, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 238, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 202, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 190, colorCanvas: LS_COLOR_MAP.interlock.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 226, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 166, colorCanvas: LS_COLOR_MAP.glassType.canvas },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 188, colorCanvas: LS_COLOR_MAP.meshCut.canvas }
    ];
  } else if (includeMullion && !includeInterlock && !includeMesh) {
    // 15 Columns (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 83, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 143, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 143, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 261, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 131, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 238, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 202, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'mullion', header: 'Mullion mm', subHeader: mullionSubHeader, width: 178, colorCanvas: LS_COLOR_MAP.mullion.canvas },
      { id: 'mullionPcs', header: 'Mullion mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.mullionPcs.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 238, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 259, colorCanvas: LS_COLOR_MAP.glassType.canvas }
    ];
  } else if (!includeMullion && includeInterlock && !includeMesh) {
    // 14 Columns (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 95, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 154, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 154, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 261, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 131, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 249, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 214, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'interlock', header: 'Interlock mm', subHeader: 'Sash H - 5', width: 202, colorCanvas: LS_COLOR_MAP.interlock.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 238, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 273, colorCanvas: LS_COLOR_MAP.glassType.canvas }
    ];
  } else if (!includeMullion && !includeInterlock && includeMesh) {
    // 14 Columns (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 95, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 154, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 154, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 261, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 131, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 249, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 214, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 249, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 95, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 249, colorCanvas: LS_COLOR_MAP.glassType.canvas },
      { id: 'meshCut', header: '2.5T Mesh mm', subHeader: 'H × W', width: 215, colorCanvas: LS_COLOR_MAP.meshCut.canvas }
    ];
  } else {
    // 13 Columns Standard (Sum = 2328 px)
    cols = [
      { id: 'sino', header: 'Si.No.', width: 95, colorCanvas: LS_COLOR_MAP.sino.canvas },
      { id: 'height', header: 'Height', width: 154, colorCanvas: LS_COLOR_MAP.height.canvas },
      { id: 'x', header: 'X', width: 48, colorCanvas: LS_COLOR_MAP.x.canvas },
      { id: 'width', header: 'Width', width: 154, colorCanvas: LS_COLOR_MAP.width.canvas },
      { id: 'model', header: 'Model Name', subHeader: 'Type', width: 273, colorCanvas: LS_COLOR_MAP.model.canvas },
      { id: 'materialMM', header: 'Model Name', subHeader: 'Material mm', width: 143, colorCanvas: LS_COLOR_MAP.materialMM.canvas },
      { id: 'outerFrame', header: 'Outer Frame mm', subHeader: 'H × W', width: 261, colorCanvas: LS_COLOR_MAP.outerFrame.canvas },
      { id: 'sashCut', header: 'Sash Cut mm', subHeader: 'H × W', width: 226, colorCanvas: LS_COLOR_MAP.sashCut.canvas },
      { id: 'sashHPcs', header: 'Sash Cut mm', subHeader: 'H Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashHPcs.canvas },
      { id: 'sashWPcs', header: 'Sash Cut mm', subHeader: 'W Pcs', width: 107, colorCanvas: LS_COLOR_MAP.sashWPcs.canvas },
      { id: 'mirrorCut', header: 'Glass Cut mm', subHeader: 'H × W', width: 261, colorCanvas: LS_COLOR_MAP.mirrorCut.canvas },
      { id: 'glassPcs', header: 'Glass Cut mm', subHeader: 'No.Pcs', width: 107, colorCanvas: LS_COLOR_MAP.glassPcs.canvas },
      { id: 'glassType', header: 'Glass Type', subHeader: 'Client Fill', width: 392, colorCanvas: LS_COLOR_MAP.glassType.canvas }
    ];
  }

  const modelColumnIndex = cols.findIndex((col) => col.id === 'model');
  const materialColumnIndex = cols.findIndex((col) => col.id === 'materialMM');
  const outerFrameColumnIndex = cols.findIndex((col) => col.id === 'outerFrame');
  if (
    modelColumnIndex >= 0 &&
    materialColumnIndex === modelColumnIndex + 1 &&
    outerFrameColumnIndex >= 0
  ) {
    const [modelColumn, materialColumn] = cols.splice(modelColumnIndex, 2);
    const updatedOuterFrameIndex = cols.findIndex((col) => col.id === 'outerFrame');
    cols.splice(updatedOuterFrameIndex + 1, 0, modelColumn, materialColumn);
  }

  const colX: number[] = [marginX];
  for (let i = 0; i < cols.length; i++) {
    colX.push(colX[i] + cols[i].width);
  }

  // Table Header Row Bottom Line
  const tableHeaderTopY = headerBottomY;
  const tableHeaderBottomY = tableHeaderTopY + tableHeaderH;
  const subHeaderDividerY = tableHeaderTopY + tableHeaderH / 2;

  // Crisp Light Slate Background for Table Header Row
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(marginX, tableHeaderTopY, boxW, tableHeaderH);

  ctx.lineWidth = 4.0;
  ctx.strokeStyle = inkDark;
  ctx.beginPath();
  ctx.moveTo(marginX, tableHeaderBottomY);
  ctx.lineTo(marginX + boxW, tableHeaderBottomY);
  ctx.stroke();

  // Horizontal divider line dividing main column and sub-column (across model and cut columns: colX[4] to marginX + boxW)
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = inkDark;
  ctx.beginPath();
  ctx.moveTo(colX[4], subHeaderDividerY);
  ctx.lineTo(marginX + boxW, subHeaderDividerY);
  ctx.stroke();

  // Column Headers Text - Clean Legibility Typography
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let c = 0; c < cols.length; c++) {
    const col = cols[c];
    const centerX = colX[c] + col.width / 2;
    const colColor = col.colorCanvas;

    if (col.id === 'model' && cols[c + 1]?.id === 'materialMM') {
      // Main grouped header spanning across both model (Type) and materialMM
      const combinedW = cols[c].width + cols[c + 1].width;
      const combinedCenterX = colX[c] + combinedW / 2;
      ctx.fillStyle = colColor;
      let headerSize = cols.length >= 11 ? 22 : 24;
      ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      while (ctx.measureText(col.header).width > (combinedW - 20) && headerSize > 13) {
        headerSize -= 1;
        ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(col.header, combinedCenterX, tableHeaderTopY + 26);

      // Sub-column header for model type
      let typeSize = cols.length >= 11 ? 17 : 19;
      ctx.font = `bold ${typeSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const typeText = col.subHeader || 'Type';
      while (ctx.measureText(typeText).width > (col.width - 12) && typeSize > 11) {
        typeSize -= 1;
        ctx.font = `bold ${typeSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(typeText, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'materialMM') {
      // Sub-column header for material mm (single clean line, anti-collision)
      ctx.fillStyle = colColor;
      let matSize = cols.length >= 11 ? 16 : 18;
      ctx.font = `bold ${matSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const matSubText = col.subHeader || 'Material mm';
      while (ctx.measureText(matSubText).width > (col.width - 10) && matSize > 10) {
        matSize -= 1;
        ctx.font = `bold ${matSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(matSubText, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'sashCut' && cols[c + 1]?.id === 'sashHPcs') {
      // Main grouped header spanning across sashCut + sashHPcs + sashWPcs
      const sashGroupColsC = [cols[c]];
      if (cols[c + 1]?.id === 'sashHPcs') sashGroupColsC.push(cols[c + 1]);
      if (cols[c + 2]?.id === 'sashWPcs') sashGroupColsC.push(cols[c + 2]);
      const combinedW = sashGroupColsC.reduce((s, cc) => s + cc.width, 0);
      const combinedCenterX = colX[c] + combinedW / 2;
      ctx.fillStyle = colColor;
      let headerSize = cols.length >= 11 ? 22 : 24;
      ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      while (ctx.measureText(col.header).width > (combinedW - 20) && headerSize > 13) {
        headerSize -= 1;
        ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(col.header, combinedCenterX, tableHeaderTopY + 26);

      // Sub-column header for sash cut (H × W)
      let subSize = cols.length >= 11 ? 17 : 19;
      ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const subText = col.subHeader || '';
      while (ctx.measureText(subText).width > (col.width - 12) && subSize > 11) {
        subSize -= 1;
        ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(subText, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'sashHPcs' || col.id === 'sashWPcs') {
      // Sub-column header for sash H Pcs / W Pcs
      ctx.fillStyle = colColor;
      const label = col.id === 'sashHPcs' ? 'H Pcs' : 'W Pcs';
      let pcsSize = 16;
      ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      while (ctx.measureText(label).width > (col.width - 10) && pcsSize > 9) {
        pcsSize -= 1;
        ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(label, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'sashPcs') {
      // Sub-column header for sash pieces (No.Pcs)
      ctx.fillStyle = colColor;
      let pcsSize = cols.length >= 11 ? 16 : 18;
      ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const pcsText = col.subHeader || 'No.Pcs';
      while (ctx.measureText(pcsText).width > (col.width - 10) && pcsSize > 9) {
        pcsSize -= 1;
        ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(pcsText, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'mullion' && cols[c + 1]?.id === 'mullionPcs') {
      // Main grouped header spanning across both mullion and mullionPcs
      const combinedW = cols[c].width + cols[c + 1].width;
      const combinedCenterX = colX[c] + combinedW / 2;
      ctx.fillStyle = colColor;
      let headerSize = cols.length >= 11 ? 22 : 24;
      ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      while (ctx.measureText(col.header).width > (combinedW - 20) && headerSize > 13) {
        headerSize -= 1;
        ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(col.header, combinedCenterX, tableHeaderTopY + 26);

      // Sub-column header for mullion cut (H - deduction)
      let subSize = cols.length >= 11 ? 17 : 19;
      ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const subText = col.subHeader || '';
      while (ctx.measureText(subText).width > (col.width - 12) && subSize > 11) {
        subSize -= 1;
        ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(subText, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'mullionPcs') {
      // Sub-column header for mullion pieces (No.Pcs)
      ctx.fillStyle = colColor;
      let pcsSize = cols.length >= 11 ? 16 : 18;
      ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const pcsText = col.subHeader || 'No.Pcs';
      while (ctx.measureText(pcsText).width > (col.width - 10) && pcsSize > 9) {
        pcsSize -= 1;
        ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(pcsText, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'mirrorCut' && cols[c + 1]?.id === 'glassPcs') {
      // Main grouped header spanning across both mirrorCut and glassPcs
      const combinedW = cols[c].width + cols[c + 1].width;
      const combinedCenterX = colX[c] + combinedW / 2;
      ctx.fillStyle = colColor;
      let headerSize = cols.length >= 11 ? 22 : 24;
      ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      while (ctx.measureText(col.header).width > (combinedW - 20) && headerSize > 13) {
        headerSize -= 1;
        ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(col.header, combinedCenterX, tableHeaderTopY + 26);

      // Sub-column header for glass cut (H × W)
      let subSize = cols.length >= 11 ? 17 : 19;
      ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const subText = col.subHeader || '';
      while (ctx.measureText(subText).width > (col.width - 12) && subSize > 11) {
        subSize -= 1;
        ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(subText, centerX, subHeaderDividerY + 26);
    } else if (col.id === 'glassPcs') {
      // Sub-column header for glass pieces (No.Pcs)
      ctx.fillStyle = colColor;
      let pcsSize = cols.length >= 11 ? 16 : 18;
      ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const pcsText = col.subHeader || 'No.Pcs';
      while (ctx.measureText(pcsText).width > (col.width - 10) && pcsSize > 9) {
        pcsSize -= 1;
        ctx.font = `bold ${pcsSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(pcsText, centerX, subHeaderDividerY + 26);
    } else if (col.subHeader) {
      // Main cut column header
      ctx.fillStyle = colColor;
      let headerSize = cols.length >= 11 ? 20 : 22;
      ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const headerText = col.header;
      while (ctx.measureText(headerText).width > (col.width - 14) && headerSize > 11) {
        headerSize -= 1;
        ctx.font = `bold ${headerSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(headerText, centerX, tableHeaderTopY + 26);

      // Sub-column header
      ctx.fillStyle = colColor;
      let subSize = cols.length >= 11 ? 16 : 18;
      ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const subText = col.subHeader;
      while (ctx.measureText(subText).width > (col.width - 12) && subSize > 10) {
        subSize -= 1;
        ctx.font = `bold ${subSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(subText, centerX, subHeaderDividerY + 26);
    } else {
      // Single full-height header (Si.No., Height, X, Width)
      ctx.fillStyle = colColor;
      let fullSize = cols.length >= 11 ? 22 : 24;
      ctx.font = `bold ${fullSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      const headerText = col.header;
      while (ctx.measureText(headerText).width > (col.width - 12) && fullSize > 11) {
        fullSize -= 1;
        ctx.font = `bold ${fullSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      }
      ctx.fillText(headerText, centerX, tableHeaderTopY + tableHeaderH / 2);
    }
  }

  // Helper for drawing row cell text on canvas with boundary protection & proportional auto-scaling
  const drawCanvasCellText = (
    text: string,
    centerX: number,
    centerY: number,
    baseFontPx: number,
    fontFamily: string,
    maxWidth: number,
    color: string,
    align: CanvasTextAlign = 'center',
    leftX?: number,
    isBold: boolean = false
  ) => {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    let size = baseFontPx;
    const weight = isBold ? 'bold' : '600';
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    let textW = ctx.measureText(text).width;
    if (textW > maxWidth && textW > 0) {
      size = Math.max(9, Math.floor(size * (maxWidth / textW)));
      ctx.font = `${weight} ${size}px ${fontFamily}`;
      textW = ctx.measureText(text).width;
      while (textW > maxWidth && size > 8) {
        size -= 1;
        ctx.font = `${weight} ${size}px ${fontFamily}`;
        textW = ctx.measureText(text).width;
      }
    }
    ctx.fillText(text, align === 'center' ? centerX : (leftX ?? centerX - maxWidth / 2), centerY);
  };

  // High-contrast, sharp dark charcoal ink for all cell data
  const cellTextColorCanvas = '#0f172a';

  // Helper for drawing cut dimension blocks in 300 DPI canvas: 2 stacked lines (Top: Height, Bottom: Width)
  const drawCanvasCellCutBlock = (
    rawText: string | null | undefined,
    centerX: number,
    centerY: number,
    maxWidth: number,
    color: string,
    isBold: boolean = true
  ) => {
    const cut = parseCutDimensions(rawText);
    if (!cut.w || cut.h === '-') {
      drawCanvasCellText(
        cut.h,
        centerX,
        centerY,
        42,
        '"JetBrains Mono", monospace',
        maxWidth,
        color,
        'center',
        undefined,
        isBold
      );
    } else {
      drawCanvasCellText(
        cut.h,
        centerX,
        centerY - 38,
        42,
        '"JetBrains Mono", monospace',
        maxWidth,
        color,
        'center',
        undefined,
        isBold
      );
      drawCanvasCellText(
        cut.w,
        centerX,
        centerY + 38,
        42,
        '"JetBrains Mono", monospace',
        maxWidth,
        color,
        'center',
        undefined,
        isBold
      );
    }
  };

  // Data Rows (14 Rows) - Formed as Prominent Enclosed Boxes with Unique Model Background Colors
  const startIdx = pageIndex * pageSize;
  const endIdx = startIdx + pageSize;
  const pageRows = flattenedRows.slice(startIdx, endIdx);

  ctx.lineWidth = 3.5;
  ctx.strokeStyle = inkDark;

  for (let r = 0; r < numRows; r++) {
    const rowTopY = tableHeaderBottomY + r * rowH;
    const rowBottomY = rowTopY + rowH;
    const centerY = rowTopY + rowH / 2;

    // Active Row Data & Fixed Window Detection
    const rowData = pageRows[r];
    const isFixed = Boolean(rowData && (rowData.isFixed ?? (rowData.windowType === 'fixed' || rowData.modelName?.toUpperCase().includes('FIXED'))));

    // Fill Row / Cell Background with Window Type's Unique Color
    if (rowData) {
      const bg = getLSModelBgColor(rowData, options.customModelColors);
      ctx.fillStyle = bg.canvas;
      ctx.fillRect(marginX, rowTopY, boxW, rowH);
    }

    // Horizontal divider line forming crisp framed boxes
    ctx.beginPath();
    ctx.moveTo(marginX, rowBottomY);
    ctx.lineTo(marginX + boxW, rowBottomY);
    ctx.stroke();

    // Column 2 ('X') centered - 52px Bold
    ctx.fillStyle = rowData ? cellTextColorCanvas : '#cbd5e1';
    ctx.font = 'bold 52px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('X', colX[2] + cols[2].width / 2, centerY);

    if (rowData) {
      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        const centerX = colX[c] + col.width / 2;
        // Strictly reserve 8px margin on left and right borders of cell
        const availableW = Math.max(16, col.width - 16);

        switch (col.id) {
          case 'sino':
            if (rowData.siNo) {
              drawCanvasCellText(
                rowData.siNo,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'height':
            if (rowData.siteHeight) {
              drawCanvasCellText(
                rowData.siteHeight,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'x':
            // Already drawn
            break;
          case 'width':
            if (rowData.siteWidth) {
              drawCanvasCellText(
                rowData.siteWidth,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'model':
            if (rowData.modelName) {
              const isDoor = rowData.modelName.includes('DOOR');
              const modelColorCanvas = isDoor ? '#0284c7' : cellTextColorCanvas;
              if (rowData.modelName.includes('OP/DOOR') && (rowData.modelName.includes('WITH BOTTOM') || rowData.modelName.includes('WITHOUT BOTTOM'))) {
                const isWithout = rowData.modelName.includes('WITHOUT');
                const subText = isWithout ? 'WITHOUT BOTTOM' : 'WITH BOTTOM';
                drawCanvasCellText(
                  '[OP/DOOR]',
                  centerX,
                  centerY - 20,
                  34,
                  '"Plus Jakarta Sans", Arial, sans-serif',
                  availableW,
                  modelColorCanvas,
                  'center',
                  undefined,
                  true
                );
                drawCanvasCellText(
                  subText,
                  centerX,
                  centerY + 22,
                  24,
                  '"Plus Jakarta Sans", Arial, sans-serif',
                  availableW,
                  '#0f172a',
                  'center',
                  undefined,
                  true
                );
              } else {
                drawCanvasCellText(
                  rowData.modelName,
                  centerX,
                  centerY,
                  38,
                  '"Plus Jakarta Sans", Arial, sans-serif',
                  availableW,
                  modelColorCanvas,
                  'center',
                  undefined,
                  true
                );
              }
            }
            break;
          case 'materialMM':
            if (rowData.materialMM) {
              drawCanvasCellText(
                rowData.materialMM,
                centerX,
                centerY,
                40,
                '"Plus Jakarta Sans", Arial, sans-serif',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'outerFrame':
            if (rowData.outerFrameMM) {
              drawCanvasCellCutBlock(
                rowData.outerFrameMM,
                centerX,
                centerY,
                availableW,
                cellTextColorCanvas,
                true
              );
            }
            break;
          case 'sashCut':
            if (rowData.sashCutMM) {
              drawCanvasCellCutBlock(
                rowData.sashCutMM,
                centerX,
                centerY,
                availableW,
                cellTextColorCanvas,
                true
              );
            }
            break;
          case 'sashHPcs':
            if (rowData.sashHPcs) {
              drawCanvasCellText(
                rowData.sashHPcs,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'sashWPcs':
            if (rowData.sashWPcs) {
              drawCanvasCellText(
                rowData.sashWPcs,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'sashPcs':
            if (rowData.sashPcs) {
              drawCanvasCellText(
                rowData.sashPcs,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'mullion':
            if (rowData.mullionMM) {
              drawCanvasCellCutBlock(
                rowData.mullionMM,
                centerX,
                centerY,
                availableW,
                cellTextColorCanvas,
                true
              );
            }
            break;
          case 'mullionPcs':
            if (rowData.mullionPcs) {
              drawCanvasCellText(
                rowData.mullionPcs,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'interlock':
            if (rowData.interlockMM) {
              drawCanvasCellCutBlock(
                rowData.interlockMM,
                centerX,
                centerY,
                availableW,
                cellTextColorCanvas,
                true
              );
            }
            break;
          case 'mirrorCut':
            if (rowData.mirrorCutMM) {
              drawCanvasCellCutBlock(
                rowData.mirrorCutMM,
                centerX,
                centerY,
                availableW,
                cellTextColorCanvas,
                true
              );
            }
            break;
          case 'glassPcs':
            if (rowData.glassPcs) {
              drawCanvasCellText(
                rowData.glassPcs,
                centerX,
                centerY,
                44,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'glassType':
            if (rowData.glassType) {
              drawCanvasCellText(
                rowData.glassType,
                centerX,
                centerY,
                36,
                '"JetBrains Mono", monospace',
                availableW,
                cellTextColorCanvas,
                'center',
                undefined,
                true
              );
            }
            break;
          case 'meshCut':
            if (includeMesh && rowData.meshCutMM) {
              drawCanvasCellCutBlock(
                rowData.meshCutMM,
                centerX,
                centerY,
                availableW,
                cellTextColorCanvas,
                true
              );
            }
            break;
        }
      }
    }
  }

  // Vertical Column Dividers - Precise Alignment
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = inkDark;
  for (let c = 1; c < colX.length - 1; c++) {
    const isSubColDivider =
      (cols[c - 1]?.id === 'model' && cols[c]?.id === 'materialMM') ||
      (cols[c - 1]?.id === 'sashCut' && cols[c]?.id === 'sashHPcs') ||
      (cols[c - 1]?.id === 'sashHPcs' && cols[c]?.id === 'sashWPcs') ||
      (cols[c - 1]?.id === 'mullion' && cols[c]?.id === 'mullionPcs') ||
      (cols[c - 1]?.id === 'mirrorCut' && cols[c]?.id === 'glassPcs');
    const startY = isSubColDivider ? subHeaderDividerY : tableHeaderTopY;
    ctx.beginPath();
    ctx.moveTo(colX[c], startY);
    ctx.lineTo(colX[c], tableHeaderBottomY + numRows * rowH);
    ctx.stroke();
  }

  // Bottom Page Footer
  const footerY = totalBoxH + marginTop + 44;
  ctx.font = 'bold 26px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'left';
  ctx.fillText(`Page ${pageIndex + 1} of ${totalPages}   •   L.S. INTERIORS WORKSHOP ORDER SHEET`, marginX + 16, footerY);

  ctx.textAlign = 'right';
  ctx.font = '24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.fillText('Workshop Supervisor / QC Signature: ____________________________________', marginX + boxW - 16, footerY);

  return canvas;
};
export const generateLSInteriorsSheetImage = (
  results: CalculationResult[],
  options: LSInteriorsExportOptions = {},
  pageIndex: number = 0,
  pageSize: number = 14
): string | null => {
  const canvas = generateLSInteriorsSheetCanvas(results, options, pageIndex, pageSize);
  if (!canvas) return null;
  return canvas.toDataURL('image/png');
};

/**
 * Exports complete L.S. INTERIORS Workshop Order Sheet as TRUE VECTOR PDF
 * Infinite resolution: Lines and fonts rendered natively in vector paths for razor-sharp physical printouts
 */
export const exportLSInteriorsToPDF = (
  results: CalculationResult[],
  options: LSInteriorsExportOptions = {}
): void => {
  if (!results || results.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const effectiveOptions: LSInteriorsExportOptions = {
    ...options,
    includeInterlockColumn: options.includeInterlockColumn ?? hasSlidingInResults(results),
    includeMullionColumn: options.includeMullionColumn ?? hasDoubleWindowInResults(results),
    mullionDeductionMM: options.mullionDeductionMM ?? 6
  };

  const pageSize = 14;
  const flattened = prepareLSRows(results, effectiveOptions);
  const totalPages = Math.max(1, Math.ceil(flattened.length / pageSize));

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) {
      doc.addPage();
    }
    const pageRows = flattened.slice(p * pageSize, (p + 1) * pageSize);
    renderLSInteriorsVectorPage(doc, pageRows, effectiveOptions, p, totalPages);
  }

  const identifier = options.customerName?.trim() || options.customerPhone?.trim() || '';
  const custClean = identifier ? `${cleanText(identifier).replace(/[^a-zA-Z0-9]/g, '_')}_` : '';
  const dateClean = cleanText(options.date || new Date().toISOString().slice(0, 10)).replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `LS_Interiors_Order_Sheet_${custClean}${dateClean}.pdf`;
  doc.save(filename);
};

/**
 * Glass-specific flattened row structure for the dedicated Glass Order Sheet
 */
export interface LSGlassFlattenedRow {
  siNo: string;
  windowLabel: string;
  modelName: string;
  siteHeight: string;
  siteWidth: string;
  glassCutMM: string; // e.g. "1430 H × 579 W"
  glassPcs: string;    // e.g. "2"
  sqFtPerWindow: string; // e.g. "8.90 sq.ft"
  glassType: string;
  hasGlass: boolean;
  rawSqFt: number;
  rawPcs: number;
}

/**
 * Prepares dedicated glass cutting rows from CalculationResults
 */
export const prepareLSGlassRows = (
  results: CalculationResult[],
  _options: LSInteriorsExportOptions = {}
): LSGlassFlattenedRow[] => {
  const variantLabels = computeWindowVariantLabels(results);
  const rows: LSGlassFlattenedRow[] = [];

  results.forEach((r, idx) => {
    const variant = variantLabels[idx] || {
      letter: '',
      siNo: String(idx + 1),
      windowLabel: `W${idx + 1}`
    };

    const siteH = r.input.unit === 'cm'
      ? `${r.input.heightCm ?? Number((r.input.heightInch * 2.54).toFixed(1))} cm`
      : r.input.unit === 'mm'
        ? `${r.input.heightMM ?? Math.round(r.input.heightInch * 25.4)} mm`
        : formatInchWithFraction(r.input.heightInch);

    const siteW = r.input.unit === 'cm'
      ? `${r.input.widthCm ?? Number((r.input.widthInch * 2.54).toFixed(1))} cm`
      : r.input.unit === 'mm'
        ? `${r.input.widthMM ?? Math.round(r.input.widthInch * 25.4)} mm`
        : formatInchWithFraction(r.input.widthInch);

    const hasGlass = r.input.windowType !== 'ventilator' && Boolean(r.mirror && r.mirror.count > 0);
    const qty = r.input.quantity && r.input.quantity > 0 ? r.input.quantity : 1;
    const pcs = hasGlass ? r.mirror.count * qty : 0;
    const sqFt = hasGlass ? (r.mirror.sqFeet * qty) : 0;

    const glassCut = hasGlass ? `${r.mirror.heightMM} H × ${r.mirror.widthMM} W` : '-';
    const glassPcsStr = hasGlass ? String(pcs) : '-';
    const sqFtStr = hasGlass ? `${sqFt.toFixed(2)} sq.ft` : '-';
    const modelShortForm = getLSModelShortForm(r);

    rows.push({
      siNo: variant.siNo,
      windowLabel: variant.windowLabel,
      modelName: modelShortForm,
      siteHeight: siteH,
      siteWidth: siteW,
      glassCutMM: glassCut,
      glassPcs: glassPcsStr,
      sqFtPerWindow: sqFtStr,
      glassType: r.mirror?.glassType || '',
      hasGlass,
      rawSqFt: sqFt,
      rawPcs: pcs
    });
  });

  return rows;
};

/**
 * Draws a dedicated Vector Glass Cutting Order page in jsPDF (A4 portrait)
 */
export const renderGlassOrderVectorPage = (
  doc: jsPDF,
  pageRows: LSGlassFlattenedRow[],
  options: LSInteriorsExportOptions = {},
  pageIndex: number = 0,
  totalPages: number = 1,
  allRows: LSGlassFlattenedRow[] = []
): void => {
  const inkDark: [number, number, number] = [15, 41, 82]; // #0f2952 (deep navy)
  const inkGrid: [number, number, number] = [30, 58, 138]; // #1e3a8a

  const marginX = 7;
  const marginTop = 7;
  const boxW = 196; // Exact total table width in mm (A4 210mm - 14mm margins)
  const headerH = 14;
  const tableHeaderH = 9.8;
  const rowH = 18.35;
  const numRows = 14;
  const totalBoxH = headerH + tableHeaderH + numRows * rowH; // 280.7 mm

  // 1. Outer Border Box (Vector Rectangle) - Crisp 0.55mm Frame
  doc.setDrawColor(...inkDark);
  doc.setLineWidth(0.55);
  doc.rect(marginX, marginTop, boxW, totalBoxH);

  // 2. Header Bottom Divider Line
  const headerBottomY = marginTop + headerH;
  doc.setLineWidth(0.42);
  doc.line(marginX, headerBottomY, marginX + boxW, headerBottomY);

  // 3. Header Text
  const customerName = options.customerName?.trim() || '';
  const customerPhone = options.customerPhone?.trim() || '';
  const dateStr = options.date?.trim() || new Date().toLocaleDateString('en-GB');

  // Total summary across all rows
  const fullList = allRows.length > 0 ? allRows : pageRows;
  const grandTotalPcs = fullList.reduce((sum, r) => sum + r.rawPcs, 0);
  const grandTotalSqFt = fullList.reduce((sum, r) => sum + r.rawSqFt, 0);

  // Customer Name (Left - Top Line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...inkDark);
  doc.text('Customer Name :', marginX + 3, marginTop + 5.5, { baseline: 'middle' });

  if (customerName) {
    let custSize = 10.5;
    doc.setFontSize(custSize);
    doc.setTextColor(29, 78, 216); // blue-700
    const custClean = cleanText(customerName);
    while (doc.getTextWidth(custClean) > 28 && custSize > 6.0) {
      custSize -= 0.4;
      doc.setFontSize(custSize);
    }
    doc.text(custClean, marginX + 36, marginTop + 5.5, { baseline: 'middle' });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('.....................................', marginX + 36, marginTop + 5.5, { baseline: 'middle' });
  }

  // Customer Phone (Left - Bottom Line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...inkDark);
  doc.text('Customer Phone:', marginX + 3, marginTop + 10.8, { baseline: 'middle' });

  if (customerPhone) {
    let phoneSize = 10.5;
    doc.setFontSize(phoneSize);
    doc.setTextColor(29, 78, 216); // blue-700
    const phoneClean = cleanText(customerPhone);
    while (doc.getTextWidth(phoneClean) > 28 && phoneSize > 6.0) {
      phoneSize -= 0.4;
      doc.setFontSize(phoneSize);
    }
    doc.text(phoneClean, marginX + 36, marginTop + 10.8, { baseline: 'middle' });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('.....................................', marginX + 36, marginTop + 10.8, { baseline: 'middle' });
  }

  // L.S.INTERIORS Branding (Center Top)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...inkDark);
  doc.text('L.S.INTERIORS', 105, marginTop + 5.0, { align: 'center', baseline: 'middle' });

  // Dedicated Sheet Subtitle (Center Bottom)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(2, 132, 199); // Sky blue #0284c7
  doc.text('GLASS CUTTING ORDER SHEET', 105, marginTop + 10.8, { align: 'center', baseline: 'middle' });

  // Date & Totals (Right)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.0);
  doc.setTextColor(...inkDark);
  doc.text(`Date :  ${cleanText(dateStr)} (Pg ${pageIndex + 1}/${totalPages})`, marginX + boxW - 3, marginTop + 5.5, { align: 'right', baseline: 'middle' });

  doc.setFontSize(8.5);
  doc.setTextColor(29, 78, 216);
  doc.text(`Total: ${grandTotalPcs} Pcs | ${grandTotalSqFt.toFixed(1)} Sq.Ft`, marginX + boxW - 3, marginTop + 10.8, { align: 'right', baseline: 'middle' });

  // 4. Columns & Widths (Sum = 196 mm)
  interface GlassColumnDef {
    id: string;
    header: string;
    subHeader: string;
    width: number;
    colorPdf: [number, number, number];
  }

  const cols: GlassColumnDef[] = [
    { id: 'sino', header: 'Si.No.', subHeader: 'No.', width: 14, colorPdf: LS_COLOR_MAP.sino.pdf },
    { id: 'window', header: 'Win No.', subHeader: 'Label', width: 16, colorPdf: LS_COLOR_MAP.sino.pdf },
    { id: 'model', header: 'Window Model', subHeader: 'Type', width: 36, colorPdf: LS_COLOR_MAP.model.pdf },
    { id: 'siteSize', header: 'Site Size', subHeader: 'H × W', width: 28, colorPdf: LS_COLOR_MAP.height.pdf },
    { id: 'glassCut', header: 'Glass Cut mm', subHeader: 'Height × Width', width: 42, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
    { id: 'glassPcs', header: 'No. of Pcs', subHeader: 'Quantity', width: 16, colorPdf: LS_COLOR_MAP.glassPcs.pdf },
    { id: 'sqFt', header: 'Total Sq.Ft', subHeader: 'Area', width: 20, colorPdf: LS_COLOR_MAP.mirrorCut.pdf },
    { id: 'glassType', header: 'Glass Type / Spec', subHeader: 'Client Fill', width: 24, colorPdf: LS_COLOR_MAP.glassType.pdf }
  ];

  const colX: number[] = [];
  let curX = marginX;
  for (const c of cols) {
    colX.push(curX);
    curX += c.width;
  }

  // 5. Table Header Block
  const tableHeaderTopY = headerBottomY;
  const tableHeaderBottomY = tableHeaderTopY + tableHeaderH;
  const subHeaderDividerY = tableHeaderTopY + 5.2;

  // Background Fill for Header
  doc.setFillColor(30, 58, 138); // Dark Navy Blue #1e3a8a
  doc.rect(marginX, tableHeaderTopY, boxW, tableHeaderH, 'F');

  // Subheader divider horizontal line
  doc.setDrawColor(...inkGrid);
  doc.setLineWidth(0.3);
  doc.line(marginX, subHeaderDividerY, marginX + boxW, subHeaderDividerY);

  // Table Header Bottom line
  doc.setLineWidth(0.42);
  doc.line(marginX, tableHeaderBottomY, marginX + boxW, tableHeaderBottomY);

  // Header and Subheader text
  cols.forEach((col, c) => {
    const colCenterX = colX[c] + col.width / 2;

    // Header Text (Top half)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    doc.text(col.header, colCenterX, tableHeaderTopY + 3.2, { align: 'center', baseline: 'middle' });

    // Subheader Text (Bottom half)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(191, 219, 254); // Light blue tint
    doc.text(col.subHeader, colCenterX, subHeaderDividerY + 2.4, { align: 'center', baseline: 'middle' });
  });

  const cellTextColorPdf: [number, number, number] = [15, 23, 42];

  const drawCellText = (
    text: string,
    centerX: number,
    centerY: number,
    baseFontSize: number,
    maxWidth: number,
    color: [number, number, number],
    align: 'center' | 'left' = 'center',
    leftX?: number,
    isBold: boolean = false
  ) => {
    if (!text || text === '') return;
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    let currentSize = baseFontSize;
    doc.setFontSize(currentSize);
    let textW = doc.getTextWidth(text);
    if (textW > maxWidth && maxWidth > 0) {
      currentSize = Math.max(3.2, currentSize * (maxWidth / textW));
      doc.setFontSize(currentSize);
      textW = doc.getTextWidth(text);
      while (textW > maxWidth && currentSize > 2.8) {
        currentSize -= 0.15;
        doc.setFontSize(currentSize);
        textW = doc.getTextWidth(text);
      }
    }
    doc.setTextColor(...color);
    if (align === 'center') {
      doc.text(text, centerX, centerY, { align: 'center', baseline: 'middle' });
    } else {
      doc.text(text, leftX ?? (centerX - maxWidth / 2), centerY, { align: 'left', baseline: 'middle' });
    }
  };

  // 6. Data Rows (14 Rows)
  for (let r = 0; r < numRows; r++) {
    const rowTopY = tableHeaderBottomY + r * rowH;
    const rowBottomY = rowTopY + rowH;
    const centerY = rowTopY + rowH / 2;
    const row = pageRows[r];

    if (row) {
      const bg = getLSModelBgColor(row.modelName, options.customModelColors);
      doc.setFillColor(bg.pdf[0], bg.pdf[1], bg.pdf[2]);
      doc.rect(marginX, rowTopY, boxW, rowH, 'F');
    }

    // Horizontal Row Divider
    doc.setDrawColor(...inkGrid);
    doc.setLineWidth(r === numRows - 1 ? 0.42 : 0.22);
    doc.line(marginX, rowBottomY, marginX + boxW, rowBottomY);

    if (row) {
      cols.forEach((col, c) => {
        const colStartX = colX[c];
        const colW = col.width;
        const centerX = colStartX + colW / 2;
        const availableW = colW - 2;

        switch (col.id) {
          case 'sino':
            drawCellText(cleanText(row.siNo), centerX, centerY, 13.5, availableW, cellTextColorPdf, 'center', undefined, true);
            break;
          case 'window':
            drawCellText(cleanText(row.windowLabel), centerX, centerY, 13.5, availableW, [29, 78, 216], 'center', undefined, true);
            break;
          case 'model':
            if (row.modelName) {
              const isDoor = row.modelName.includes('DOOR');
              const modelColor: [number, number, number] = isDoor ? [2, 132, 199] : cellTextColorPdf;
              if (row.modelName.includes('OP/DOOR') && (row.modelName.includes('WITH BOTTOM') || row.modelName.includes('WITHOUT BOTTOM'))) {
                const subText = row.modelName.includes('WITHOUT') ? 'WITHOUT BOTTOM' : 'WITH BOTTOM';
                drawCellText('[OP/DOOR]', centerX, centerY - 3.2, 11.5, availableW, modelColor, 'center', undefined, true);
                drawCellText(subText, centerX, centerY + 3.4, 9.0, availableW, [15, 23, 42], 'center', undefined, true);
              } else {
                drawCellText(cleanText(row.modelName), centerX, centerY, 12.0, availableW, modelColor, 'center', undefined, true);
              }
            }
            break;
          case 'siteSize':
            drawCellText(`${cleanText(row.siteHeight)} × ${cleanText(row.siteWidth)}`, centerX, centerY, 12.5, availableW, cellTextColorPdf, 'center', undefined, true);
            break;
          case 'glassCut':
            if (row.hasGlass) {
              drawCellText(formatCellCutText(row.glassCutMM), centerX, centerY, 13.5, availableW, cellTextColorPdf, 'center', undefined, true);
            } else {
              drawCellText('-', centerX, centerY, 13.0, availableW, [148, 163, 184], 'center', undefined, true);
            }
            break;
          case 'glassPcs':
            if (row.hasGlass) {
              drawCellText(cleanText(row.glassPcs), centerX, centerY, 13.5, availableW, [29, 78, 216], 'center', undefined, true);
            } else {
              drawCellText('-', centerX, centerY, 13.0, availableW, [148, 163, 184], 'center', undefined, true);
            }
            break;
          case 'sqFt':
            if (row.hasGlass) {
              drawCellText(cleanText(row.sqFtPerWindow), centerX, centerY, 12.5, availableW, cellTextColorPdf, 'center', undefined, true);
            } else {
              drawCellText('-', centerX, centerY, 12.0, availableW, [148, 163, 184], 'center', undefined, true);
            }
            break;
          case 'glassType':
            if (row.glassType) {
              drawCellText(cleanText(row.glassType), centerX, centerY, 11.5, availableW, cellTextColorPdf, 'center', undefined, true);
            }
            break;
        }
      });
    }
  }

  // 7. Vertical Column Divider Lines
  doc.setDrawColor(...inkGrid);
  doc.setLineWidth(0.3);
  for (let c = 1; c < cols.length; c++) {
    doc.line(colX[c], tableHeaderTopY, colX[c], totalBoxH + marginTop);
  }

  // 8. Bottom Page Footer Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...inkDark);
  const footerY = totalBoxH + marginTop + 4.2;
  doc.text(`Page ${pageIndex + 1} of ${totalPages}   •   TOTAL GLASS PIECES: ${grandTotalPcs} NOS   •   TOTAL AREA: ${grandTotalSqFt.toFixed(2)} SQ.FT`, marginX + 3, footerY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.0);
  doc.setTextColor(100, 116, 139);
  doc.text(`Glass Factory / Supplier Signature: ____________________________________`, marginX + boxW - 3, footerY, { align: 'right' });
};

/**
 * Exports complete Glass Cutting Order Sheet as TRUE VECTOR PDF
 */
export const exportGlassOrderToPDF = (
  results: CalculationResult[],
  options: LSInteriorsExportOptions = {}
): void => {
  if (!results || results.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const pageSize = 14;
  const glassRows = prepareLSGlassRows(results, options);
  const totalPages = Math.max(1, Math.ceil(glassRows.length / pageSize));

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) {
      doc.addPage();
    }
    const pageRows = glassRows.slice(p * pageSize, (p + 1) * pageSize);
    renderGlassOrderVectorPage(doc, pageRows, options, p, totalPages, glassRows);
  }

  const identifier = options.customerName?.trim() || options.customerPhone?.trim() || '';
  const custClean = identifier ? `${cleanText(identifier).replace(/[^a-zA-Z0-9]/g, '_')}_` : '';
  const dateClean = cleanText(options.date || new Date().toISOString().slice(0, 10)).replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `LS_Interiors_Glass_Order_${custClean}${dateClean}.pdf`;
  doc.save(filename);
};

/**
 * Generates an Ultra-High-Resolution Canvas for the Glass Cutting Order Sheet (300 DPI A4)
 */
export const generateGlassOrderSheetCanvas = (
  results: CalculationResult[],
  options: LSInteriorsExportOptions = {},
  pageIndex: number = 0,
  pageSize: number = 14
): HTMLCanvasElement | null => {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 2480;
  canvas.height = 3508;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Render white background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const inkDark = '#0f2952';
  const inkGrid = '#1e3a8a';
  const cellTextColorCanvas = '#0f172a';

  const marginX = 84;
  const marginTop = 76;
  const boxW = 2312;
  const headerH = 158;
  const tableHeaderH = 110;
  const rowH = 215;
  const numRows = 14;
  const totalBoxH = headerH + tableHeaderH + numRows * rowH;

  // Outer border box
  ctx.strokeStyle = inkDark;
  ctx.lineWidth = 6;
  ctx.strokeRect(marginX, marginTop, boxW, totalBoxH);

  // Header bottom divider
  const headerBottomY = marginTop + headerH;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(marginX, headerBottomY);
  ctx.lineTo(marginX + boxW, headerBottomY);
  ctx.stroke();

  // Header text
  const customerName = options.customerName?.trim() || '';
  const customerPhone = options.customerPhone?.trim() || '';
  const dateStr = options.date?.trim() || new Date().toLocaleDateString('en-GB');

  const glassRows = prepareLSGlassRows(results, options);
  const grandTotalPcs = glassRows.reduce((sum, r) => sum + r.rawPcs, 0);
  const grandTotalSqFt = glassRows.reduce((sum, r) => sum + r.rawSqFt, 0);
  const totalPages = Math.max(1, Math.ceil(glassRows.length / pageSize));

  // Customer Name (Left - Top Line)
  ctx.font = 'bold 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Customer Name :', marginX + 36, marginTop + 64);

  if (customerName) {
    ctx.font = 'bold 32px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#1d4ed8';
    ctx.fillText(cleanText(customerName), marginX + 340, marginTop + 64);
  } else {
    ctx.font = 'normal 28px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('......................................................', marginX + 340, marginTop + 64);
  }

  // Customer Phone (Left - Bottom Line)
  ctx.font = 'bold 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Customer Phone:', marginX + 36, marginTop + 124);

  if (customerPhone) {
    ctx.font = 'bold 32px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#1d4ed8';
    ctx.fillText(cleanText(customerPhone), marginX + 340, marginTop + 124);
  } else {
    ctx.font = 'normal 28px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('......................................................', marginX + 340, marginTop + 124);
  }

  // L.S.INTERIORS Branding (Center)
  ctx.font = 'bold 54px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'center';
  ctx.fillText('L.S.INTERIORS', 1240, marginTop + 60);

  // Subtitle
  ctx.font = 'bold 26px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = '#0284c7';
  ctx.fillText('GLASS CUTTING ORDER SHEET', 1240, marginTop + 124);

  // Date & Totals (Right)
  ctx.font = 'bold 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'right';
  ctx.fillText(`Date :  ${cleanText(dateStr)} (Pg ${pageIndex + 1}/${totalPages})`, marginX + boxW - 36, marginTop + 64);

  ctx.font = 'bold 24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = '#1d4ed8';
  ctx.fillText(`Total: ${grandTotalPcs} Pcs | ${grandTotalSqFt.toFixed(1)} Sq.Ft`, marginX + boxW - 36, marginTop + 124);

  const scale = boxW / 196;
  const cols = [
    { id: 'sino', header: 'Si.No.', subHeader: 'No.', width: Math.round(14 * scale) },
    { id: 'window', header: 'Win No.', subHeader: 'Label', width: Math.round(16 * scale) },
    { id: 'model', header: 'Window Model', subHeader: 'Type', width: Math.round(36 * scale) },
    { id: 'siteSize', header: 'Site Size', subHeader: 'H × W', width: Math.round(28 * scale) },
    { id: 'glassCut', header: 'Glass Cut mm', subHeader: 'Height × Width', width: Math.round(42 * scale) },
    { id: 'glassPcs', header: 'No. of Pcs', subHeader: 'Quantity', width: Math.round(16 * scale) },
    { id: 'sqFt', header: 'Total Sq.Ft', subHeader: 'Area', width: Math.round(20 * scale) },
    { id: 'glassType', header: 'Glass Type / Spec', subHeader: 'Client Fill', width: 0 }
  ];
  const usedW = cols.slice(0, 7).reduce((sum, c) => sum + c.width, 0);
  cols[7].width = boxW - usedW;

  const colX: number[] = [];
  let curColX = marginX;
  for (const c of cols) {
    colX.push(curColX);
    curColX += c.width;
  }

  // Table Header
  const tableHeaderTopY = headerBottomY;
  const tableHeaderBottomY = tableHeaderTopY + tableHeaderH;
  const subHeaderDividerY = tableHeaderTopY + 62;

  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(marginX, tableHeaderTopY, boxW, tableHeaderH);

  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(marginX, subHeaderDividerY);
  ctx.lineTo(marginX + boxW, subHeaderDividerY);
  ctx.stroke();

  ctx.strokeStyle = inkDark;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(marginX, tableHeaderBottomY);
  ctx.lineTo(marginX + boxW, tableHeaderBottomY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  cols.forEach((col, c) => {
    const colCenterX = colX[c] + col.width / 2;

    ctx.font = 'bold 24px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(col.header, colCenterX, tableHeaderTopY + 32);

    ctx.font = 'bold 20px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#bfdbfe';
    ctx.fillText(col.subHeader, colCenterX, subHeaderDividerY + 28);
  });

  const startIdx = pageIndex * pageSize;
  const pageRows = glassRows.slice(startIdx, startIdx + pageSize);

  const drawCanvasCellText = (
    text: string,
    centerX: number,
    centerY: number,
    baseFontSize: number,
    maxWidth: number,
    color: string,
    align: 'center' | 'left' = 'center',
    leftX?: number,
    isBold: boolean = false
  ) => {
    if (!text || text === '') return;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    let size = baseFontSize;
    ctx.font = `${isBold ? 'bold ' : ''}${size}px "Plus Jakarta Sans", Arial, sans-serif`;
    let textW = ctx.measureText(text).width;
    while (textW > maxWidth && size > 11) {
      size -= 1;
      ctx.font = `${isBold ? 'bold ' : ''}${size}px "Plus Jakarta Sans", Arial, sans-serif`;
      textW = ctx.measureText(text).width;
    }
    ctx.fillText(text, align === 'center' ? centerX : (leftX ?? centerX - maxWidth / 2), centerY);
  };

  for (let r = 0; r < numRows; r++) {
    const rowTopY = tableHeaderBottomY + r * rowH;
    const rowBottomY = rowTopY + rowH;
    const centerY = rowTopY + rowH / 2;
    const row = pageRows[r];

    if (row) {
      const bg = getLSModelBgColor(row.modelName, options.customModelColors);
      ctx.fillStyle = bg.canvas;
      ctx.fillRect(marginX, rowTopY, boxW, rowH);
    }

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, rowBottomY);
    ctx.lineTo(marginX + boxW, rowBottomY);
    ctx.stroke();

    if (row) {
      cols.forEach((col, c) => {
        const colStartX = colX[c];
        const colW = col.width;
        const centerX = colStartX + colW / 2;
        const availableW = colW - 20;

        switch (col.id) {
          case 'sino':
            drawCanvasCellText(cleanText(row.siNo), centerX, centerY, 44, availableW, cellTextColorCanvas, 'center', undefined, true);
            break;
          case 'window':
            drawCanvasCellText(cleanText(row.windowLabel), centerX, centerY, 44, availableW, '#1d4ed8', 'center', undefined, true);
            break;
          case 'model':
            if (row.modelName) {
              const isDoor = row.modelName.includes('DOOR');
              const modelColor = isDoor ? '#0284c7' : cellTextColorCanvas;
              if (row.modelName.includes('OP/DOOR') && (row.modelName.includes('WITH BOTTOM') || row.modelName.includes('WITHOUT BOTTOM'))) {
                const subText = row.modelName.includes('WITHOUT') ? 'WITHOUT BOTTOM' : 'WITH BOTTOM';
                drawCanvasCellText('[OP/DOOR]', centerX, centerY - 20, 34, availableW, modelColor, 'center', undefined, true);
                drawCanvasCellText(subText, centerX, centerY + 22, 24, availableW, '#0f172a', 'center', undefined, true);
              } else {
                drawCanvasCellText(cleanText(row.modelName), centerX, centerY, 38, availableW, modelColor, 'center', undefined, true);
              }
            }
            break;
          case 'siteSize':
            drawCanvasCellText(`${cleanText(row.siteHeight)} × ${cleanText(row.siteWidth)}`, centerX, centerY, 40, availableW, cellTextColorCanvas, 'center', undefined, true);
            break;
          case 'glassCut':
            if (row.hasGlass) {
              drawCanvasCellText(formatCellCutText(row.glassCutMM), centerX, centerY, 44, availableW, cellTextColorCanvas, 'center', undefined, true);
            } else {
              drawCanvasCellText('-', centerX, centerY, 40, availableW, '#94a3b8', 'center', undefined, true);
            }
            break;
          case 'glassPcs':
            if (row.hasGlass) {
              drawCanvasCellText(cleanText(row.glassPcs), centerX, centerY, 44, availableW, '#1d4ed8', 'center', undefined, true);
            } else {
              drawCanvasCellText('-', centerX, centerY, 40, availableW, '#94a3b8', 'center', undefined, true);
            }
            break;
          case 'sqFt':
            if (row.hasGlass) {
              drawCanvasCellText(cleanText(row.sqFtPerWindow), centerX, centerY, 40, availableW, cellTextColorCanvas, 'center', undefined, true);
            } else {
              drawCanvasCellText('-', centerX, centerY, 38, availableW, '#94a3b8', 'center', undefined, true);
            }
            break;
          case 'glassType':
            if (row.glassType) {
              drawCanvasCellText(cleanText(row.glassType), centerX, centerY, 36, availableW, cellTextColorCanvas, 'center', undefined, true);
            }
            break;
        }
      });
    }
  }

  // Column vertical divider lines
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.5;
  for (let c = 1; c < cols.length; c++) {
    ctx.beginPath();
    ctx.moveTo(colX[c], tableHeaderTopY);
    ctx.lineTo(colX[c], totalBoxH + marginTop);
    ctx.stroke();
  }

  // Bottom footer text
  ctx.font = 'bold 26px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = inkDark;
  ctx.textAlign = 'left';
  const footerY = totalBoxH + marginTop + 44;
  ctx.fillText(`Page ${pageIndex + 1} of ${totalPages}   •   TOTAL GLASS PIECES: ${grandTotalPcs} NOS   •   TOTAL AREA: ${grandTotalSqFt.toFixed(2)} SQ.FT`, marginX + 16, footerY);

  ctx.font = 'normal 24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'right';
  ctx.fillText('Glass Factory / Supplier Signature: ____________________________________', marginX + boxW - 16, footerY);

  return canvas;
};

