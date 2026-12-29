export type SampleAppIconKey =
  | 'kierKeeper'
  | 'macrodataRefiner'
  | 'wafflePlanner'
  | 'compunctionStudio'
  | 'perpetuityGuide'
  | 'defiantJazzDetector'
  | 'eggBarScheduler'
  | 'breakRoomRecorder'
  | 'wellnessMemoryViewer'
  | 'goatLedger'
  | 'overtimeConsole'
  | 'lumonHandbook'
  | 'eaganBingo'
  | 'coldHarborTracker'
  | 'opticsCatalog'
  | 'severedMail'
  | 'melonBarInventory'
  | 'securityDesk';

type GraphLargeIcon = {
  type: 'image/png';
  value: string;
};

type IconSpec = {
  accent: string;
  appName: string;
  background: string;
  glyph: string;
  sourceUrl: string;
};

const appSpecs = {
  kierKeeper: spec('Kier Keeper', 'KK', '#091521', '#2de2ff'),
  macrodataRefiner: spec('Macrodata Refiner', 'MR', '#111827', '#7cf7c6'),
  wafflePlanner: spec('Waffle Party Planner', 'WP', '#201622', '#ffcc66'),
  compunctionStudio: spec('Compunction Statement Studio', 'CS', '#171427', '#ff6bcb'),
  perpetuityGuide: spec('Perpetuity Wing Guide', 'PW', '#101a24', '#b8f7ff'),
  defiantJazzDetector: spec('Defiant Jazz Detector', 'DJ', '#0d192e', '#7aa7ff'),
  eggBarScheduler: spec('Egg Bar Scheduler', 'EB', '#1d1a12', '#ffd166'),
  breakRoomRecorder: spec('Break Room Recorder', 'BR', '#21131a', '#ff6f91'),
  wellnessMemoryViewer: spec('Wellness Memory Viewer', 'WV', '#102019', '#91f5ad'),
  goatLedger: spec('Goat Ledger', 'GL', '#132018', '#c4f06d'),
  overtimeConsole: spec('Overtime Contingency Console', 'OC', '#101628', '#00d4ff'),
  lumonHandbook: spec('Lumon Handbook', 'LH', '#142033', '#d7e3ff'),
  eaganBingo: spec('Eagan Bingo', 'EB', '#21172a', '#b58cff'),
  coldHarborTracker: spec('Cold Harbor Tracker', 'CH', '#0b1f2a', '#69e7ff'),
  opticsCatalog: spec('Optics Design Catalog', 'OD', '#101f1f', '#55efc4'),
  severedMail: spec('Severed Mail', 'SM', '#121827', '#8fd3ff'),
  melonBarInventory: spec('Melon Bar Inventory', 'MB', '#182013', '#b6ff7a'),
  securityDesk: spec('Security Desk Console', 'SD', '#1c1722', '#ff9fb2'),
} as const satisfies Record<SampleAppIconKey, IconSpec>;

export const sampleAppIconSources = Object.fromEntries(
  Object.entries(appSpecs).map(([key, value]) => [
    key,
    {
      appName: value.appName,
      artworkUrl: `generated://sample/lumon/${key}`,
      sourceUrl: value.sourceUrl,
    },
  ]),
) as Record<SampleAppIconKey, { appName: string; artworkUrl: string; sourceUrl: string }>;

export const sampleAppIcons = Object.fromEntries(
  Object.entries(appSpecs).map(([key, value]) => [
    key,
    icon(value),
  ]),
) as Record<SampleAppIconKey, GraphLargeIcon>;

function spec(appName: string, glyph: string, background: string, accent: string): IconSpec {
  return {
    accent,
    appName,
    background,
    glyph,
    sourceUrl: `https://lumon.example/apps/${slug(appName)}`,
  };
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function icon({ accent, background }: IconSpec): GraphLargeIcon {
  const bg = parseHexColor(background);
  const fg = parseHexColor(accent);
  // Minimal valid 2x2 RGBA PNG with background and accent pixels.
  const pngBytes = encodeTinyRgbaPng(2, 2, [bg, fg, fg, bg]);
  let binary = '';
  for (let i = 0; i < pngBytes.length; i += 1) {
    binary += String.fromCharCode(pngBytes[i]);
  }
  return { type: 'image/png', value: globalThis.btoa(binary) };
}

function parseHexColor(hex: string): readonly [number, number, number, number] {
  const normalized = hex.replace(/^#/, '');
  return [
    Number.parseInt(normalized.slice(0, 2), 16) || 0,
    Number.parseInt(normalized.slice(2, 4), 16) || 0,
    Number.parseInt(normalized.slice(4, 6), 16) || 0,
    255,
  ];
}

function encodeTinyRgbaPng(
  width: number,
  height: number,
  pixels: readonly (readonly [number, number, number, number])[],
): Uint8Array {
  const rawScanlines = new Uint8Array(height * (1 + width * 4));
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    rawScanlines[offset++] = 0; // filter type 0 (None)
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixels[y * width + x];
      rawScanlines[offset++] = r;
      rawScanlines[offset++] = g;
      rawScanlines[offset++] = b;
      rawScanlines[offset++] = a;
    }
  }

  // Uncompressed zlib stream (CMF=0x78, FLG=0x01, BFINAL=1 stored block + Adler-32).
  const len = rawScanlines.length;
  const nlen = (~len) & 0xffff;
  const zlib = new Uint8Array(2 + 5 + len + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  zlib[2] = 0x01;
  zlib[3] = len & 0xff;
  zlib[4] = (len >>> 8) & 0xff;
  zlib[5] = nlen & 0xff;
  zlib[6] = (nlen >>> 8) & 0xff;
  zlib.set(rawScanlines, 7);
  writeUint32BE(zlib, 7 + len, adler32(rawScanlines));

  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = pngChunk('IHDR', ihdr);
  const idatChunk = pngChunk('IDAT', zlib);
  const iendChunk = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let pos = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  writeUint32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  writeUint32BE(chunk, 8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i += 1) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
