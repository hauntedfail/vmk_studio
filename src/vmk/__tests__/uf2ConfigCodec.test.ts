import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  UF2_BLOCK_SIZE,
  UF2_FLAG_FAMILY_ID_PRESENT,
  UF2_MAGIC_END,
  UF2_MAGIC_START0,
  UF2_MAGIC_START1,
  VMK_UF2_BOARD_ID_TOUCAN2_XIAO_BLE,
  VMK_UF2_BOARD_TAG,
  VMK_UF2_CONFIG_BLOCK_SIZE,
  VMK_UF2_CONFIG_FORMAT_VERSION,
  VMK_UF2_CONFIG_SCHEMA_VERSION,
  VMK_UF2_CRC_OFFSET,
  VMK_UF2_FAMILY_ID_NRF52840,
  VMK_UF2_FEAT_CG_TOGGLE_ENABLED,
  VMK_UF2_FEAT_DISCONNECT_GUARD_ENABLED,
  VMK_UF2_FEAT_DOUBLE_TAP_ENABLED,
  VMK_UF2_FEAT_DOUBLE_TAP_REQUIRE_CG,
  VMK_UF2_FEAT_RELAY_DROP_ZERO_REL,
  VMK_UF2_FEAT_WATCHDOG_ENABLED,
  VMK_UF2_FEAT_ZOOM_MARKER_ENABLED,
  VMK_UF2_HDR_FLAG_PATCHED,
  VMK_UF2_MAGIC_HEAD,
  VMK_UF2_MAGIC_TAIL,
  VMK_UF2_ROLE_LEFT_CENTRAL,
  VMK_UF2_ROLE_RIGHT_PERIPHERAL,
  VmkUf2ConfigError,
  computeCrc32,
  parseVmkUf2Image,
  patchVmkUf2Image,
  suggestPatchedFilename,
  type VmkUf2ConfigSettings,
} from "../uf2ConfigCodec";

const ASCII = new TextEncoder();

function buildConfigBlock(opts?: {
  role?: number;
  formatVersion?: number;
  schemaVersion?: number;
  blockSize?: number;
  boardId?: number;
  familyId?: number;
  boardTag?: string;
  headerFlags?: number;
  stampCrc?: boolean;
  overrideCrc?: number;
  tailMagic?: string;
}): Uint8Array {
  const block = new Uint8Array(VMK_UF2_CONFIG_BLOCK_SIZE);
  const view = new DataView(block.buffer);
  const role = opts?.role ?? VMK_UF2_ROLE_LEFT_CENTRAL;

  block.set(ASCII.encode(VMK_UF2_MAGIC_HEAD), 0);
  view.setUint16(8, opts?.formatVersion ?? VMK_UF2_CONFIG_FORMAT_VERSION, true);
  view.setUint16(10, opts?.blockSize ?? VMK_UF2_CONFIG_BLOCK_SIZE, true);
  view.setUint32(12, opts?.boardId ?? VMK_UF2_BOARD_ID_TOUCAN2_XIAO_BLE, true);
  view.setUint32(16, opts?.familyId ?? VMK_UF2_FAMILY_ID_NRF52840, true);
  view.setUint16(20, role, true);
  view.setUint16(22, opts?.schemaVersion ?? VMK_UF2_CONFIG_SCHEMA_VERSION, true);
  view.setUint8(24, 0);
  view.setUint8(25, 3);
  view.setUint8(26, 0);
  view.setUint8(27, 0);
  block.set(ASCII.encode(opts?.boardTag ?? VMK_UF2_BOARD_TAG).subarray(0, 16), 28);
  view.setUint32(44, opts?.headerFlags ?? 0, true);

  const defaultFlags =
    role === VMK_UF2_ROLE_LEFT_CENTRAL
      ? VMK_UF2_FEAT_CG_TOGGLE_ENABLED |
        VMK_UF2_FEAT_DOUBLE_TAP_ENABLED |
        VMK_UF2_FEAT_DOUBLE_TAP_REQUIRE_CG |
        VMK_UF2_FEAT_ZOOM_MARKER_ENABLED |
        VMK_UF2_FEAT_DISCONNECT_GUARD_ENABLED |
        VMK_UF2_FEAT_WATCHDOG_ENABLED
      : VMK_UF2_FEAT_WATCHDOG_ENABLED | VMK_UF2_FEAT_RELAY_DROP_ZERO_REL;
  view.setUint32(48, defaultFlags, true);

  view.setUint16(52, 200, true);
  view.setInt16(54, 200, true);
  view.setInt16(56, -1, true);
  view.setUint16(58, 200, true);
  view.setInt16(60, -1, true);
  view.setInt16(62, -1, true);
  view.setUint16(64, 250, true);
  view.setUint16(66, 1000, true);
  view.setUint16(68, 5000, true);
  view.setUint8(70, 0);
  view.setUint8(71, 2);
  view.setUint8(72, 0);
  view.setUint8(73, 0);
  block.set(ASCII.encode(opts?.tailMagic ?? VMK_UF2_MAGIC_TAIL), 88);

  const crc =
    opts?.overrideCrc !== undefined
      ? opts.overrideCrc
      : opts?.stampCrc === false
        ? 0
        : computeCrc32(block.subarray(0, VMK_UF2_CRC_OFFSET));
  view.setUint32(VMK_UF2_CRC_OFFSET, crc, true);
  return block;
}

function buildSyntheticUf2(
  flashBytes: Uint8Array,
  opts?: {
    startAddr?: number;
    chunkSize?: number;
    familyId?: number;
    flags?: number;
  }
): Uint8Array {
  const startAddr = opts?.startAddr ?? 0x00027000;
  const chunkSize = opts?.chunkSize ?? 256;
  const familyId = opts?.familyId ?? VMK_UF2_FAMILY_ID_NRF52840;
  const flags = opts?.flags ?? UF2_FLAG_FAMILY_ID_PRESENT;
  const blockCount = Math.ceil(flashBytes.length / chunkSize);
  const uf2 = new Uint8Array(blockCount * UF2_BLOCK_SIZE);
  const view = new DataView(uf2.buffer);

  for (let i = 0; i < blockCount; i++) {
    const base = i * UF2_BLOCK_SIZE;
    const chunkStart = i * chunkSize;
    const payloadLen = Math.min(chunkSize, flashBytes.length - chunkStart);

    view.setUint32(base + 0, UF2_MAGIC_START0, true);
    view.setUint32(base + 4, UF2_MAGIC_START1, true);
    view.setUint32(base + 8, flags, true);
    view.setUint32(base + 12, startAddr + chunkStart, true);
    view.setUint32(base + 16, payloadLen, true);
    view.setUint32(base + 20, i, true);
    view.setUint32(base + 24, blockCount, true);
    view.setUint32(base + 28, familyId, true);
    uf2.set(
      flashBytes.subarray(chunkStart, chunkStart + payloadLen),
      base + 32
    );
    view.setUint32(base + UF2_BLOCK_SIZE - 4, UF2_MAGIC_END, true);
  }
  return uf2;
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error(`Expected VmkUf2ConfigError(${code}) but succeeded`);
  } catch (err) {
    expect(err).toBeInstanceOf(VmkUf2ConfigError);
    expect((err as VmkUf2ConfigError).code).toBe(code);
  }
}

describe("uf2ConfigCodec", () => {
  it("computes standard IEEE 802.3 CRC-32 matching C firmware", () => {
    expect(computeCrc32(ASCII.encode("123456789"))).toBe(0xcbf43926);
  });

  it("parses and patches a config block spanning two 256-byte UF2 blocks while preserving every other byte", () => {
    const flash = new Uint8Array(768);
    for (let i = 0; i < flash.length; i++) {
      flash[i] = (i * 37 + 11) & 0xff;
    }
    // Place the 96-byte block across the 256-byte UF2 block boundary (offset 220..316).
    const configOffset = 220;
    flash.set(buildConfigBlock({ role: VMK_UF2_ROLE_LEFT_CENTRAL }), configOffset);
    const uf2 = buildSyntheticUf2(flash, { chunkSize: 256 });

    const parsed = parseVmkUf2Image(uf2);
    expect(parsed.metadata.halfRole).toBe("left-central");
    expect(parsed.metadata.boardTag).toBe("toucan2-xiao");
    expect(parsed.metadata.firmwareVersion.label).toBe("v0.3.0");
    expect(parsed.metadata.spannedUf2Blocks).toEqual([0, 1]);
    expect(parsed.metadata.flashAddress).toBe(0x00027000 + configOffset);
    expect(parsed.metadata.patched).toBe(false);

    const nextSettings: VmkUf2ConfigSettings = {
      ...parsed.settings,
      cgToggleEnabled: false,
      cgSaveDelayMs: 2500,
      cgDefaultEndpointsMask: 0x05,
      zoomMarkerEnabled: false,
      gestureOsMode: "force-mac",
      doubleTapEnabled: false,
      doubleTapRequireCg: false,
      doubleTapWindowMs: 360,
      disconnectGuardEnabled: false,
      mtFlavor: "balanced",
      mtTappingTermMs: 245,
      mtQuickTapMs: 165,
      mtRequirePriorIdleMs: 110,
      mtRetroTap: true,
      ltFlavor: "hold-preferred",
      ltTappingTermMs: 175,
      ltQuickTapMs: 140,
      ltRequirePriorIdleMs: 75,
      ltRetroTap: true,
      watchdogEnabled: false,
      watchdogTimeoutMs: 12000,
    };

    const result = patchVmkUf2Image(uf2, nextSettings);
    expect(result.outsideBlockMutatedCount).toBe(0);
    expect(result.changedByteCount).toBeGreaterThan(0);
    expect(result.changedByteCount).toBeLessThanOrEqual(VMK_UF2_CONFIG_BLOCK_SIZE);
    expect(result.patchedUf2.length).toBe(uf2.length);

    // Exhaustive byte-level proof outside the 96 mapped file offsets.
    const allowed = new Set(parsed.metadata.fileByteOffsets);
    expect(allowed.size).toBe(VMK_UF2_CONFIG_BLOCK_SIZE);
    for (let i = 0; i < uf2.length; i++) {
      if (!allowed.has(i)) {
        expect(result.patchedUf2[i]).toBe(uf2[i]);
      }
    }

    // Round-trip re-parse
    const reparsed = parseVmkUf2Image(result.patchedUf2);
    expect(reparsed.metadata.patched).toBe(true);
    expect(reparsed.metadata.storedCrc32).toBe(result.patchedCrc32);
    expect(reparsed.settings).toEqual(nextSettings);
  });

  it("enforces format, family, board, version, role, duplicate, CRC, and range guards", () => {
    // Bad UF2 length
    expectCode(() => parseVmkUf2Image(new Uint8Array(100)), "INVALID_UF2_FORMAT");

    // Wrong UF2 family ID
    const wrongFamilyFlash = new Uint8Array(512);
    wrongFamilyFlash.set(buildConfigBlock(), 64);
    expectCode(
      () =>
        parseVmkUf2Image(
          buildSyntheticUf2(wrongFamilyFlash, { familyId: 0x12345678 })
        ),
      "UNSUPPORTED_FAMILY_ID"
    );

    // Missing config block
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(new Uint8Array(512))),
      "CONFIG_BLOCK_NOT_FOUND"
    );

    // Duplicate config blocks
    const dupFlash = new Uint8Array(512);
    dupFlash.set(buildConfigBlock(), 32);
    dupFlash.set(buildConfigBlock(), 256);
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(dupFlash)),
      "MULTIPLE_CONFIG_BLOCKS"
    );

    // Unsupported format version
    const badFmtFlash = new Uint8Array(512);
    badFmtFlash.set(buildConfigBlock({ formatVersion: 2 }), 64);
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(badFmtFlash)),
      "UNSUPPORTED_FORMAT_VERSION"
    );

    // Unsupported schema version
    const badSchemaFlash = new Uint8Array(512);
    badSchemaFlash.set(buildConfigBlock({ schemaVersion: 7 }), 64);
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(badSchemaFlash)),
      "UNSUPPORTED_SCHEMA_VERSION"
    );

    // Wrong board ID / board tag
    const badBoardFlash = new Uint8Array(512);
    badBoardFlash.set(buildConfigBlock({ boardId: 0xdeadbeef }), 64);
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(badBoardFlash)),
      "UNSUPPORTED_BOARD"
    );

    const badTagFlash = new Uint8Array(512);
    badTagFlash.set(buildConfigBlock({ boardTag: "other-board" }), 64);
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(badTagFlash)),
      "UNSUPPORTED_BOARD"
    );

    // Invalid half role
    const badRoleFlash = new Uint8Array(512);
    badRoleFlash.set(buildConfigBlock({ role: 9 }), 64);
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(badRoleFlash)),
      "INVALID_HALF_ROLE"
    );

    // CRC mismatch
    const badCrcFlash = new Uint8Array(512);
    badCrcFlash.set(buildConfigBlock({ overrideCrc: 0x11223344 }), 64);
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(badCrcFlash)),
      "CRC_MISMATCH"
    );

    // Patched flag with zero CRC rejected
    const zeroPatchedCrc = new Uint8Array(512);
    zeroPatchedCrc.set(
      buildConfigBlock({
        headerFlags: VMK_UF2_HDR_FLAG_PATCHED,
        stampCrc: false,
      }),
      64
    );
    expectCode(
      () => parseVmkUf2Image(buildSyntheticUf2(zeroPatchedCrc)),
      "CRC_MISMATCH"
    );

    // Out-of-range settings rejected on patch
    const validFlash = new Uint8Array(512);
    validFlash.set(buildConfigBlock(), 64);
    const validUf2 = buildSyntheticUf2(validFlash);
    const validParsed = parseVmkUf2Image(validUf2);
    expectCode(
      () =>
        patchVmkUf2Image(validUf2, {
          ...validParsed.settings,
          watchdogTimeoutMs: 500,
        }),
      "OUT_OF_RANGE"
    );
    expectCode(
      () =>
        patchVmkUf2Image(validUf2, {
          ...validParsed.settings,
          cgDefaultEndpointsMask: 0x80,
        }),
      "OUT_OF_RANGE"
    );
  });

  it("parses and patches a peripheral UF2 image with relay zero-delta filter and watchdog", () => {
    const flash = new Uint8Array(512);
    flash.set(buildConfigBlock({ role: VMK_UF2_ROLE_RIGHT_PERIPHERAL }), 96);
    const uf2 = buildSyntheticUf2(flash);
    const parsed = parseVmkUf2Image(uf2);
    expect(parsed.metadata.halfRole).toBe("right-peripheral");
    expect(parsed.settings.relayDropZeroRel).toBe(true);
    expect(parsed.settings.watchdogEnabled).toBe(true);

    const patched = patchVmkUf2Image(uf2, {
      ...parsed.settings,
      relayDropZeroRel: false,
      watchdogEnabled: false,
      watchdogTimeoutMs: 15000,
    });
    expect(patched.outsideBlockMutatedCount).toBe(0);
    expect(patched.parsed.settings.relayDropZeroRel).toBe(false);
    expect(patched.parsed.settings.watchdogEnabled).toBe(false);
    expect(patched.parsed.settings.watchdogTimeoutMs).toBe(15000);
  });

  it("suggests clean .patched.uf2 filenames", () => {
    expect(suggestPatchedFilename("toucan_left_zg_studio.uf2")).toBe(
      "toucan_left_zg_studio.patched.uf2"
    );
    expect(suggestPatchedFilename("toucan_right.patched.uf2")).toBe(
      "toucan_right.patched.uf2"
    );
  });

  // Real-artifact integration verification against freshly built vmk-toucan2 UF2s.
  const leftUf2Path = path.resolve(
    "/Users/vvx/projekt/vmk-toucan2/build/uf2-dist/toucan_left_zg_studio.uf2"
  );
  const rightUf2Path = path.resolve(
    "/Users/vvx/projekt/vmk-toucan2/build/uf2-dist/toucan_right.uf2"
  );

  it.skipIf(!existsSync(leftUf2Path) || !existsSync(rightUf2Path))(
    "parses, patches, and strictly preserves bytes on real built Toucan 2 left & right UF2 images",
    () => {
      const leftRaw = new Uint8Array(readFileSync(leftUf2Path));
      const leftParsed = parseVmkUf2Image(leftRaw);
      expect(leftParsed.metadata.halfRole).toBe("left-central");
      expect(leftParsed.metadata.boardTag).toBe("toucan2-xiao");
      expect(leftParsed.metadata.storedCrc32).toBe(
        leftParsed.metadata.computedCrc32
      );
      expect(leftParsed.metadata.storedCrc32).not.toBe(0);
      expect(leftParsed.settings.mtTappingTermMs).toBe(200);
      expect(leftParsed.settings.doubleTapWindowMs).toBe(250);
      expect(leftParsed.settings.watchdogTimeoutMs).toBe(5000);

      const leftPatched = patchVmkUf2Image(leftRaw, {
        ...leftParsed.settings,
        mtTappingTermMs: 230,
        ltFlavor: "balanced",
        cgDefaultEndpointsMask: 0x03,
        gestureOsMode: "force-mac",
        doubleTapWindowMs: 310,
        watchdogTimeoutMs: 7500,
      });
      expect(leftPatched.outsideBlockMutatedCount).toBe(0);
      expect(leftPatched.parsed.metadata.patched).toBe(true);
      expect(leftPatched.parsed.settings.mtTappingTermMs).toBe(230);
      expect(leftPatched.parsed.settings.ltFlavor).toBe("balanced");
      expect(leftPatched.parsed.settings.cgDefaultEndpointsMask).toBe(0x03);
      expect(leftPatched.parsed.settings.gestureOsMode).toBe("force-mac");
      expect(leftPatched.parsed.settings.doubleTapWindowMs).toBe(310);
      expect(leftPatched.parsed.settings.watchdogTimeoutMs).toBe(7500);

      const rightRaw = new Uint8Array(readFileSync(rightUf2Path));
      const rightParsed = parseVmkUf2Image(rightRaw);
      expect(rightParsed.metadata.halfRole).toBe("right-peripheral");
      expect(rightParsed.metadata.boardTag).toBe("toucan2-xiao");
      expect(rightParsed.metadata.storedCrc32).toBe(
        rightParsed.metadata.computedCrc32
      );
      expect(rightParsed.metadata.storedCrc32).not.toBe(0);
      expect(rightParsed.settings.relayDropZeroRel).toBe(true);
      expect(rightParsed.settings.watchdogEnabled).toBe(true);

      const rightPatched = patchVmkUf2Image(rightRaw, {
        ...rightParsed.settings,
        relayDropZeroRel: false,
        watchdogTimeoutMs: 9000,
      });
      expect(rightPatched.outsideBlockMutatedCount).toBe(0);
      expect(rightPatched.parsed.metadata.patched).toBe(true);
      expect(rightPatched.parsed.settings.relayDropZeroRel).toBe(false);
      expect(rightPatched.parsed.settings.watchdogTimeoutMs).toBe(9000);
    }
  );
});
