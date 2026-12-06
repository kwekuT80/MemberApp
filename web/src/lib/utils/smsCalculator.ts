/**
 * GSM-7 & UCS-2 SMS Segment, Encoding, and Cost Calculator
 * Accurately models telecommunications carrier segmentation rules:
 * - GSM-7 Standard: 160 septets for single SMS, 153 septets per part for multipart SMS.
 *   Extended GSM-7 chars (^ { } \ [ ~ ] | €) consume 2 septets each.
 * - UCS-2 Unicode: Triggered by emojis or non-GSM characters (e.g. smart quotes, em-dash).
 *   Drops limits to 70 chars for 1 part, 67 chars per part for multipart.
 */

export type SmsEncoding = 'GSM-7' | 'UCS-2';

export interface SmsAnalysisResult {
  encoding: SmsEncoding;
  charCount: number; // Septets (GSM-7) or UTF-16 code units (UCS-2)
  rawLength: number;
  segments: number;
  singleLimit: number;
  multiLimit: number;
  currentSegmentCapacity: number;
  charsRemainingInSegment: number;
  offendingChars: string[];
  isMultipart: boolean;
}

// Standard GSM 03.38 7-bit basic character set (exact characters)
const GSM7_BASIC_CHARS = new Set([
  '@', '£', '$', '¥', 'è', 'é', 'ù', 'ì', 'ò', 'Ç', '\n', 'Ø', 'ø', '\r', 'Å', 'å',
  'Δ', '_', 'Φ', 'Γ', 'Λ', 'Ω', 'Π', 'Ψ', 'Σ', 'Θ', 'Ξ', 'Æ', 'æ', 'ß', 'É',
  ' ', '!', '"', '#', '¤', '%', '&', "'", '(', ')', '*', '+', ',', '-', '.', '/',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':', ';', '<', '=', '>', '?',
  '¡', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O',
  'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'Ä', 'Ö', 'Ñ', 'Ü', '§',
  '¿', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o',
  'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', 'ä', 'ö', 'ñ', 'ü', 'à',
]);

// GSM 03.38 extension table (each counts as 2 septets because of ESC prefix)
const GSM7_EXTENDED_CHARS = new Set([
  '\f', '^', '{', '}', '\\', '[', '~', ']', '|', '€',
]);

export const DEFAULT_SMS_SEGMENT_COST_GHS = 0.035;

/**
 * Analyzes SMS message text for encoding (GSM-7 vs UCS-2), exact septet/unit count,
 * segment count, and any characters forcing UCS-2 Unicode downgrade.
 */
export function analyzeSmsText(text: string): SmsAnalysisResult {
  const safeText = text || '';
  const offendingSet = new Set<string>();
  let gsm7Septets = 0;
  let isUcs2 = false;

  // Iterate over Unicode code points (Array.from handles surrogate pairs properly)
  for (const ch of Array.from(safeText)) {
    if (GSM7_BASIC_CHARS.has(ch)) {
      gsm7Septets += 1;
    } else if (GSM7_EXTENDED_CHARS.has(ch)) {
      gsm7Septets += 2;
    } else {
      isUcs2 = true;
      offendingSet.add(ch);
    }
  }

  const encoding: SmsEncoding = isUcs2 ? 'UCS-2' : 'GSM-7';
  const charCount = isUcs2 ? safeText.length : gsm7Septets;
  const singleLimit = isUcs2 ? 70 : 160;
  const multiLimit = isUcs2 ? 67 : 153;

  let segments = 1;
  let currentSegmentCapacity = singleLimit;
  let charsRemainingInSegment = singleLimit - charCount;

  if (charCount === 0) {
    segments = 0;
    currentSegmentCapacity = singleLimit;
    charsRemainingInSegment = singleLimit;
  } else if (charCount <= singleLimit) {
    segments = 1;
    currentSegmentCapacity = singleLimit;
    charsRemainingInSegment = singleLimit - charCount;
  } else {
    segments = Math.ceil(charCount / multiLimit);
    currentSegmentCapacity = segments * multiLimit;
    charsRemainingInSegment = currentSegmentCapacity - charCount;
  }

  return {
    encoding,
    charCount,
    rawLength: safeText.length,
    segments,
    singleLimit,
    multiLimit,
    currentSegmentCapacity,
    charsRemainingInSegment,
    offendingChars: Array.from(offendingSet),
    isMultipart: segments > 1,
  };
}

/**
 * Replaces common Word/WhatsApp Unicode characters (smart quotes, em-dashes, ellipses,
 * cedi sign, bullets) with GSM-7 safe equivalents and removes emojis to maximize
 * single-segment capacity (160 chars instead of 70).
 */
export function normalizeSmsToGsm7(text: string): string {
  if (!text) return '';
  let out = text
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u20B5/g, 'GHS ')
    .replace(/[\u2022\u25CF\u25E6]/g, '*')
    .replace(/\u00A0/g, ' ');

  // Remove any remaining characters not in GSM-7 basic or extended tables
  const cleaned: string[] = [];
  for (const ch of Array.from(out)) {
    if (GSM7_BASIC_CHARS.has(ch) || GSM7_EXTENDED_CHARS.has(ch)) {
      cleaned.push(ch);
    }
  }
  return cleaned.join('').replace(/ {2,}/g, ' ').trim();
}

export interface BroadcastSmsMetrics {
  analysis: SmsAnalysisResult;
  recipientCount: number;
  totalSegments: number;
  costPerSegmentGhs: number;
  estimatedCostGhs: number;
  estimatedDurationMinutes: number;
}

export function estimateSmsBroadcastMetrics({
  text,
  recipientCount,
  costPerSegmentGhs = DEFAULT_SMS_SEGMENT_COST_GHS,
  pacingSeconds = 30,
}: {
  text: string;
  recipientCount: number;
  costPerSegmentGhs?: number;
  pacingSeconds?: number;
}): BroadcastSmsMetrics {
  const analysis = analyzeSmsText(text);
  const count = Math.max(0, recipientCount);
  const effectiveSegments = Math.max(1, analysis.segments);
  const totalSegments = count * (text.trim().length > 0 ? effectiveSegments : 0);
  const estimatedCostGhs = Number((totalSegments * costPerSegmentGhs).toFixed(2));
  const estimatedDurationMinutes = count > 0 ? Math.max(1, Math.ceil((count * pacingSeconds) / 60)) : 0;

  return {
    analysis,
    recipientCount: count,
    totalSegments,
    costPerSegmentGhs,
    estimatedCostGhs,
    estimatedDurationMinutes,
  };
}
