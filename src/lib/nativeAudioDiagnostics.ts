export interface NativeAudioDiagnosticsPort {
  isRunning(): boolean;
  sampleRateHz(): number;
  bufferFrames(): number;
  activeVoiceCount(): number;
  currentFrame(): number;
  estimatedLatencyMs(): number;
  xRunCount(): number;
  requestedBufferFrames?(): number;
  framesPerBurst?(): number;
  bufferCapacityFrames?(): number;
  bufferTunerAvailable?(): boolean;
  callbackCount?(): number;
  processedFrames?(): number;
  silenceFrames?(): number;
  callbackFailureCount?(): number;
  streamErrorCount?(): number;
}

export interface NativeAudioDiagnosticsSnapshot {
  estimatedLatencyMs: number | null;
  xRunCount: number | null;
  callbackCount: number | null;
  processedFrames: number | null;
  silenceFrames: number | null;
  callbackFailureCount: number | null;
  streamErrorCount: number | null;
  requestedBufferFrames: number | null;
  framesPerBurst: number | null;
  bufferCapacityFrames: number | null;
  bufferTunerAvailable: boolean | null;
}

export interface NativeAudioBufferConstraint {
  latencyTunerMinimumBufferFrames: number | null;
  latencyTunerMinimumBufferMs: number | null;
  requestedBufferBelowTunerMinimum: boolean | null;
}

/**
 * Oboe LatencyTuner uses two bursts as its minimum buffer. Only show this
 * constraint when the native bridge confirms that the AAudio tuner exists.
 */
export function getNativeAudioBufferConstraint(
  sampleRateHz: number,
  diagnostics: Pick<NativeAudioDiagnosticsSnapshot,
    'requestedBufferFrames' | 'framesPerBurst' | 'bufferTunerAvailable'>,
): NativeAudioBufferConstraint {
  const unavailable: NativeAudioBufferConstraint = {
    latencyTunerMinimumBufferFrames: null,
    latencyTunerMinimumBufferMs: null,
    requestedBufferBelowTunerMinimum: null,
  };
  const framesPerBurst = diagnostics.framesPerBurst;
  if (diagnostics.bufferTunerAvailable !== true ||
      !Number.isSafeInteger(sampleRateHz) || sampleRateHz <= 0 ||
      framesPerBurst === null ||
      !Number.isSafeInteger(framesPerBurst) || framesPerBurst <= 0) {
    return unavailable;
  }

  const minimumFrames = framesPerBurst * 2;
  if (!Number.isSafeInteger(minimumFrames)) return unavailable;
  const requested = diagnostics.requestedBufferFrames;
  const requestedBelow = requested === null ||
      !Number.isSafeInteger(requested) || requested < 0
    ? null
    : requested < minimumFrames;

  return {
    latencyTunerMinimumBufferFrames: minimumFrames,
    latencyTunerMinimumBufferMs: minimumFrames / sampleRateHz * 1000,
    requestedBufferBelowTunerMinimum: requestedBelow,
  };
}

export interface NativeAudioStatusSnapshot {
  available: boolean;
  running: boolean;
  sampleRateHz: number;
  bufferFrames: number;
  activeVoices: number;
  currentFrame: number;
}

const unavailableStatus = (): NativeAudioStatusSnapshot => ({
  available: false,
  running: false,
  sampleRateHz: 0,
  bufferFrames: 0,
  activeVoices: 0,
  currentFrame: 0,
});

function readLatency(read: () => number): number | null {
  try {
    const value = read();
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

function readCounter(read: () => number): number | null {
  try {
    const value = read();
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

function readOptionalBoolean(read?: () => boolean): boolean | null {
  try {
    if (typeof read !== 'function') return null;
    const value = read();
    return typeof value === 'boolean' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Diagnostic metrics are best-effort: a missing/unsupported native metric must
 * never crash the lesson UI or change the WAV playback path.
 */
export function readNativeAudioDiagnostics(
  native: NativeAudioDiagnosticsPort | null | undefined,
): NativeAudioDiagnosticsSnapshot {
  if (native == null) return {
    estimatedLatencyMs: null,
    xRunCount: null,
    callbackCount: null,
    processedFrames: null,
    silenceFrames: null,
    callbackFailureCount: null,
    streamErrorCount: null,
    requestedBufferFrames: null,
    framesPerBurst: null,
    bufferCapacityFrames: null,
    bufferTunerAvailable: null,
  };
  const optionalCounter = (read?: () => number): number | null =>
    typeof read === 'function' ? readCounter(() => read.call(native)) : null;
  return {
    estimatedLatencyMs: readLatency(() => native.estimatedLatencyMs()),
    xRunCount: readCounter(() => native.xRunCount()),
    callbackCount: optionalCounter(native.callbackCount),
    processedFrames: optionalCounter(native.processedFrames),
    silenceFrames: optionalCounter(native.silenceFrames),
    callbackFailureCount: optionalCounter(native.callbackFailureCount),
    streamErrorCount: optionalCounter(native.streamErrorCount),
    requestedBufferFrames: optionalCounter(native.requestedBufferFrames),
    framesPerBurst: optionalCounter(native.framesPerBurst),
    bufferCapacityFrames: optionalCounter(native.bufferCapacityFrames),
    bufferTunerAvailable: readOptionalBoolean(native.bufferTunerAvailable?.bind(native)),
  };
}

/**
 * Status is fail-closed because lesson startup must not trust malformed native
 * stream state. Unlike optional diagnostic metrics, any broken status getter
 * marks the bridge unavailable so the caller can keep using WAV.
 */
export function readNativeAudioStatus(
  native: NativeAudioDiagnosticsPort | null | undefined,
): NativeAudioStatusSnapshot {
  if (native == null) return unavailableStatus();

  try {
    const running = native.isRunning();
    const sampleRateHz = native.sampleRateHz();
    const bufferFrames = native.bufferFrames();
    const activeVoices = native.activeVoiceCount();
    const currentFrame = native.currentFrame();

    const validRate = Number.isSafeInteger(sampleRateHz) &&
      sampleRateHz >= 0 && sampleRateHz <= 192000 &&
      (!running || sampleRateHz >= 8000);
    const validBuffer = Number.isSafeInteger(bufferFrames) &&
      bufferFrames >= 0 && bufferFrames <= 4096 &&
      (!running || bufferFrames >= 16);

    if (typeof running !== 'boolean' ||
        !validRate ||
        !validBuffer ||
        !Number.isSafeInteger(activeVoices) || activeVoices < 0 ||
        !Number.isSafeInteger(currentFrame) || currentFrame < 0) {
      return unavailableStatus();
    }

    return {
      available: true,
      running,
      sampleRateHz,
      bufferFrames,
      activeVoices,
      currentFrame,
    };
  } catch {
    return unavailableStatus();
  }
}
