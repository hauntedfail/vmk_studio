/**
 * Browser-side UF2 container parser and VMK Toucan 2 flash configuration block
 * codec / patcher. Pure TypeScript over Uint8Array / DataView — no Node or
 * local repository APIs required.
 *
 * Binary layout mirrors `vmk-toucan2/src/vmk_uf2_config.h` (96 bytes, LE).
 */

export const UF2_BLOCK_SIZE = 512;
export const UF2_HEADER_SIZE = 32;
export const UF2_MAX_PAYLOAD_SIZE = 476;
export const UF2_MAGIC_START0 = 0x0a324655;
export const UF2_MAGIC_START1 = 0x9e5d5157;
export const UF2_MAGIC_END = 0x0ab16f30;
export const UF2_FLAG_FAMILY_ID_PRESENT = 0x00002000;

export const VMK_UF2_MAGIC_HEAD = "VMKCFG1\0";
export const VMK_UF2_MAGIC_TAIL = "1GFCKMV\0";
export const VMK_UF2_BOARD_TAG = "toucan2-xiao";
export const VMK_UF2_CONFIG_FORMAT_VERSION = 1;
export const VMK_UF2_CONFIG_SCHEMA_VERSION = 1;
export const VMK_UF2_CONFIG_BLOCK_SIZE = 96;
export const VMK_UF2_CRC_OFFSET = 84;
export const VMK_UF2_BOARD_ID_TOUCAN2_XIAO_BLE = 0x54434e32; // "TCN2"
export const VMK_UF2_FAMILY_ID_NRF52840 = 0xada52840;

export const VMK_UF2_ROLE_LEFT_CENTRAL = 1;
export const VMK_UF2_ROLE_RIGHT_PERIPHERAL = 2;

export const VMK_UF2_HDR_FLAG_PATCHED = 1 << 0;

export const VMK_UF2_FEAT_CG_TOGGLE_ENABLED = 1 << 0;
export const VMK_UF2_FEAT_DOUBLE_TAP_ENABLED = 1 << 1;
export const VMK_UF2_FEAT_DOUBLE_TAP_REQUIRE_CG = 1 << 2;
export const VMK_UF2_FEAT_ZOOM_MARKER_ENABLED = 1 << 3;
export const VMK_UF2_FEAT_DISCONNECT_GUARD_ENABLED = 1 << 4;
export const VMK_UF2_FEAT_MT_RETRO_TAP = 1 << 5;
export const VMK_UF2_FEAT_LT_RETRO_TAP = 1 << 6;
export const VMK_UF2_FEAT_WATCHDOG_ENABLED = 1 << 7;
export const VMK_UF2_FEAT_RELAY_DROP_ZERO_REL = 1 << 8;

export const VMK_UF2_RANGES = {
  htTappingTermMs: { min: 50, max: 1000 },
  htQuickTapMs: { min: -1, max: 1000 },
  htPriorIdleMs: { min: -1, max: 1000 },
  doubleTapWindowMs: { min: 50, max: 1000 },
  cgSaveDelayMs: { min: 0, max: 60000 },
  watchdogTimeoutMs: { min: 1000, max: 30000 },
  cgEndpointsMask: 0x3f,
} as const;

export type VmkUf2HalfRole = "left-central" | "right-peripheral";

export type VmkUf2HoldTapFlavor =
  | "hold-preferred"
  | "balanced"
  | "tap-preferred"
  | "tap-unless-interrupted";

export const VMK_UF2_HOLD_TAP_FLAVORS: readonly VmkUf2HoldTapFlavor[] = [
  "hold-preferred",
  "balanced",
  "tap-preferred",
  "tap-unless-interrupted",
];

export type VmkUf2GestureOsMode = "follow-cg" | "force-mac" | "force-win";

export const VMK_UF2_GESTURE_OS_MODES: readonly VmkUf2GestureOsMode[] = [
  "follow-cg",
  "force-mac",
  "force-win",
];

export const VMK_UF2_ENDPOINTS = [
  { bit: 0, label: "USB" },
  { bit: 1, label: "BLE 0" },
  { bit: 2, label: "BLE 1" },
  { bit: 3, label: "BLE 2" },
  { bit: 4, label: "BLE 3" },
  { bit: 5, label: "BLE 4" },
] as const;

export type VmkUf2ErrorCode =
  | "INVALID_UF2_FORMAT"
  | "UNSUPPORTED_FAMILY_ID"
  | "CONFIG_BLOCK_NOT_FOUND"
  | "MULTIPLE_CONFIG_BLOCKS"
  | "UNSUPPORTED_FORMAT_VERSION"
  | "UNSUPPORTED_SCHEMA_VERSION"
  | "INVALID_BLOCK_SIZE"
  | "UNSUPPORTED_BOARD"
  | "INVALID_HALF_ROLE"
  | "CRC_MISMATCH"
  | "OUT_OF_RANGE";

export class VmkUf2ConfigError extends Error {
  readonly code: VmkUf2ErrorCode;

  constructor(code: VmkUf2ErrorCode, message: string) {
    super(message);
    this.name = "VmkUf2ConfigError";
    this.code = code;
  }
}

export interface VmkUf2ConfigSettings {
  cgToggleEnabled: boolean;
  cgSaveDelayMs: number;
  cgDefaultEndpointsMask: number;
  zoomMarkerEnabled: boolean;
  gestureOsMode: VmkUf2GestureOsMode;
  doubleTapEnabled: boolean;
  doubleTapRequireCg: boolean;
  doubleTapWindowMs: number;
  disconnectGuardEnabled: boolean;
  mtFlavor: VmkUf2HoldTapFlavor;
  mtTappingTermMs: number;
  mtQuickTapMs: number;
  mtRequirePriorIdleMs: number;
  mtRetroTap: boolean;
  ltFlavor: VmkUf2HoldTapFlavor;
  ltTappingTermMs: number;
  ltQuickTapMs: number;
  ltRequirePriorIdleMs: number;
  ltRetroTap: boolean;
  watchdogEnabled: boolean;
  watchdogTimeoutMs: number;
  relayDropZeroRel: boolean;
}

export interface VmkUf2ConfigMetadata {
  formatVersion: number;
  schemaVersion: number;
  blockSize: number;
  boardId: number;
  familyId: number;
  halfRole: VmkUf2HalfRole;
  halfRoleCode: number;
  firmwareVersion: {
    major: number;
    minor: number;
    patch: number;
    label: string;
  };
  boardTag: string;
  patched: boolean;
  headerFlags: number;
  storedCrc32: number;
  computedCrc32: number;
  flashAddress: number;
  uf2BlockCount: number;
  uf2TotalBytes: number;
  flashStartAddress: number;
  flashEndAddress: number;
  spannedUf2Blocks: number[];
  fileByteOffsets: number[];
}

export interface ParsedVmkUf2Image {
  metadata: VmkUf2ConfigMetadata;
  settings: VmkUf2ConfigSettings;
  rawConfigBlock: Uint8Array;
}

export interface PatchedVmkUf2Result {
  patchedUf2: Uint8Array;
  parsed: ParsedVmkUf2Image;
  originalCrc32: number;
  patchedCrc32: number;
  changedByteCount: number;
  outsideBlockMutatedCount: number;
  changedFields: Array<keyof VmkUf2ConfigSettings>;
}

const ASCII_ENCODER = new TextEncoder();
const ASCII_DECODER = new TextDecoder("ascii");
const MAGIC_HEAD_BYTES = ASCII_ENCODER.encode(VMK_UF2_MAGIC_HEAD);
const MAGIC_TAIL_BYTES = ASCII_ENCODER.encode(VMK_UF2_MAGIC_TAIL);

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let bit = 0; bit < 8; bit++) {
      c = (c & 1) !== 0 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

const CRC32_TABLE = buildCrc32Table();

/** Standard IEEE 802.3 CRC-32 matching `vmk_uf2_config_crc32_bytes` in C. */
export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (~crc) >>> 0;
}

function bytesEqualAt(
  haystack: Uint8Array,
  offset: number,
  needle: Uint8Array
): boolean {
  if (offset < 0 || offset + needle.length > haystack.length) {
    return false;
  }
  for (let i = 0; i < needle.length; i++) {
    if (haystack[offset + i] !== needle[i]) {
      return false;
    }
  }
  return true;
}

function decodeFixedAscii(bytes: Uint8Array): string {
  let end = bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) {
      end = i;
      break;
    }
  }
  return ASCII_DECODER.decode(bytes.subarray(0, end));
}

function checkIntRange(
  name: string,
  val: number,
  min: number,
  max: number
): void {
  if (!Number.isInteger(val) || val < min || val > max) {
    throw new VmkUf2ConfigError(
      "OUT_OF_RANGE",
      `${name} must be an integer in [${min}, ${max}], got ${val}`
    );
  }
}

export function validateVmkUf2Settings(settings: VmkUf2ConfigSettings): void {
  checkIntRange(
    "mtTappingTermMs",
    settings.mtTappingTermMs,
    VMK_UF2_RANGES.htTappingTermMs.min,
    VMK_UF2_RANGES.htTappingTermMs.max
  );
  checkIntRange(
    "mtQuickTapMs",
    settings.mtQuickTapMs,
    VMK_UF2_RANGES.htQuickTapMs.min,
    VMK_UF2_RANGES.htQuickTapMs.max
  );
  checkIntRange(
    "mtRequirePriorIdleMs",
    settings.mtRequirePriorIdleMs,
    VMK_UF2_RANGES.htPriorIdleMs.min,
    VMK_UF2_RANGES.htPriorIdleMs.max
  );
  checkIntRange(
    "ltTappingTermMs",
    settings.ltTappingTermMs,
    VMK_UF2_RANGES.htTappingTermMs.min,
    VMK_UF2_RANGES.htTappingTermMs.max
  );
  checkIntRange(
    "ltQuickTapMs",
    settings.ltQuickTapMs,
    VMK_UF2_RANGES.htQuickTapMs.min,
    VMK_UF2_RANGES.htQuickTapMs.max
  );
  checkIntRange(
    "ltRequirePriorIdleMs",
    settings.ltRequirePriorIdleMs,
    VMK_UF2_RANGES.htPriorIdleMs.min,
    VMK_UF2_RANGES.htPriorIdleMs.max
  );
  checkIntRange(
    "doubleTapWindowMs",
    settings.doubleTapWindowMs,
    VMK_UF2_RANGES.doubleTapWindowMs.min,
    VMK_UF2_RANGES.doubleTapWindowMs.max
  );
  checkIntRange(
    "cgSaveDelayMs",
    settings.cgSaveDelayMs,
    VMK_UF2_RANGES.cgSaveDelayMs.min,
    VMK_UF2_RANGES.cgSaveDelayMs.max
  );
  checkIntRange(
    "watchdogTimeoutMs",
    settings.watchdogTimeoutMs,
    VMK_UF2_RANGES.watchdogTimeoutMs.min,
    VMK_UF2_RANGES.watchdogTimeoutMs.max
  );
  if (
    !Number.isInteger(settings.cgDefaultEndpointsMask) ||
    settings.cgDefaultEndpointsMask < 0 ||
    (settings.cgDefaultEndpointsMask & ~VMK_UF2_RANGES.cgEndpointsMask) !== 0
  ) {
    throw new VmkUf2ConfigError(
      "OUT_OF_RANGE",
      `cgDefaultEndpointsMask must only use bits 0..5 (0x00..0x3F), got 0x${settings.cgDefaultEndpointsMask.toString(16)}`
    );
  }
  if (!VMK_UF2_HOLD_TAP_FLAVORS.includes(settings.mtFlavor)) {
    throw new VmkUf2ConfigError(
      "OUT_OF_RANGE",
      `Invalid mtFlavor: ${String(settings.mtFlavor)}`
    );
  }
  if (!VMK_UF2_HOLD_TAP_FLAVORS.includes(settings.ltFlavor)) {
    throw new VmkUf2ConfigError(
      "OUT_OF_RANGE",
      `Invalid ltFlavor: ${String(settings.ltFlavor)}`
    );
  }
  if (!VMK_UF2_GESTURE_OS_MODES.includes(settings.gestureOsMode)) {
    throw new VmkUf2ConfigError(
      "OUT_OF_RANGE",
      `Invalid gestureOsMode: ${String(settings.gestureOsMode)}`
    );
  }
}

interface Uf2Segment {
  blockIndex: number;
  targetAddr: number;
  filePayloadOffset: number;
  payloadSize: number;
}

interface FlashRun {
  startAddr: number;
  endAddr: number;
  bytes: Uint8Array;
  fileOffsets: number[];
  blockIndices: number[];
}

function parseUf2Container(rawUf2: Uint8Array): {
  runs: FlashRun[];
  blockCount: number;
  flashStartAddress: number;
  flashEndAddress: number;
} {
  if (rawUf2.length === 0 || rawUf2.length % UF2_BLOCK_SIZE !== 0) {
    throw new VmkUf2ConfigError(
      "INVALID_UF2_FORMAT",
      `UF2 file length must be a non-zero multiple of ${UF2_BLOCK_SIZE} bytes (got ${rawUf2.length})`
    );
  }

  const blockCount = rawUf2.length / UF2_BLOCK_SIZE;
  const view = new DataView(
    rawUf2.buffer,
    rawUf2.byteOffset,
    rawUf2.byteLength
  );
  const segments: Uf2Segment[] = [];

  for (let i = 0; i < blockCount; i++) {
    const base = i * UF2_BLOCK_SIZE;
    const magic0 = view.getUint32(base + 0, true);
    const magic1 = view.getUint32(base + 4, true);
    const flags = view.getUint32(base + 8, true);
    const targetAddr = view.getUint32(base + 12, true);
    const payloadSize = view.getUint32(base + 16, true);
    const blockNo = view.getUint32(base + 20, true);
    const numBlocks = view.getUint32(base + 24, true);
    const familyId = view.getUint32(base + 28, true);
    const magicEnd = view.getUint32(base + UF2_BLOCK_SIZE - 4, true);

    if (
      magic0 !== UF2_MAGIC_START0 ||
      magic1 !== UF2_MAGIC_START1 ||
      magicEnd !== UF2_MAGIC_END
    ) {
      throw new VmkUf2ConfigError(
        "INVALID_UF2_FORMAT",
        `Invalid UF2 block magic at block ${i}`
      );
    }

    if (blockNo !== i || numBlocks !== blockCount) {
      throw new VmkUf2ConfigError(
        "INVALID_UF2_FORMAT",
        `Unexpected UF2 block sequence ${blockNo}/${numBlocks} at block ${i} (expected ${i}/${blockCount})`
      );
    }

    if (payloadSize === 0 || payloadSize > UF2_MAX_PAYLOAD_SIZE) {
      throw new VmkUf2ConfigError(
        "INVALID_UF2_FORMAT",
        `Invalid UF2 payload size ${payloadSize} at block ${i}`
      );
    }

    if (
      (flags & UF2_FLAG_FAMILY_ID_PRESENT) === 0 ||
      familyId !== VMK_UF2_FAMILY_ID_NRF52840
    ) {
      throw new VmkUf2ConfigError(
        "UNSUPPORTED_FAMILY_ID",
        `Unsupported UF2 family ID 0x${familyId.toString(16).toUpperCase().padStart(8, "0")} at block ${i}; expected nRF52840 (0xADA52840)`
      );
    }

    segments.push({
      blockIndex: i,
      targetAddr,
      filePayloadOffset: base + UF2_HEADER_SIZE,
      payloadSize,
    });
  }

  segments.sort((a, b) => a.targetAddr - b.targetAddr);

  const grouped: Uf2Segment[][] = [];
  for (const seg of segments) {
    const prevGroup = grouped[grouped.length - 1];
    if (prevGroup) {
      const last = prevGroup[prevGroup.length - 1];
      const prevEnd = last.targetAddr + last.payloadSize;
      if (seg.targetAddr < prevEnd) {
        throw new VmkUf2ConfigError(
          "INVALID_UF2_FORMAT",
          `Overlapping UF2 flash addresses at 0x${seg.targetAddr.toString(16)}`
        );
      }
      if (seg.targetAddr === prevEnd) {
        prevGroup.push(seg);
        continue;
      }
    }
    grouped.push([seg]);
  }

  const runs: FlashRun[] = grouped.map((group) => {
    const totalLen = group.reduce((acc, s) => acc + s.payloadSize, 0);
    const bytes = new Uint8Array(totalLen);
    const fileOffsets = new Array<number>(totalLen);
    const blockIndices = new Array<number>(totalLen);
    let cursor = 0;
    for (const seg of group) {
      bytes.set(
        rawUf2.subarray(
          seg.filePayloadOffset,
          seg.filePayloadOffset + seg.payloadSize
        ),
        cursor
      );
      for (let j = 0; j < seg.payloadSize; j++) {
        fileOffsets[cursor + j] = seg.filePayloadOffset + j;
        blockIndices[cursor + j] = seg.blockIndex;
      }
      cursor += seg.payloadSize;
    }
    const startAddr = group[0].targetAddr;
    return {
      startAddr,
      endAddr: startAddr + totalLen,
      bytes,
      fileOffsets,
      blockIndices,
    };
  });

  return {
    runs,
    blockCount,
    flashStartAddress: runs[0].startAddr,
    flashEndAddress: runs[runs.length - 1].endAddr,
  };
}

interface BlockCandidate {
  run: FlashRun;
  offsetInRun: number;
  blockBytes: Uint8Array;
  hasTailMagic: boolean;
}

function locateConfigBlockCandidates(runs: FlashRun[]): BlockCandidate[] {
  const candidates: BlockCandidate[] = [];
  for (const run of runs) {
    const buf = run.bytes;
    for (let i = 0; i <= buf.length - VMK_UF2_CONFIG_BLOCK_SIZE; i++) {
      if (!bytesEqualAt(buf, i, MAGIC_HEAD_BYTES)) {
        continue;
      }
      const slice = buf.slice(i, i + VMK_UF2_CONFIG_BLOCK_SIZE);
      const hasTailMagic = bytesEqualAt(slice, 88, MAGIC_TAIL_BYTES);
      candidates.push({
        run,
        offsetInRun: i,
        blockBytes: slice,
        hasTailMagic,
      });
    }
  }
  return candidates;
}

function decodeConfigBlock(
  candidate: BlockCandidate,
  containerInfo: {
    blockCount: number;
    uf2TotalBytes: number;
    flashStartAddress: number;
    flashEndAddress: number;
  }
): ParsedVmkUf2Image {
  const raw = candidate.blockBytes;
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);

  if (!bytesEqualAt(raw, 0, MAGIC_HEAD_BYTES) || !candidate.hasTailMagic) {
    throw new VmkUf2ConfigError(
      "CONFIG_BLOCK_NOT_FOUND",
      "Found VMKCFG1 header without matching 96-byte tail marker"
    );
  }

  const formatVersion = view.getUint16(8, true);
  if (formatVersion !== VMK_UF2_CONFIG_FORMAT_VERSION) {
    throw new VmkUf2ConfigError(
      "UNSUPPORTED_FORMAT_VERSION",
      `Unsupported VMK UF2 config format version ${formatVersion} (expected ${VMK_UF2_CONFIG_FORMAT_VERSION})`
    );
  }

  const blockSize = view.getUint16(10, true);
  if (blockSize !== VMK_UF2_CONFIG_BLOCK_SIZE) {
    throw new VmkUf2ConfigError(
      "INVALID_BLOCK_SIZE",
      `Unsupported VMK UF2 config block size ${blockSize} (expected ${VMK_UF2_CONFIG_BLOCK_SIZE})`
    );
  }

  const boardId = view.getUint32(12, true);
  const boardTag = decodeFixedAscii(raw.subarray(28, 44));
  if (
    boardId !== VMK_UF2_BOARD_ID_TOUCAN2_XIAO_BLE ||
    boardTag !== VMK_UF2_BOARD_TAG
  ) {
    throw new VmkUf2ConfigError(
      "UNSUPPORTED_BOARD",
      `Unsupported board guard: boardId=0x${boardId.toString(16).toUpperCase().padStart(8, "0")}, tag="${boardTag}" (expected Toucan 2 / ${VMK_UF2_BOARD_TAG})`
    );
  }

  const familyId = view.getUint32(16, true);
  if (familyId !== VMK_UF2_FAMILY_ID_NRF52840) {
    throw new VmkUf2ConfigError(
      "UNSUPPORTED_FAMILY_ID",
      `Config block family ID 0x${familyId.toString(16).toUpperCase().padStart(8, "0")} does not match nRF52840 (0xADA52840)`
    );
  }

  const halfRoleCode = view.getUint16(20, true);
  if (
    halfRoleCode !== VMK_UF2_ROLE_LEFT_CENTRAL &&
    halfRoleCode !== VMK_UF2_ROLE_RIGHT_PERIPHERAL
  ) {
    throw new VmkUf2ConfigError(
      "INVALID_HALF_ROLE",
      `Unsupported half role ${halfRoleCode} (expected 1=left/central or 2=right/peripheral)`
    );
  }
  const halfRole: VmkUf2HalfRole =
    halfRoleCode === VMK_UF2_ROLE_LEFT_CENTRAL
      ? "left-central"
      : "right-peripheral";

  const schemaVersion = view.getUint16(22, true);
  if (schemaVersion !== VMK_UF2_CONFIG_SCHEMA_VERSION) {
    throw new VmkUf2ConfigError(
      "UNSUPPORTED_SCHEMA_VERSION",
      `Unsupported VMK UF2 config schema version ${schemaVersion} (expected ${VMK_UF2_CONFIG_SCHEMA_VERSION})`
    );
  }

  const fwMajor = view.getUint8(24);
  const fwMinor = view.getUint8(25);
  const fwPatch = view.getUint8(26);
  const headerFlags = view.getUint32(44, true);
  const patched = (headerFlags & VMK_UF2_HDR_FLAG_PATCHED) !== 0;

  const storedCrc32 = view.getUint32(VMK_UF2_CRC_OFFSET, true);
  const computedCrc32 = computeCrc32(raw.subarray(0, VMK_UF2_CRC_OFFSET));
  if (patched || storedCrc32 !== 0) {
    if (storedCrc32 === 0 || storedCrc32 !== computedCrc32) {
      throw new VmkUf2ConfigError(
        "CRC_MISMATCH",
        `Config block CRC-32 mismatch: stored 0x${storedCrc32.toString(16).toUpperCase().padStart(8, "0")}, expected 0x${computedCrc32.toString(16).toUpperCase().padStart(8, "0")}`
      );
    }
  }

  const featureFlags = view.getUint32(48, true);
  const mtFlavorIdx = view.getUint8(70);
  const ltFlavorIdx = view.getUint8(71);
  const gestureOsIdx = view.getUint8(73);

  const mtFlavor = VMK_UF2_HOLD_TAP_FLAVORS[mtFlavorIdx];
  const ltFlavor = VMK_UF2_HOLD_TAP_FLAVORS[ltFlavorIdx];
  const gestureOsMode = VMK_UF2_GESTURE_OS_MODES[gestureOsIdx];
  if (!mtFlavor || !ltFlavor || !gestureOsMode) {
    throw new VmkUf2ConfigError(
      "OUT_OF_RANGE",
      `Out-of-range enum field in UF2 config block (mtFlavor=${mtFlavorIdx}, ltFlavor=${ltFlavorIdx}, gestureOs=${gestureOsIdx})`
    );
  }

  const settings: VmkUf2ConfigSettings = {
    cgToggleEnabled: (featureFlags & VMK_UF2_FEAT_CG_TOGGLE_ENABLED) !== 0,
    doubleTapEnabled: (featureFlags & VMK_UF2_FEAT_DOUBLE_TAP_ENABLED) !== 0,
    doubleTapRequireCg:
      (featureFlags & VMK_UF2_FEAT_DOUBLE_TAP_REQUIRE_CG) !== 0,
    zoomMarkerEnabled: (featureFlags & VMK_UF2_FEAT_ZOOM_MARKER_ENABLED) !== 0,
    disconnectGuardEnabled:
      (featureFlags & VMK_UF2_FEAT_DISCONNECT_GUARD_ENABLED) !== 0,
    mtRetroTap: (featureFlags & VMK_UF2_FEAT_MT_RETRO_TAP) !== 0,
    ltRetroTap: (featureFlags & VMK_UF2_FEAT_LT_RETRO_TAP) !== 0,
    watchdogEnabled: (featureFlags & VMK_UF2_FEAT_WATCHDOG_ENABLED) !== 0,
    relayDropZeroRel: (featureFlags & VMK_UF2_FEAT_RELAY_DROP_ZERO_REL) !== 0,
    mtTappingTermMs: view.getUint16(52, true),
    mtQuickTapMs: view.getInt16(54, true),
    mtRequirePriorIdleMs: view.getInt16(56, true),
    ltTappingTermMs: view.getUint16(58, true),
    ltQuickTapMs: view.getInt16(60, true),
    ltRequirePriorIdleMs: view.getInt16(62, true),
    doubleTapWindowMs: view.getUint16(64, true),
    cgSaveDelayMs: view.getUint16(66, true),
    watchdogTimeoutMs: view.getUint16(68, true),
    mtFlavor,
    ltFlavor,
    cgDefaultEndpointsMask: view.getUint8(72),
    gestureOsMode,
  };

  validateVmkUf2Settings(settings);

  const fileByteOffsets = candidate.run.fileOffsets.slice(
    candidate.offsetInRun,
    candidate.offsetInRun + VMK_UF2_CONFIG_BLOCK_SIZE
  );
  const spannedBlocksSet = new Set(
    candidate.run.blockIndices.slice(
      candidate.offsetInRun,
      candidate.offsetInRun + VMK_UF2_CONFIG_BLOCK_SIZE
    )
  );
  const spannedUf2Blocks = Array.from(spannedBlocksSet).sort((a, b) => a - b);

  return {
    metadata: {
      formatVersion,
      schemaVersion,
      blockSize,
      boardId,
      familyId,
      halfRole,
      halfRoleCode,
      firmwareVersion: {
        major: fwMajor,
        minor: fwMinor,
        patch: fwPatch,
        label: `v${fwMajor}.${fwMinor}.${fwPatch}`,
      },
      boardTag,
      patched,
      headerFlags,
      storedCrc32,
      computedCrc32,
      flashAddress: candidate.run.startAddr + candidate.offsetInRun,
      uf2BlockCount: containerInfo.blockCount,
      uf2TotalBytes: containerInfo.uf2TotalBytes,
      flashStartAddress: containerInfo.flashStartAddress,
      flashEndAddress: containerInfo.flashEndAddress,
      spannedUf2Blocks,
      fileByteOffsets,
    },
    settings,
    rawConfigBlock: raw,
  };
}

/** Parse and validate a VMK Toucan 2 UF2 image in the browser. */
export function parseVmkUf2Image(rawUf2: Uint8Array): ParsedVmkUf2Image {
  const container = parseUf2Container(rawUf2);
  const candidates = locateConfigBlockCandidates(container.runs);
  const completeCandidates = candidates.filter((c) => c.hasTailMagic);

  if (completeCandidates.length === 0) {
    if (candidates.length === 1) {
      const candView = new DataView(
        candidates[0].blockBytes.buffer,
        candidates[0].blockBytes.byteOffset,
        candidates[0].blockBytes.byteLength
      );
      const formatVersion = candView.getUint16(8, true);
      if (formatVersion !== VMK_UF2_CONFIG_FORMAT_VERSION) {
        throw new VmkUf2ConfigError(
          "UNSUPPORTED_FORMAT_VERSION",
          `Unsupported VMK UF2 config format version ${formatVersion} (expected ${VMK_UF2_CONFIG_FORMAT_VERSION})`
        );
      }
      const blockSize = candView.getUint16(10, true);
      if (blockSize !== VMK_UF2_CONFIG_BLOCK_SIZE) {
        throw new VmkUf2ConfigError(
          "INVALID_BLOCK_SIZE",
          `Unsupported VMK UF2 config block size ${blockSize} (expected ${VMK_UF2_CONFIG_BLOCK_SIZE})`
        );
      }
    }
    throw new VmkUf2ConfigError(
      "CONFIG_BLOCK_NOT_FOUND",
      "No VMK Toucan 2 UF2 configuration block (VMKCFG1) found in this image. Build with CONFIG_VMK_UF2_CONFIG=y."
    );
  }
  if (completeCandidates.length > 1) {
    throw new VmkUf2ConfigError(
      "MULTIPLE_CONFIG_BLOCKS",
      `Found ${completeCandidates.length} VMK UF2 config blocks; refusing ambiguous patch.`
    );
  }

  return decodeConfigBlock(completeCandidates[0], {
    blockCount: container.blockCount,
    uf2TotalBytes: rawUf2.length,
    flashStartAddress: container.flashStartAddress,
    flashEndAddress: container.flashEndAddress,
  });
}

/** Return the list of setting keys that differ between two configs. */
export function diffVmkUf2Settings(
  original: VmkUf2ConfigSettings,
  next: VmkUf2ConfigSettings
): Array<keyof VmkUf2ConfigSettings> {
  const keys = Object.keys(original) as Array<keyof VmkUf2ConfigSettings>;
  return keys.filter((k) => original[k] !== next[k]);
}

/**
 * Patch ONLY the 96-byte VMK config block inside a validated UF2 image.
 * Every byte outside the 96 mapped file offsets is guaranteed bit-for-bit
 * unchanged and verified before returning.
 */
export function patchVmkUf2Image(
  rawUf2: Uint8Array,
  nextSettings: VmkUf2ConfigSettings
): PatchedVmkUf2Result {
  const original = parseVmkUf2Image(rawUf2);
  validateVmkUf2Settings(nextSettings);

  const block = new Uint8Array(original.rawConfigBlock);
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);

  // Mark block patched while preserving any unknown future header flag bits.
  const nextHeaderFlags =
    (original.metadata.headerFlags | VMK_UF2_HDR_FLAG_PATCHED) >>> 0;
  view.setUint32(44, nextHeaderFlags, true);

  let featureFlags = 0;
  if (nextSettings.cgToggleEnabled) {
    featureFlags |= VMK_UF2_FEAT_CG_TOGGLE_ENABLED;
  }
  if (nextSettings.doubleTapEnabled) {
    featureFlags |= VMK_UF2_FEAT_DOUBLE_TAP_ENABLED;
  }
  if (nextSettings.doubleTapRequireCg) {
    featureFlags |= VMK_UF2_FEAT_DOUBLE_TAP_REQUIRE_CG;
  }
  if (nextSettings.zoomMarkerEnabled) {
    featureFlags |= VMK_UF2_FEAT_ZOOM_MARKER_ENABLED;
  }
  if (nextSettings.disconnectGuardEnabled) {
    featureFlags |= VMK_UF2_FEAT_DISCONNECT_GUARD_ENABLED;
  }
  if (nextSettings.mtRetroTap) {
    featureFlags |= VMK_UF2_FEAT_MT_RETRO_TAP;
  }
  if (nextSettings.ltRetroTap) {
    featureFlags |= VMK_UF2_FEAT_LT_RETRO_TAP;
  }
  if (nextSettings.watchdogEnabled) {
    featureFlags |= VMK_UF2_FEAT_WATCHDOG_ENABLED;
  }
  if (nextSettings.relayDropZeroRel) {
    featureFlags |= VMK_UF2_FEAT_RELAY_DROP_ZERO_REL;
  }
  view.setUint32(48, featureFlags >>> 0, true);

  view.setUint16(52, nextSettings.mtTappingTermMs, true);
  view.setInt16(54, nextSettings.mtQuickTapMs, true);
  view.setInt16(56, nextSettings.mtRequirePriorIdleMs, true);
  view.setUint16(58, nextSettings.ltTappingTermMs, true);
  view.setInt16(60, nextSettings.ltQuickTapMs, true);
  view.setInt16(62, nextSettings.ltRequirePriorIdleMs, true);
  view.setUint16(64, nextSettings.doubleTapWindowMs, true);
  view.setUint16(66, nextSettings.cgSaveDelayMs, true);
  view.setUint16(68, nextSettings.watchdogTimeoutMs, true);
  view.setUint8(70, VMK_UF2_HOLD_TAP_FLAVORS.indexOf(nextSettings.mtFlavor));
  view.setUint8(71, VMK_UF2_HOLD_TAP_FLAVORS.indexOf(nextSettings.ltFlavor));
  view.setUint8(72, nextSettings.cgDefaultEndpointsMask & 0x3f);
  view.setUint8(
    73,
    VMK_UF2_GESTURE_OS_MODES.indexOf(nextSettings.gestureOsMode)
  );

  const patchedCrc32 = computeCrc32(block.subarray(0, VMK_UF2_CRC_OFFSET));
  view.setUint32(VMK_UF2_CRC_OFFSET, patchedCrc32, true);

  // Clone input UF2 and write ONLY the 96 mapped file offsets.
  const patchedUf2 = new Uint8Array(rawUf2);
  const allowedOffsets = new Set<number>(original.metadata.fileByteOffsets);
  for (let i = 0; i < VMK_UF2_CONFIG_BLOCK_SIZE; i++) {
    const fileOff = original.metadata.fileByteOffsets[i];
    patchedUf2[fileOff] = block[i];
  }

  // Self-verify strict byte preservation outside the 96-byte config block.
  let changedByteCount = 0;
  let outsideBlockMutatedCount = 0;
  for (let i = 0; i < rawUf2.length; i++) {
    if (patchedUf2[i] !== rawUf2[i]) {
      changedByteCount++;
      if (!allowedOffsets.has(i)) {
        outsideBlockMutatedCount++;
      }
    }
  }
  if (outsideBlockMutatedCount !== 0) {
    throw new Error(
      `Internal patch verification failed: ${outsideBlockMutatedCount} byte(s) outside config block changed`
    );
  }

  // Re-parse the resulting UF2 to guarantee valid container + guards + CRC.
  const parsed = parseVmkUf2Image(patchedUf2);

  return {
    patchedUf2,
    parsed,
    originalCrc32: original.metadata.storedCrc32,
    patchedCrc32,
    changedByteCount,
    outsideBlockMutatedCount,
    changedFields: diffVmkUf2Settings(original.settings, nextSettings),
  };
}

export function formatHex32(value: number): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

export function suggestPatchedFilename(originalName: string): string {
  const trimmed = originalName.trim() || "toucan2.uf2";
  if (/\.patched\.uf2$/i.test(trimmed)) {
    return trimmed;
  }
  if (/\.uf2$/i.test(trimmed)) {
    return trimmed.replace(/\.uf2$/i, ".patched.uf2");
  }
  return `${trimmed}.patched.uf2`;
}
