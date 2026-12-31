interface Window {
  api?: import('../../preload/chat-models').ModelAPI & {
    openCompanionSocket: typeof import('../../preload/companion-socket').openCompanionSocket
    onCompanionLocked: (callback: (paused: boolean) => void) => () => void
    onRenderVisibility: (callback: (visible: boolean) => void) => () => void
    setDisconnectedMode: (disconnected: boolean) => void
    setIgnoreMouseEvents: (ignore: boolean) => void
    toggleForceIgnoreMouse: () => void
    onForceIgnoreMouseChanged: (callback: (isForced: boolean) => void) => void
    onModeChanged: (callback: (mode: 'pet' | 'window') => void) => void
    showContextMenu: (x?: number, y?: number) => void
    onMicToggle: (callback: () => void) => void
    onInterrupt: (callback: () => void) => void
    updateComponentHover: (componentId: string, isHovering: boolean) => void
    onToggleInputSubtitle: (callback: () => void) => void
    onToggleScrollToResize: (callback: () => void) => void
    onPetInteraction: (callback: (name: string, data: unknown) => void) => () => void
    onSwitchCharacter: (callback: (filename: string) => void) => void
    setMode: (mode: 'window' | 'pet') => void
    getConfigFiles: () => Promise<any>
    updateConfigFiles: (files: any[]) => void
    getLibsPath: () => Promise<string>
    updateMenuState: (state: {
      micEnabled?: boolean;
      scrollToResize?: boolean;
      inputSubtitleVisible?: boolean;
      forceIgnoreMouse?: boolean;
      currentCharacter?: string;
    }) => void
  }
}

// Live2D Cubism Core types (loaded dynamically)
declare namespace Live2DCubismCore {
  type csmVersion = number;
  type csmMocVersion = number;
  type csmParameterType = number;
  const AlignofMoc: number;
  const AlignofModel: number;
  const MocVersion_Unknown: number;
  const MocVersion_30: number;
  const MocVersion_33: number;
  const MocVersion_40: number;
  const MocVersion_42: number;
  const MocVersion_50: number;
  const ParameterType_Normal: number;
  const ParameterType_BlendShape: number;
  interface csmLogFunction { (message: string): void; }
  class Version {
    static csmGetVersion(): csmVersion;
    static csmGetLatestMocVersion(): csmMocVersion;
    static csmGetMocVersion(moc: Moc, mocBytes: ArrayBuffer): csmMocVersion;
  }
  class Logging {
    static csmSetLogFunction(handler: csmLogFunction): void;
    static csmGetLogFunction(): csmLogFunction;
  }
  class Memory {
    static initializeAmountOfMemory(size: number): void;
  }
  class Moc {
    hasMocConsistency(mocBytes: ArrayBuffer): number;
    static fromArrayBuffer(buffer: ArrayBuffer): Moc;
    _release(): void;
    _ptr: number;
  }
  class Model {
    parameters: Parameters;
    parts: Parts;
    drawables: Drawables;
    canvasinfo: CanvasInfo;
    static fromMoc(moc: Moc): Model;
    update(): void;
    release(): void;
    _ptr: number;
  }
  class CanvasInfo { [key: string]: any; }
  class Parameters { [key: string]: any; }
  class Parts { [key: string]: any; }
  class Drawables { [key: string]: any; }
  class Utils {
    static hasBlendAdditiveBit(bitfield: number): boolean;
    static hasBlendMultiplicativeBit(bitfield: number): boolean;
    static hasIsDoubleSidedBit(bitfield: number): boolean;
    static hasIsInvertedMaskBit(bitfield: number): boolean;
    static hasIsVisibleBit(bitfield: number): boolean;
    static hasVisibilityDidChangeBit(bitfield: number): boolean;
    static hasOpacityDidChangeBit(bitfield: number): boolean;
    static hasDrawOrderDidChangeBit(bitfield: number): boolean;
    static hasRenderOrderDidChangeBit(bitfield: number): boolean;
    static hasVertexPositionsDidChangeBit(bitfield: number): boolean;
    static hasBlendColorDidChangeBit(bitfield: number): boolean;
  }
}
