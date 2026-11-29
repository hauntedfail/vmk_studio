import type { GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";
import type {
  BehaviorBinding,
  Keymap,
  PhysicalLayout,
} from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { encodeHidUsageWithMods, decodeHidUsageWithMods } from "../customBehaviors";
import type {
  Action,
  ConsumerKey,
  DeviceCapabilities,
  DeviceInfo,
  HidKeyCode,
  KeyAction,
  KeyboardAction,
  LayoutInfo,
  LightAction,
  ModifierCombination,
  SpecialKey,
  SystemControlKey,
} from "./loader";

/** Synthetic behavior IDs used to project Rynk `KeyAction`s into VMK Studio's shared visual keymap. */
export const RYNK_BEHAVIOR_ID = {
  NONE: 1,
  TRANSPARENT: 2,
  KEY_PRESS: 3,
  MOD_TAP: 4,
  LAYER_TAP: 5,
  MOMENTARY_LAYER: 6,
  TO_LAYER: 7,
  TOGGLE_LAYER: 8,
  STICKY_LAYER: 9,
  STICKY_KEY: 10,
  MOUSE_KEY_PRESS: 11,
  BOOTLOADER: 12,
  RESET: 13,
  CAPS_WORD: 14,
  KEY_REPEAT: 15,
  GRAVE_ESCAPE: 16,
  CG_TOGGLE: 17,
  TRI_LAYER_LOWER: 18,
  TRI_LAYER_UPPER: 19,
  LAYER_OFF: 20,
  DEFAULT_LAYER: 21,
  PERSISTENT_DEFAULT_LAYER: 22,
  MACRO: 23,
  MORSE: 24,
  USER: 25,
  LIGHT: 26,
  SYSTEM_CONTROL: 27,
  TAP_HOLD: 28,
  TAP: 29,
  MODIFIER: 30,
  ONE_SHOT_MOD: 31,
  CLEAR_STORAGE: 32,
  COMBO_CONTROL: 33,
  STENO: 34,
  LAYER_WITH_MOD: 35,
} as const;

function makeBehaviorDef(id: number, displayName: string): GetBehaviorDetailsResponse {
  return { id, displayName, metadata: [] };
}

export const RYNK_SYNTHETIC_BEHAVIORS: Record<number, GetBehaviorDetailsResponse> = {
  [RYNK_BEHAVIOR_ID.NONE]: makeBehaviorDef(RYNK_BEHAVIOR_ID.NONE, "None"),
  [RYNK_BEHAVIOR_ID.TRANSPARENT]: makeBehaviorDef(RYNK_BEHAVIOR_ID.TRANSPARENT, "Transparent"),
  [RYNK_BEHAVIOR_ID.KEY_PRESS]: makeBehaviorDef(RYNK_BEHAVIOR_ID.KEY_PRESS, "Key Press"),
  [RYNK_BEHAVIOR_ID.MOD_TAP]: makeBehaviorDef(RYNK_BEHAVIOR_ID.MOD_TAP, "Mod-Tap"),
  [RYNK_BEHAVIOR_ID.LAYER_TAP]: makeBehaviorDef(RYNK_BEHAVIOR_ID.LAYER_TAP, "Layer-Tap"),
  [RYNK_BEHAVIOR_ID.MOMENTARY_LAYER]: makeBehaviorDef(
    RYNK_BEHAVIOR_ID.MOMENTARY_LAYER,
    "Momentary Layer"
  ),
  [RYNK_BEHAVIOR_ID.TO_LAYER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.TO_LAYER, "To Layer"),
  [RYNK_BEHAVIOR_ID.TOGGLE_LAYER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.TOGGLE_LAYER, "Toggle Layer"),
  [RYNK_BEHAVIOR_ID.STICKY_LAYER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.STICKY_LAYER, "Sticky Layer"),
  [RYNK_BEHAVIOR_ID.STICKY_KEY]: makeBehaviorDef(RYNK_BEHAVIOR_ID.STICKY_KEY, "Sticky Key"),
  [RYNK_BEHAVIOR_ID.MOUSE_KEY_PRESS]: makeBehaviorDef(
    RYNK_BEHAVIOR_ID.MOUSE_KEY_PRESS,
    "Mouse Key Press"
  ),
  [RYNK_BEHAVIOR_ID.BOOTLOADER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.BOOTLOADER, "Bootloader"),
  [RYNK_BEHAVIOR_ID.RESET]: makeBehaviorDef(RYNK_BEHAVIOR_ID.RESET, "Reset"),
  [RYNK_BEHAVIOR_ID.CAPS_WORD]: makeBehaviorDef(RYNK_BEHAVIOR_ID.CAPS_WORD, "Caps Word"),
  [RYNK_BEHAVIOR_ID.KEY_REPEAT]: makeBehaviorDef(RYNK_BEHAVIOR_ID.KEY_REPEAT, "Key Repeat"),
  [RYNK_BEHAVIOR_ID.GRAVE_ESCAPE]: makeBehaviorDef(RYNK_BEHAVIOR_ID.GRAVE_ESCAPE, "Grave Escape"),
  [RYNK_BEHAVIOR_ID.CG_TOGGLE]: makeBehaviorDef(RYNK_BEHAVIOR_ID.CG_TOGGLE, "Toggle Ctrl GUI"),
  [RYNK_BEHAVIOR_ID.TRI_LAYER_LOWER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.TRI_LAYER_LOWER, "LOWER"),
  [RYNK_BEHAVIOR_ID.TRI_LAYER_UPPER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.TRI_LAYER_UPPER, "UPPER"),
  [RYNK_BEHAVIOR_ID.LAYER_OFF]: makeBehaviorDef(RYNK_BEHAVIOR_ID.LAYER_OFF, "Layer Off"),
  [RYNK_BEHAVIOR_ID.DEFAULT_LAYER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.DEFAULT_LAYER, "Default Layer"),
  [RYNK_BEHAVIOR_ID.PERSISTENT_DEFAULT_LAYER]: makeBehaviorDef(
    RYNK_BEHAVIOR_ID.PERSISTENT_DEFAULT_LAYER,
    "Persist Layer"
  ),
  [RYNK_BEHAVIOR_ID.MACRO]: makeBehaviorDef(RYNK_BEHAVIOR_ID.MACRO, "Macro"),
  [RYNK_BEHAVIOR_ID.MORSE]: makeBehaviorDef(RYNK_BEHAVIOR_ID.MORSE, "Morse"),
  [RYNK_BEHAVIOR_ID.USER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.USER, "User Key"),
  [RYNK_BEHAVIOR_ID.LIGHT]: makeBehaviorDef(RYNK_BEHAVIOR_ID.LIGHT, "Light"),
  [RYNK_BEHAVIOR_ID.SYSTEM_CONTROL]: makeBehaviorDef(RYNK_BEHAVIOR_ID.SYSTEM_CONTROL, "System"),
  [RYNK_BEHAVIOR_ID.TAP_HOLD]: makeBehaviorDef(RYNK_BEHAVIOR_ID.TAP_HOLD, "Tap-Hold"),
  [RYNK_BEHAVIOR_ID.TAP]: makeBehaviorDef(RYNK_BEHAVIOR_ID.TAP, "Tap"),
  [RYNK_BEHAVIOR_ID.MODIFIER]: makeBehaviorDef(RYNK_BEHAVIOR_ID.MODIFIER, "Modifier"),
  [RYNK_BEHAVIOR_ID.ONE_SHOT_MOD]: makeBehaviorDef(RYNK_BEHAVIOR_ID.ONE_SHOT_MOD, "One-Shot Mod"),
  [RYNK_BEHAVIOR_ID.CLEAR_STORAGE]: makeBehaviorDef(RYNK_BEHAVIOR_ID.CLEAR_STORAGE, "Clear EEPROM"),
  [RYNK_BEHAVIOR_ID.COMBO_CONTROL]: makeBehaviorDef(RYNK_BEHAVIOR_ID.COMBO_CONTROL, "Combo"),
  [RYNK_BEHAVIOR_ID.STENO]: makeBehaviorDef(RYNK_BEHAVIOR_ID.STENO, "Steno"),
  [RYNK_BEHAVIOR_ID.LAYER_WITH_MOD]: makeBehaviorDef(RYNK_BEHAVIOR_ID.LAYER_WITH_MOD, "Layer+Mod"),
};

/** Standard HID Keyboard/Keypad page (0x07) usage bytes for RMK `HidKeyCode` names. */
export const HID_KEYCODE_TO_BYTE: Partial<Record<HidKeyCode, number>> = {
  No: 0x00,
  A: 0x04, B: 0x05, C: 0x06, D: 0x07, E: 0x08, F: 0x09, G: 0x0a, H: 0x0b,
  I: 0x0c, J: 0x0d, K: 0x0e, L: 0x0f, M: 0x10, N: 0x11, O: 0x12, P: 0x13,
  Q: 0x14, R: 0x15, S: 0x16, T: 0x17, U: 0x18, V: 0x19, W: 0x1a, X: 0x1b,
  Y: 0x1c, Z: 0x1d,
  Kc1: 0x1e, Kc2: 0x1f, Kc3: 0x20, Kc4: 0x21, Kc5: 0x22,
  Kc6: 0x23, Kc7: 0x24, Kc8: 0x25, Kc9: 0x26, Kc0: 0x27,
  Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c,
  Minus: 0x2d, Equal: 0x2e, LeftBracket: 0x2f, RightBracket: 0x30,
  Backslash: 0x31, NonusHash: 0x32, Semicolon: 0x33, Quote: 0x34,
  Grave: 0x35, Comma: 0x36, Dot: 0x37, Slash: 0x38, CapsLock: 0x39,
  F1: 0x3a, F2: 0x3b, F3: 0x3c, F4: 0x3d, F5: 0x3e, F6: 0x3f,
  F7: 0x40, F8: 0x41, F9: 0x42, F10: 0x43, F11: 0x44, F12: 0x45,
  PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48, Insert: 0x49,
  Home: 0x4a, PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e,
  Right: 0x4f, Left: 0x50, Down: 0x51, Up: 0x52,
  NumLock: 0x53, KpSlash: 0x54, KpAsterisk: 0x55, KpMinus: 0x56,
  KpPlus: 0x57, KpEnter: 0x58,
  Kp1: 0x59, Kp2: 0x5a, Kp3: 0x5b, Kp4: 0x5c, Kp5: 0x5d,
  Kp6: 0x5e, Kp7: 0x5f, Kp8: 0x60, Kp9: 0x61, Kp0: 0x62, KpDot: 0x63,
  NonusBackslash: 0x64, Application: 0x65, KbPower: 0x66, KpEqual: 0x67,
  F13: 0x68, F14: 0x69, F15: 0x6a, F16: 0x6b, F17: 0x6c, F18: 0x6d,
  F19: 0x6e, F20: 0x6f, F21: 0x70, F22: 0x71, F23: 0x72, F24: 0x73,
  Language1: 0x90, Language2: 0x91,
  LCtrl: 0xe0, LShift: 0xe1, LAlt: 0xe2, LGui: 0xe3,
  RCtrl: 0xe4, RShift: 0xe5, RAlt: 0xe6, RGui: 0xe7,
};

const BYTE_TO_HID_KEYCODE = new Map<number, HidKeyCode>();
for (const [name, byte] of Object.entries(HID_KEYCODE_TO_BYTE)) {
  if (byte !== undefined && !BYTE_TO_HID_KEYCODE.has(byte)) {
    BYTE_TO_HID_KEYCODE.set(byte, name as HidKeyCode);
  }
}

/** Consumer page (0x0C) usage IDs for RMK `ConsumerKey` and compatibility `HidKeyCode` variants. */
const CONSUMER_KEY_TO_USAGE_ID: Partial<Record<ConsumerKey, number>> = {
  BrightnessUp: 0x6f,
  BrightnessDown: 0x70,
  Play: 0xb0,
  Pause: 0xb1,
  Record: 0xb2,
  FastForward: 0xb3,
  Rewind: 0xb4,
  NextTrack: 0xb5,
  PrevTrack: 0xb6,
  StopPlay: 0xb7,
  Eject: 0xb8,
  PlayPause: 0xcd,
  Mute: 0xe2,
  VolumeIncrement: 0xe9,
  VolumeDecrement: 0xea,
};

const USAGE_ID_TO_CONSUMER_KEY = new Map<number, ConsumerKey>();
for (const [name, id] of Object.entries(CONSUMER_KEY_TO_USAGE_ID)) {
  if (id !== undefined) USAGE_ID_TO_CONSUMER_KEY.set(id, name as ConsumerKey);
}

const HID_PSEUDO_CONSUMER: Partial<Record<HidKeyCode, number>> = {
  AudioMute: 0xe2,
  AudioVolUp: 0xe9,
  AudioVolDown: 0xea,
  MediaNextTrack: 0xb5,
  MediaPrevTrack: 0xb6,
  MediaPlayPause: 0xcd,
  MediaStop: 0xb7,
  MediaFastForward: 0xb3,
  MediaRewind: 0xb4,
  BrightnessUp: 0x6f,
  BrightnessDown: 0x70,
};

const HID_MOUSE_BUTTON: Partial<Record<HidKeyCode, number>> = {
  MouseBtn1: 1,
  MouseBtn2: 2,
  MouseBtn3: 4,
  MouseBtn4: 8,
  MouseBtn5: 16,
};

const MOUSE_BUTTON_TO_HID: Record<number, HidKeyCode> = {
  1: "MouseBtn1",
  2: "MouseBtn2",
  4: "MouseBtn3",
  8: "MouseBtn4",
  16: "MouseBtn5",
};

export function emptyModifiers(): ModifierCombination {
  return {
    left_ctrl: false,
    left_shift: false,
    left_alt: false,
    left_gui: false,
    right_ctrl: false,
    right_shift: false,
    right_alt: false,
    right_gui: false,
  };
}

export function modifiersToMask(mods: ModifierCombination): number {
  let mask = 0;
  if (mods.left_ctrl) mask |= 0x01;
  if (mods.left_shift) mask |= 0x02;
  if (mods.left_alt) mask |= 0x04;
  if (mods.left_gui) mask |= 0x08;
  if (mods.right_ctrl) mask |= 0x10;
  if (mods.right_shift) mask |= 0x20;
  if (mods.right_alt) mask |= 0x40;
  if (mods.right_gui) mask |= 0x80;
  return mask;
}

export function maskToModifiers(mask: number): ModifierCombination {
  return {
    left_ctrl: (mask & 0x01) !== 0,
    left_shift: (mask & 0x02) !== 0,
    left_alt: (mask & 0x04) !== 0,
    left_gui: (mask & 0x08) !== 0,
    right_ctrl: (mask & 0x10) !== 0,
    right_shift: (mask & 0x20) !== 0,
    right_alt: (mask & 0x40) !== 0,
    right_gui: (mask & 0x80) !== 0,
  };
}

function primaryModifierUsage(mods: ModifierCombination): number {
  if (mods.left_ctrl) return (0x07 << 16) | 0xe0;
  if (mods.left_shift) return (0x07 << 16) | 0xe1;
  if (mods.left_alt) return (0x07 << 16) | 0xe2;
  if (mods.left_gui) return (0x07 << 16) | 0xe3;
  if (mods.right_ctrl) return (0x07 << 16) | 0xe4;
  if (mods.right_shift) return (0x07 << 16) | 0xe5;
  if (mods.right_alt) return (0x07 << 16) | 0xe6;
  if (mods.right_gui) return (0x07 << 16) | 0xe7;
  return 0;
}

function hidKeyCodeToUsage(
  key: HidKeyCode,
  extraByteMap?: Map<HidKeyCode, number>
): number {
  const consumer = HID_PSEUDO_CONSUMER[key];
  if (consumer !== undefined) {
    return (0x0c << 16) | consumer;
  }
  const byte = HID_KEYCODE_TO_BYTE[key] ?? extraByteMap?.get(key);
  if (byte !== undefined && byte !== 0) {
    return (0x07 << 16) | byte;
  }
  return 0;
}

function actionToHidUsage(
  action: Action,
  extraByteMap?: Map<HidKeyCode, number>
): number {
  if (action === "No" || action === "TriLayerLower" || action === "TriLayerUpper") {
    return 0;
  }
  if ("Key" in action) {
    if ("Hid" in action.Key) {
      return hidKeyCodeToUsage(action.Key.Hid, extraByteMap);
    }
    if ("Consumer" in action.Key) {
      const id = CONSUMER_KEY_TO_USAGE_ID[action.Key.Consumer];
      return id !== undefined ? (0x0c << 16) | id : 0;
    }
    return 0;
  }
  if ("KeyWithModifier" in action) {
    const [hid, mods] = action.KeyWithModifier;
    const base = hidKeyCodeToUsage(hid, extraByteMap);
    return base ? encodeHidUsageWithMods(base, modifiersToMask(mods)) : 0;
  }
  if ("Modifier" in action) {
    return primaryModifierUsage(action.Modifier);
  }
  return 0;
}

/**
 * Project a Rynk `KeyAction` into VMK Studio's shared `BehaviorBinding` so the
 * existing visual keycap canvas, icons, tooltips, and snapshot diffing work seamlessly.
 */
export function rynkKeyActionToBehaviorBinding(
  ka: KeyAction,
  extraByteMap?: Map<HidKeyCode, number>
): BehaviorBinding {
  if (ka === "No") {
    return { behaviorId: RYNK_BEHAVIOR_ID.NONE, param1: 0, param2: 0 };
  }
  if (ka === "Transparent") {
    return { behaviorId: RYNK_BEHAVIOR_ID.TRANSPARENT, param1: 0, param2: 0 };
  }
  if ("Morse" in ka) {
    return { behaviorId: RYNK_BEHAVIOR_ID.MORSE, param1: ka.Morse, param2: 0 };
  }
  if ("Tap" in ka) {
    const inner = rynkActionToBehaviorBinding(ka.Tap, extraByteMap);
    if (inner.behaviorId === RYNK_BEHAVIOR_ID.KEY_PRESS) {
      return { behaviorId: RYNK_BEHAVIOR_ID.TAP, param1: inner.param1, param2: 0 };
    }
    return inner;
  }
  if ("TapHold" in ka) {
    const [tap, hold, profile] = ka.TapHold;
    const tapUsage = actionToHidUsage(tap, extraByteMap);
    if (typeof hold === "object" && hold !== null && "Modifier" in hold && tapUsage) {
      return {
        behaviorId: RYNK_BEHAVIOR_ID.MOD_TAP,
        param1: primaryModifierUsage(hold.Modifier),
        param2: tapUsage,
      };
    }
    if (typeof hold === "object" && hold !== null && "LayerOn" in hold && tapUsage) {
      return {
        behaviorId: RYNK_BEHAVIOR_ID.LAYER_TAP,
        param1: hold.LayerOn,
        param2: tapUsage,
      };
    }
    return {
      behaviorId: RYNK_BEHAVIOR_ID.TAP_HOLD,
      param1: tapUsage,
      param2: profile,
    };
  }
  return rynkActionToBehaviorBinding(ka.Single, extraByteMap);
}

function rynkActionToBehaviorBinding(
  action: Action,
  extraByteMap?: Map<HidKeyCode, number>
): BehaviorBinding {
  if (action === "No") {
    return { behaviorId: RYNK_BEHAVIOR_ID.NONE, param1: 0, param2: 0 };
  }
  if (action === "TriLayerLower") {
    return { behaviorId: RYNK_BEHAVIOR_ID.TRI_LAYER_LOWER, param1: 0, param2: 0 };
  }
  if (action === "TriLayerUpper") {
    return { behaviorId: RYNK_BEHAVIOR_ID.TRI_LAYER_UPPER, param1: 0, param2: 0 };
  }
  if ("Key" in action) {
    if ("Hid" in action.Key) {
      const mouseBtn = HID_MOUSE_BUTTON[action.Key.Hid];
      if (mouseBtn !== undefined) {
        return {
          behaviorId: RYNK_BEHAVIOR_ID.MOUSE_KEY_PRESS,
          param1: mouseBtn,
          param2: 0,
        };
      }
      return {
        behaviorId: RYNK_BEHAVIOR_ID.KEY_PRESS,
        param1: hidKeyCodeToUsage(action.Key.Hid, extraByteMap),
        param2: 0,
      };
    }
    if ("Consumer" in action.Key) {
      const id = CONSUMER_KEY_TO_USAGE_ID[action.Key.Consumer] ?? 0;
      return {
        behaviorId: RYNK_BEHAVIOR_ID.KEY_PRESS,
        param1: id ? (0x0c << 16) | id : 0,
        param2: 0,
      };
    }
    if ("SystemControl" in action.Key) {
      return {
        behaviorId: RYNK_BEHAVIOR_ID.SYSTEM_CONTROL,
        param1: 0,
        param2: 0,
      };
    }
  }
  if ("KeyWithModifier" in action) {
    const [hid, mods] = action.KeyWithModifier;
    const base = hidKeyCodeToUsage(hid, extraByteMap);
    return {
      behaviorId: RYNK_BEHAVIOR_ID.KEY_PRESS,
      param1: base ? encodeHidUsageWithMods(base, modifiersToMask(mods)) : 0,
      param2: 0,
    };
  }
  if ("Modifier" in action) {
    return {
      behaviorId: RYNK_BEHAVIOR_ID.KEY_PRESS,
      param1: primaryModifierUsage(action.Modifier),
      param2: modifiersToMask(action.Modifier),
    };
  }
  if ("LayerOn" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.MOMENTARY_LAYER, param1: action.LayerOn, param2: 0 };
  }
  if ("LayerToggleOnly" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.TO_LAYER, param1: action.LayerToggleOnly, param2: 0 };
  }
  if ("LayerToggle" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.TOGGLE_LAYER, param1: action.LayerToggle, param2: 0 };
  }
  if ("OneShotLayer" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.STICKY_LAYER, param1: action.OneShotLayer, param2: 0 };
  }
  if ("OneShotKey" in action) {
    return {
      behaviorId: RYNK_BEHAVIOR_ID.STICKY_KEY,
      param1: hidKeyCodeToUsage(action.OneShotKey, extraByteMap),
      param2: 0,
    };
  }
  if ("OneShotModifier" in action) {
    return {
      behaviorId: RYNK_BEHAVIOR_ID.ONE_SHOT_MOD,
      param1: primaryModifierUsage(action.OneShotModifier),
      param2: modifiersToMask(action.OneShotModifier),
    };
  }
  if ("LayerOff" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.LAYER_OFF, param1: action.LayerOff, param2: 0 };
  }
  if ("DefaultLayer" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.DEFAULT_LAYER, param1: action.DefaultLayer, param2: 0 };
  }
  if ("PersistentDefaultLayer" in action) {
    return {
      behaviorId: RYNK_BEHAVIOR_ID.PERSISTENT_DEFAULT_LAYER,
      param1: action.PersistentDefaultLayer,
      param2: 0,
    };
  }
  if ("LayerOnWithModifier" in action) {
    return {
      behaviorId: RYNK_BEHAVIOR_ID.LAYER_WITH_MOD,
      param1: action.LayerOnWithModifier[0],
      param2: modifiersToMask(action.LayerOnWithModifier[1]),
    };
  }
  if ("TriggerMacro" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.MACRO, param1: action.TriggerMacro, param2: 0 };
  }
  if ("User" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.USER, param1: action.User, param2: 0 };
  }
  if ("Light" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.LIGHT, param1: 0, param2: 0 };
  }
  if ("Steno" in action) {
    return { behaviorId: RYNK_BEHAVIOR_ID.STENO, param1: 0, param2: 0 };
  }
  if ("Special" in action) {
    if (action.Special === "GraveEscape") {
      return { behaviorId: RYNK_BEHAVIOR_ID.GRAVE_ESCAPE, param1: 0, param2: 0 };
    }
    return { behaviorId: RYNK_BEHAVIOR_ID.KEY_REPEAT, param1: 0, param2: 0 };
  }
  if ("KeyboardControl" in action) {
    switch (action.KeyboardControl) {
      case "Bootloader":
        return { behaviorId: RYNK_BEHAVIOR_ID.BOOTLOADER, param1: 0, param2: 0 };
      case "Reboot":
        return { behaviorId: RYNK_BEHAVIOR_ID.RESET, param1: 0, param2: 0 };
      case "ClearEeprom":
        return { behaviorId: RYNK_BEHAVIOR_ID.CLEAR_STORAGE, param1: 0, param2: 0 };
      case "CapsWordToggle":
        return { behaviorId: RYNK_BEHAVIOR_ID.CAPS_WORD, param1: 0, param2: 0 };
      case "SwapCtrlGuiToggle":
      case "SwapCtrlGuiOn":
      case "SwapCtrlGuiOff":
        return { behaviorId: RYNK_BEHAVIOR_ID.CG_TOGGLE, param1: 0, param2: 0 };
      case "ComboOn":
      case "ComboOff":
      case "ComboToggle":
        return { behaviorId: RYNK_BEHAVIOR_ID.COMBO_CONTROL, param1: 0, param2: 0 };
    }
  }
  return { behaviorId: RYNK_BEHAVIOR_ID.NONE, param1: 0, param2: 0 };
}

/**
 * Convert a `BehaviorBinding` (e.g. from a saved snapshot restore) back into a Rynk `KeyAction`.
 */
export function behaviorBindingToRynkKeyAction(
  binding: BehaviorBinding,
  extraByteToName?: Map<number, HidKeyCode>
): KeyAction {
  const usageToHid = (usage: number): { hid?: HidKeyCode; consumer?: ConsumerKey; modMask: number } => {
    const decoded = decodeHidUsageWithMods(usage);
    if (decoded.page === 0x0c) {
      return { consumer: USAGE_ID_TO_CONSUMER_KEY.get(decoded.id), modMask: decoded.modMask };
    }
    const hid = BYTE_TO_HID_KEYCODE.get(decoded.id) ?? extraByteToName?.get(decoded.id);
    return { hid, modMask: decoded.modMask };
  };

  switch (binding.behaviorId) {
    case RYNK_BEHAVIOR_ID.NONE:
      return "No";
    case RYNK_BEHAVIOR_ID.TRANSPARENT:
      return "Transparent";
    case RYNK_BEHAVIOR_ID.KEY_PRESS: {
      const { hid, consumer, modMask } = usageToHid(binding.param1);
      if (consumer) return { Single: { Key: { Consumer: consumer } } };
      if (hid) {
        if (modMask !== 0) {
          return { Single: { KeyWithModifier: [hid, maskToModifiers(modMask)] } };
        }
        return { Single: { Key: { Hid: hid } } };
      }
      return "No";
    }
    case RYNK_BEHAVIOR_ID.MOUSE_KEY_PRESS: {
      const hid = MOUSE_BUTTON_TO_HID[binding.param1] ?? "MouseBtn1";
      return { Single: { Key: { Hid: hid } } };
    }
    case RYNK_BEHAVIOR_ID.MOD_TAP: {
      const hold = usageToHid(binding.param1);
      const tap = usageToHid(binding.param2);
      const holdMod = hold.hid ? modifierFromHidKeyCode(hold.hid) : emptyModifiers();
      const tapAction: Action = tap.hid
        ? tap.modMask
          ? { KeyWithModifier: [tap.hid, maskToModifiers(tap.modMask)] }
          : { Key: { Hid: tap.hid } }
        : "No";
      return { TapHold: [tapAction, { Modifier: holdMod }, 255] };
    }
    case RYNK_BEHAVIOR_ID.LAYER_TAP: {
      const tap = usageToHid(binding.param2);
      const tapAction: Action = tap.hid ? { Key: { Hid: tap.hid } } : "No";
      return { TapHold: [tapAction, { LayerOn: binding.param1 & 0xff }, 255] };
    }
    case RYNK_BEHAVIOR_ID.MOMENTARY_LAYER:
      return { Single: { LayerOn: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.TO_LAYER:
      return { Single: { LayerToggleOnly: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.TOGGLE_LAYER:
      return { Single: { LayerToggle: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.STICKY_LAYER:
      return { Single: { OneShotLayer: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.STICKY_KEY: {
      const { hid } = usageToHid(binding.param1);
      return hid ? { Single: { OneShotKey: hid } } : "No";
    }
    case RYNK_BEHAVIOR_ID.LAYER_OFF:
      return { Single: { LayerOff: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.DEFAULT_LAYER:
      return { Single: { DefaultLayer: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.PERSISTENT_DEFAULT_LAYER:
      return { Single: { PersistentDefaultLayer: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.TRI_LAYER_LOWER:
      return { Single: "TriLayerLower" };
    case RYNK_BEHAVIOR_ID.TRI_LAYER_UPPER:
      return { Single: "TriLayerUpper" };
    case RYNK_BEHAVIOR_ID.MACRO:
      return { Single: { TriggerMacro: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.MORSE:
      return { Morse: binding.param1 & 0xff };
    case RYNK_BEHAVIOR_ID.USER:
      return { Single: { User: binding.param1 & 0xff } };
    case RYNK_BEHAVIOR_ID.BOOTLOADER:
      return { Single: { KeyboardControl: "Bootloader" } };
    case RYNK_BEHAVIOR_ID.RESET:
      return { Single: { KeyboardControl: "Reboot" } };
    case RYNK_BEHAVIOR_ID.CLEAR_STORAGE:
      return { Single: { KeyboardControl: "ClearEeprom" } };
    case RYNK_BEHAVIOR_ID.CAPS_WORD:
      return { Single: { KeyboardControl: "CapsWordToggle" } };
    case RYNK_BEHAVIOR_ID.CG_TOGGLE:
      return { Single: { KeyboardControl: "SwapCtrlGuiToggle" } };
    case RYNK_BEHAVIOR_ID.GRAVE_ESCAPE:
      return { Single: { Special: "GraveEscape" } };
    case RYNK_BEHAVIOR_ID.KEY_REPEAT:
      return { Single: { Special: "Repeat" } };
    case RYNK_BEHAVIOR_ID.ONE_SHOT_MOD:
      return { Single: { OneShotModifier: maskToModifiers(binding.param2) } };
    case RYNK_BEHAVIOR_ID.LAYER_WITH_MOD:
      return {
        Single: { LayerOnWithModifier: [binding.param1 & 0xff, maskToModifiers(binding.param2)] },
      };
    default:
      return "No";
  }
}

export function modifierFromHidKeyCode(key: HidKeyCode): ModifierCombination {
  const m = emptyModifiers();
  switch (key) {
    case "LCtrl":
      m.left_ctrl = true;
      break;
    case "LShift":
      m.left_shift = true;
      break;
    case "LAlt":
      m.left_alt = true;
      break;
    case "LGui":
      m.left_gui = true;
      break;
    case "RCtrl":
      m.right_ctrl = true;
      break;
    case "RShift":
      m.right_shift = true;
      break;
    case "RAlt":
      m.right_alt = true;
      break;
    case "RGui":
      m.right_gui = true;
      break;
  }
  return m;
}

/** Human-readable summary of a Rynk `KeyAction` for tooltips and inspector headers. */
export function formatRynkKeyActionSummary(ka: KeyAction): string {
  if (ka === "No") return "None";
  if (ka === "Transparent") return "Transparent";
  if ("Morse" in ka) return `Morse #${ka.Morse}`;
  if ("Tap" in ka) return `Tap(${formatRynkActionSummary(ka.Tap)})`;
  if ("TapHold" in ka) {
    const [tap, hold, profile] = ka.TapHold;
    const profSuffix = profile === 255 ? "" : ` [profile ${profile}]`;
    return `TapHold(tap=${formatRynkActionSummary(tap)}, hold=${formatRynkActionSummary(hold)})${profSuffix}`;
  }
  return formatRynkActionSummary(ka.Single);
}

export function formatRynkActionSummary(action: Action): string {
  if (action === "No") return "No";
  if (action === "TriLayerLower") return "TriLayer Lower";
  if (action === "TriLayerUpper") return "TriLayer Upper";
  if ("Key" in action) {
    if ("Hid" in action.Key) return action.Key.Hid;
    if ("Consumer" in action.Key) return `Consumer::${action.Key.Consumer}`;
    return `Sys::${action.Key.SystemControl}`;
  }
  if ("KeyWithModifier" in action) {
    const [hid, mods] = action.KeyWithModifier;
    const modStr = formatModifierSummary(mods);
    return modStr ? `${modStr}+${hid}` : hid;
  }
  if ("Modifier" in action) return `Mod(${formatModifierSummary(action.Modifier) || "None"})`;
  if ("LayerOn" in action) return `MO(${action.LayerOn})`;
  if ("LayerOff" in action) return `LayerOff(${action.LayerOff})`;
  if ("LayerToggle" in action) return `TG(${action.LayerToggle})`;
  if ("LayerToggleOnly" in action) return `TO(${action.LayerToggleOnly})`;
  if ("DefaultLayer" in action) return `DF(${action.DefaultLayer})`;
  if ("PersistentDefaultLayer" in action) return `PDF(${action.PersistentDefaultLayer})`;
  if ("LayerOnWithModifier" in action) {
    return `LM(${action.LayerOnWithModifier[0]}, ${formatModifierSummary(action.LayerOnWithModifier[1])})`;
  }
  if ("OneShotLayer" in action) return `OSL(${action.OneShotLayer})`;
  if ("OneShotModifier" in action) return `OSM(${formatModifierSummary(action.OneShotModifier)})`;
  if ("OneShotKey" in action) return `OSK(${action.OneShotKey})`;
  if ("TriggerMacro" in action) return `Macro(${action.TriggerMacro})`;
  if ("KeyboardControl" in action) return `KbCtrl::${action.KeyboardControl}`;
  if ("Light" in action) return `Light::${action.Light}`;
  if ("Special" in action) return `Special::${action.Special}`;
  if ("User" in action) return `User(${action.User})`;
  if ("Steno" in action) return `Steno::${action.Steno}`;
  return "Unknown";
}

export function formatModifierSummary(mods: ModifierCombination): string {
  const parts: string[] = [];
  if (mods.left_ctrl) parts.push("LCtrl");
  if (mods.left_shift) parts.push("LShift");
  if (mods.left_alt) parts.push("LAlt");
  if (mods.left_gui) parts.push("LGui");
  if (mods.right_ctrl) parts.push("RCtrl");
  if (mods.right_shift) parts.push("RShift");
  if (mods.right_alt) parts.push("RAlt");
  if (mods.right_gui) parts.push("RGui");
  return parts.join("+");
}

export interface ProjectedRynkLayout {
  physicalLayout: PhysicalLayout;
  matrixPositions: Array<{ row: number; col: number }>;
}

/**
 * Standard beekeeb Toucan 2 42-key split coordinates (in 1u top-left units),
 * matching `config/toucan.json` and `isToucanSplitLayout` in `toucanLayout.ts`.
 */
const TOUCAN_42_FALLBACK_KEYS: Array<{
  row: number;
  col: number;
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
}> = [
  // Row 0
  { row: 0, col: 0, x: 0, y: 0.375 },
  { row: 0, col: 1, x: 1, y: 0.375 },
  { row: 0, col: 2, x: 2, y: 0.125 },
  { row: 0, col: 3, x: 3, y: 0 },
  { row: 0, col: 4, x: 4, y: 0.125 },
  { row: 0, col: 5, x: 5, y: 0.25 },
  { row: 0, col: 6, x: 8, y: 0.25 },
  { row: 0, col: 7, x: 9, y: 0.125 },
  { row: 0, col: 8, x: 10, y: 0 },
  { row: 0, col: 9, x: 11, y: 0.125 },
  { row: 0, col: 10, x: 12, y: 0.375 },
  { row: 0, col: 11, x: 13, y: 0.375 },
  // Row 1
  { row: 1, col: 0, x: 0, y: 1.375 },
  { row: 1, col: 1, x: 1, y: 1.375 },
  { row: 1, col: 2, x: 2, y: 1.125 },
  { row: 1, col: 3, x: 3, y: 1 },
  { row: 1, col: 4, x: 4, y: 1.125 },
  { row: 1, col: 5, x: 5, y: 1.25 },
  { row: 1, col: 6, x: 8, y: 1.25 },
  { row: 1, col: 7, x: 9, y: 1.125 },
  { row: 1, col: 8, x: 10, y: 1 },
  { row: 1, col: 9, x: 11, y: 1.125 },
  { row: 1, col: 10, x: 12, y: 1.375 },
  { row: 1, col: 11, x: 13, y: 1.375 },
  // Row 2
  { row: 2, col: 0, x: 0, y: 2.375 },
  { row: 2, col: 1, x: 1, y: 2.375 },
  { row: 2, col: 2, x: 2, y: 2.125 },
  { row: 2, col: 3, x: 3, y: 2 },
  { row: 2, col: 4, x: 4, y: 2.125 },
  { row: 2, col: 5, x: 5, y: 2.25 },
  { row: 2, col: 6, x: 8, y: 2.25 },
  { row: 2, col: 7, x: 9, y: 2.125 },
  { row: 2, col: 8, x: 10, y: 2 },
  { row: 2, col: 9, x: 11, y: 2.125 },
  { row: 2, col: 10, x: 12, y: 2.375 },
  { row: 2, col: 11, x: 13, y: 2.375 },
  // Row 3 (6 thumbs: cols 3..8)
  { row: 3, col: 3, x: 3.7, y: 3.3 },
  { row: 3, col: 4, x: 4.8, y: 3.45 },
  { row: 3, col: 5, x: 5.9, y: 3.75 },
  { row: 3, col: 6, x: 7.5, y: 3.75 },
  { row: 3, col: 7, x: 8.6, y: 3.45 },
  { row: 3, col: 8, x: 9.7, y: 3.3 },
];

/**
 * Convert `LayoutInfo` returned by Rynk's `GetLayout` into VMK Studio `PhysicalLayout`s
 * plus per-key `(row, col)` matrix mappings.
 *
 * `rmk-config` encodes `Key.rect` with CENTER coordinates `(x, y)` and size `(w, h)`,
 * while `PhysicalLayout` uses TOP-LEFT centi-units (`* 100`).
 *
 * If the firmware was built without `[layout].map` (`variants.length === 0`),
 * generates a fallback matrix layout (and a Toucan 2 42-key variant when appropriate).
 */
export function buildRynkProjectedLayouts(
  layoutInfo: LayoutInfo | null,
  caps: DeviceCapabilities,
  deviceInfo?: DeviceInfo | null,
  flatActions?: KeyAction[]
): { layouts: ProjectedRynkLayout[]; activeLayoutIndex: number } {
  if (layoutInfo && layoutInfo.variants.length > 0) {
    const layouts: ProjectedRynkLayout[] = layoutInfo.variants.map((variant, idx) => {
      let minX = Infinity;
      let minY = Infinity;
      for (const k of variant.keys) {
        const left = k.rect.x - k.rect.w / 2;
        const top = k.rect.y - k.rect.h / 2;
        if (left < minX) minX = left;
        if (top < minY) minY = top;
      }
      const shiftX = Number.isFinite(minX) && minX < 0 ? -minX : 0;
      const shiftY = Number.isFinite(minY) && minY < 0 ? -minY : 0;

      const keys = variant.keys.map((k) => {
        const cx = k.rect.x + shiftX;
        const cy = k.rect.y + shiftY;
        return {
          x: Math.round((cx - k.rect.w / 2) * 100),
          y: Math.round((cy - k.rect.h / 2) * 100),
          width: Math.round(k.rect.w * 100),
          height: Math.round(k.rect.h * 100),
          r: Math.round(k.r * 100),
          rx: Math.round(cx * 100),
          ry: Math.round(cy * 100),
        };
      });
      return {
        physicalLayout: {
          name: variant.name || `Layout ${idx + 1}`,
          keys,
        },
        matrixPositions: variant.keys.map((k) => ({ row: k.row, col: k.col })),
      };
    });

    const activeLayoutIndex =
      layoutInfo.default_variant < layouts.length ? layoutInfo.default_variant : 0;
    return { layouts, activeLayoutIndex };
  }

  // Fallback when firmware serves an empty layout blob (no `[layout].map`).
  const matrixKeys: PhysicalLayout["keys"] = [];
  const matrixPositions: Array<{ row: number; col: number }> = [];
  for (let row = 0; row < caps.num_rows; row += 1) {
    for (let col = 0; col < caps.num_cols; col += 1) {
      matrixKeys.push({
        x: col * 100,
        y: row * 100,
        width: 100,
        height: 100,
        r: 0,
        rx: 0,
        ry: 0,
      });
      matrixPositions.push({ row, col });
    }
  }
  const matrixLayout: ProjectedRynkLayout = {
    physicalLayout: {
      name: `Matrix (${caps.num_rows}x${caps.num_cols})`,
      keys: matrixKeys,
    },
    matrixPositions,
  };

  // Offer Toucan 2 42-key visual layout alongside full matrix when a 4x12 Toucan/VMK device
  // has no embedded `[layout].map` blob yet.
  const looksLikeToucan =
    caps.num_rows === 4 &&
    caps.num_cols === 12 &&
    (Boolean(deviceInfo?.product_name && /toucan|vmk/i.test(deviceInfo.product_name)) ||
      (flatActions !== undefined &&
        flatActions.length >= 48 &&
        [36, 37, 38, 45, 46, 47].every((idx) => flatActions[idx] === "No")));

  if (looksLikeToucan) {
    const toucanLayout: ProjectedRynkLayout = {
      physicalLayout: {
        name: "Toucan 2 (42-key)",
        keys: TOUCAN_42_FALLBACK_KEYS.map((k) => ({
          x: Math.round(k.x * 100),
          y: Math.round(k.y * 100),
          width: Math.round((k.w ?? 1) * 100),
          height: Math.round((k.h ?? 1) * 100),
          r: Math.round((k.r ?? 0) * 100),
          rx: 0,
          ry: 0,
        })),
      },
      matrixPositions: TOUCAN_42_FALLBACK_KEYS.map((k) => ({ row: k.row, col: k.col })),
    };
    return { layouts: [toucanLayout, matrixLayout], activeLayoutIndex: 0 };
  }

  return { layouts: [matrixLayout], activeLayoutIndex: 0 };
}

/**
 * Project a flat row-major, layer-major Rynk keymap (`num_layers * num_rows * num_cols`)
 * onto a chosen layout variant's `(row, col)` key positions.
 */
export function projectRynkKeymap(
  flatActions: KeyAction[],
  caps: DeviceCapabilities,
  projectedLayout: ProjectedRynkLayout,
  extraByteMap?: Map<HidKeyCode, number>,
  layerNames?: string[]
): Keymap {
  const rows = caps.num_rows;
  const cols = caps.num_cols;
  const layerStride = rows * cols;
  const layers = [];

  for (let layer = 0; layer < caps.num_layers; layer += 1) {
    const bindings: BehaviorBinding[] = projectedLayout.matrixPositions.map(({ row, col }) => {
      const flatIndex = layer * layerStride + row * cols + col;
      const action = flatActions[flatIndex] ?? "No";
      return rynkKeyActionToBehaviorBinding(action, extraByteMap);
    });
    layers.push({
      id: layer,
      name: layerNames?.[layer] || `Layer ${layer}`,
      bindings,
    });
  }

  return {
    layers,
    availableLayers: 0,
    maxLayerNameLength: 0,
  };
}

export const RYNK_KEYBOARD_ACTIONS: KeyboardAction[] = [
  "Bootloader",
  "Reboot",
  "ClearEeprom",
  "CapsWordToggle",
  "SwapCtrlGuiToggle",
  "SwapCtrlGuiOn",
  "SwapCtrlGuiOff",
  "ComboToggle",
  "ComboOn",
  "ComboOff",
];

export const RYNK_SPECIAL_KEYS: SpecialKey[] = ["GraveEscape", "Repeat"];

export const RYNK_LIGHT_ACTIONS: LightAction[] = [
  "RgbTog",
  "RgbModeForward",
  "RgbModeReverse",
  "RgbHui",
  "RgbHud",
  "RgbSai",
  "RgbSad",
  "RgbVai",
  "RgbVad",
  "RgbSpi",
  "RgbSpd",
  "BacklightToggle",
  "BacklightOn",
  "BacklightOff",
  "BacklightUp",
  "BacklightDown",
  "BacklightStep",
  "BacklightToggleBreathing",
];

export const RYNK_FALLBACK_SYSTEM_CONTROL_KEYS: SystemControlKey[] = [
  "PowerDown",
  "Sleep",
  "WakeUp",
  "Restart",
];

export const RYNK_FALLBACK_CONSUMER_KEYS: ConsumerKey[] = [
  "VolumeIncrement",
  "VolumeDecrement",
  "Mute",
  "PlayPause",
  "NextTrack",
  "PrevTrack",
  "StopPlay",
  "BrightnessUp",
  "BrightnessDown",
  "Play",
  "Pause",
  "FastForward",
  "Rewind",
  "Eject",
  "Calculator",
  "LocalBrowser",
  "Lock",
  "Search",
  "Home",
  "Back",
  "Forward",
  "Refresh",
];

export function isProtectedRynkKeyAction(ka: KeyAction): {
  protected: boolean;
  kind: "safety" | "custom" | "stock";
  reason?: string;
} {
  if (ka === "No" || ka === "Transparent") {
    return { protected: false, kind: "stock" };
  }
  if ("Morse" in ka) {
    return {
      protected: true,
      kind: "custom",
      reason: `Morse action #${ka.Morse} references a custom tap/hold pattern slot.`,
    };
  }
  const checkAction = (a: Action): { protected: boolean; kind: "safety" | "custom" | "stock"; reason?: string } => {
    if (typeof a !== "object" || a === null) {
      return { protected: false, kind: "stock" };
    }
    if ("KeyboardControl" in a) {
      if (
        a.KeyboardControl === "Bootloader" ||
        a.KeyboardControl === "Reboot" ||
        a.KeyboardControl === "ClearEeprom"
      ) {
        return {
          protected: true,
          kind: "safety",
          reason: `Safety action (${a.KeyboardControl}) is protected against accidental overwrite.`,
        };
      }
      if (
        a.KeyboardControl === "SwapCtrlGuiToggle" ||
        a.KeyboardControl === "SwapCtrlGuiOn" ||
        a.KeyboardControl === "SwapCtrlGuiOff"
      ) {
        return {
          protected: true,
          kind: "custom",
          reason: `Custom VMK Ctrl/GUI swap action (${a.KeyboardControl}) is protected.`,
        };
      }
    }
    if ("User" in a) {
      return {
        protected: true,
        kind: "custom",
        reason: `Firmware User(${a.User}) action (e.g. BLE profile / split / output control) is protected.`,
      };
    }
    return { protected: false, kind: "stock" };
  };

  if ("Single" in ka) return checkAction(ka.Single);
  if ("Tap" in ka) return checkAction(ka.Tap);
  if ("TapHold" in ka) {
    const tapCheck = checkAction(ka.TapHold[0]);
    if (tapCheck.protected) return tapCheck;
    return checkAction(ka.TapHold[1]);
  }
  return { protected: false, kind: "stock" };
}
