/** Recognizes common file types from their first bytes (hex string). Client and server safe. */
export interface Sniffed {
  mime: string;
  ext: string;
  /** Raster images that are safe to show inline (never SVG or HTML). */
  image: boolean;
}

const SIGNATURES: [RegExp, Sniffed][] = [
  [/^89504e470d0a1a0a/i, { mime: 'image/png', ext: 'png', image: true }],
  [/^ffd8ff/i, { mime: 'image/jpeg', ext: 'jpg', image: true }],
  [/^474946383[79]61/i, { mime: 'image/gif', ext: 'gif', image: true }],
  [/^52494646.{8}57454250/i, { mime: 'image/webp', ext: 'webp', image: true }],
  [/^424d/i, { mime: 'image/bmp', ext: 'bmp', image: true }],
  [/^25504446/i, { mime: 'application/pdf', ext: 'pdf', image: false }],
  [/^504b0304/i, { mime: 'application/zip', ext: 'zip', image: false }],
  [/^1f8b/i, { mime: 'application/gzip', ext: 'gz', image: false }],
];
const BIN: Sniffed = { mime: 'application/octet-stream', ext: 'bin', image: false };

export function sniff(hex: string): Sniffed {
  return SIGNATURES.find(([re]) => re.test(hex))?.[1] ?? BIN;
}
