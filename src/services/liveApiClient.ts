import { LiveDiagnosticsState } from '../types/vision';

export interface LiveClientCallbacks {
  onReady: () => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onSpeakingChange: (speaking: boolean) => void;
  onTurnComplete?: () => void;
  onGoAway?: (timeLeft?: string) => void;
  onAudioLevel?: (micLevel: number, speakerLevel: number) => void;
  onDiagnosticsChange?: (patch: Partial<LiveDiagnosticsState>) => void;
  onError: (message: string, quotaExceeded?: boolean, apiKeyInvalid?: boolean) => void;
  onClosed: () => void;
}

const WORKLET_CODE = `
class VisionMateMicProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      this.port.postMessage(new Float32Array(input[0]));
    }
    return true;
  }
}
registerProcessor('visionmate-mic-processor', VisionMateMicProcessor);
`;

function downsampleFloat32(
  input: Float32Array,
  inputRate: number,
  targetRate = 16000
): Float32Array {
  if (!inputRate || inputRate === targetRate) return input;
  const ratio = inputRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[Math.min(idx + 1, input.length - 1)] ?? a;
    output[i] = a + (b - a) * frac;
  }
  return output;
}

function pcmFloatToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 2) {
    const v = samples[i];
    sum += v * v;
  }
  const count = Math.max(1, Math.ceil(samples.length / 2));
  return Math.min(1, Math.sqrt(sum / count) * 3.5);
}

export class GeminiLiveClient {
  private ws: WebSocket | null = null;
  private inputAudioCtx: AudioContext | null = null;
  private outputAudioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private silentGainNode: GainNode | null = null;
  private nextStartTime = 0;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private callbacks: LiveClientCallbacks | null = null;
  private volume = 1.0;
  private lastLevelEmitAt = 0;
  private lastDiagEmitAt = 0;
  private currentSpeakerLevel = 0;
  private micPaused = false;
  private liveReady = false;

  // Real runtime counters
  private audioPacketsSent = 0;
  private aiResponsesReceived = 0;
  private audioResponsesReceived = 0;
  private lastNonZeroMicAt = 0;
  private pcmBufferQueue: Float32Array[] = [];
  private pcmBufferedLength = 0;

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  public setMicPaused(paused: boolean): void {
    this.micPaused = paused;
  }

  public isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.liveReady;
  }

  private emitDiagnostics(patch: Partial<LiveDiagnosticsState>, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastDiagEmitAt < 180) return;
    this.lastDiagEmitAt = now;
    this.callbacks?.onDiagnosticsChange?.({
      ...patch,
      inputAudioCtxState: this.inputAudioCtx ? this.inputAudioCtx.state : 'uninitialized',
      outputAudioCtxState: this.outputAudioCtx ? this.outputAudioCtx.state : 'uninitialized',
    });
  }

  /**
   * Synchronously creates and unlocks WebAudio contexts inside a user click/tap gesture.
   * Uses native hardware sample rate so Safari/iOS, Android Chrome, Firefox, and Bluetooth headsets
   * never fail sample-rate matching on MediaStreamAudioSourceNode.
   */
  public prepareAudioContexts(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.inputAudioCtx || this.inputAudioCtx.state === 'closed') {
      this.inputAudioCtx = new AudioCtx();
    }
    if (this.inputAudioCtx.state !== 'running') {
      this.inputAudioCtx.resume().catch(() => {});
    }

    if (!this.outputAudioCtx || this.outputAudioCtx.state === 'closed') {
      this.outputAudioCtx = new AudioCtx();
    }
    if (this.outputAudioCtx.state !== 'running') {
      this.outputAudioCtx.resume().catch(() => {});
    }

    // Play a silent 1-sample buffer synchronously inside the user gesture to unlock iOS Safari audio
    try {
      const buf = this.outputAudioCtx.createBuffer(1, 1, 24000);
      const src = this.outputAudioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.outputAudioCtx.destination);
      src.start(0);
    } catch {
      // Ignore unlock edge cases
    }

    this.nextStartTime = this.outputAudioCtx.currentTime;
    this.emitDiagnostics({}, true);
  }

  public async resumeAudioContexts(): Promise<void> {
    try {
      if (this.inputAudioCtx && this.inputAudioCtx.state !== 'running' && this.inputAudioCtx.state !== 'closed') {
        await this.inputAudioCtx.resume();
      }
    } catch {
      // Handled via diagnostics
    }
    try {
      if (this.outputAudioCtx && this.outputAudioCtx.state !== 'running' && this.outputAudioCtx.state !== 'closed') {
        await this.outputAudioCtx.resume();
      }
    } catch {
      // Handled via diagnostics
    }
    this.emitDiagnostics({}, true);
  }

  public async unlockPlaybackIfBlocked(): Promise<boolean> {
    await this.resumeAudioContexts();
    if (this.outputAudioCtx && this.outputAudioCtx.state === 'running') {
      this.emitDiagnostics(
        { audioPlaybackState: this.activeSources.size > 0 ? 'playing' : 'idle' },
        true
      );
      return true;
    }
    return false;
  }

  public playUrgentAlertTone(): void {
    if (!this.outputAudioCtx || this.outputAudioCtx.state === 'closed') return;
    if (this.outputAudioCtx.state === 'suspended') {
      this.outputAudioCtx.resume().catch(() => {});
    }
    try {
      const ctx = this.outputAudioCtx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.09);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.14 * this.volume, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.23);
    } catch {
      // Ignore tone errors
    }
  }

  public async connect(
    language: 'en' | 'hi' | 'auto',
    callbacks: LiveClientCallbacks
  ): Promise<void> {
    // Preserve unlocked AudioContexts across reconnects when possible
    this.disconnect(false);
    this.callbacks = callbacks;
    this.micPaused = false;
    this.liveReady = false;
    this.audioPacketsSent = 0;
    this.aiResponsesReceived = 0;
    this.audioResponsesReceived = 0;
    this.lastNonZeroMicAt = 0;
    this.pcmBufferQueue = [];
    this.pcmBufferedLength = 0;

    this.prepareAudioContexts();
    this.emitDiagnostics(
      {
        geminiConnection: 'connecting',
        audioPacketsSent: 0,
        aiResponsesReceived: 0,
        audioResponsesReceived: 0,
        micAudioInput: 'inactive',
        micRms: 0,
        audioPlaybackState: 'idle',
      },
      true
    );

    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = 'Microphone access requires a modern browser over HTTPS.';
      this.emitDiagnostics(
        {
          micPermission: 'unavailable',
          micAudioInput: 'error',
          geminiConnection: 'error',
          latestError: msg,
        },
        true
      );
      callbacks.onError(msg);
      return;
    }

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });

      const micTrack = this.micStream.getAudioTracks()[0];
      const trackSettings = micTrack?.getSettings?.();
      this.emitDiagnostics(
        {
          micPermission: 'granted',
          micSampleRate: trackSettings?.sampleRate ?? this.inputAudioCtx?.sampleRate ?? null,
        },
        true
      );

      if (micTrack) {
        micTrack.onended = () => {
          const msg = 'Microphone stream ended unexpectedly. Tap Start VisionMate to reconnect.';
          this.emitDiagnostics({ micAudioInput: 'error', latestError: msg }, true);
          this.callbacks?.onError(msg);
        };
      }
    } catch (err) {
      const name = (err as { name?: string })?.name;
      const isDenied = name === 'NotAllowedError' || name === 'PermissionDeniedError';
      const msg = isDenied
        ? 'Microphone permission denied. Please enable microphone access in your browser site settings.'
        : `Unable to access microphone (${name || 'hardware error'}).`;
      this.emitDiagnostics(
        {
          micPermission: isDenied ? 'denied' : 'unavailable',
          micAudioInput: 'error',
          geminiConnection: 'error',
          latestError: msg,
        },
        true
      );
      callbacks.onError(msg);
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/live?lang=${language}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      void this.startMicStreaming();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'ready') {
          this.liveReady = true;
          this.emitDiagnostics({ geminiConnection: 'connected' }, true);
          this.callbacks?.onReady();
        } else if (msg.type === 'audio' && typeof msg.data === 'string') {
          this.audioResponsesReceived += 1;
          this.emitDiagnostics({ audioResponsesReceived: this.audioResponsesReceived });
          this.schedulePcmPlayback(msg.data);
        } else if (msg.type === 'interrupted') {
          this.clearPlaybackQueue();
        } else if (msg.type === 'turnComplete') {
          this.aiResponsesReceived += 1;
          this.emitDiagnostics({ aiResponsesReceived: this.aiResponsesReceived }, true);
          this.callbacks?.onTurnComplete?.();
        } else if (msg.type === 'goAway') {
          this.callbacks?.onGoAway?.(msg.timeLeft);
        } else if (msg.type === 'inputTranscript' && msg.text) {
          this.callbacks?.onInputTranscript(msg.text);
        } else if (msg.type === 'outputTranscript' && msg.text) {
          if (this.aiResponsesReceived === 0) {
            this.aiResponsesReceived = 1;
            this.emitDiagnostics({ aiResponsesReceived: 1 }, true);
          }
          this.callbacks?.onOutputTranscript(msg.text);
        } else if (msg.type === 'toolCall' && typeof msg.id === 'string') {
          const toolId = msg.id;
          const toolName = String(msg.name || '');
          const args = (msg.args && typeof msg.args === 'object' ? msg.args : {}) as Record<
            string,
            unknown
          >;

          Promise.resolve(this.callbacks?.onToolCall(toolName, args))
            .then((result) => {
              if (this.ws?.readyState === WebSocket.OPEN) {
                this.ws.send(
                  JSON.stringify({
                    type: 'toolResponse',
                    id: toolId,
                    name: toolName,
                    response: result || { ok: true },
                  })
                );
              }
            })
            .catch(() => {
              if (this.ws?.readyState === WebSocket.OPEN) {
                this.ws.send(
                  JSON.stringify({
                    type: 'toolResponse',
                    id: toolId,
                    name: toolName,
                    response: { ok: false, error: 'Tool execution failed' },
                  })
                );
              }
            });
        } else if (msg.type === 'error') {
          const errMsg = msg.message || 'Live AI error';
          this.emitDiagnostics(
            {
              geminiConnection: 'error',
              latestError: errMsg,
              ...(msg.apiKeyInvalid ? { apiAuth: 'invalid' } : {}),
              ...(msg.quotaExceeded ? { apiAuth: 'rate_limited' } : {}),
            },
            true
          );
          this.callbacks?.onError(errMsg, Boolean(msg.quotaExceeded), Boolean(msg.apiKeyInvalid));
        } else if (msg.type === 'closed') {
          this.liveReady = false;
          this.emitDiagnostics({ geminiConnection: 'disconnected' }, true);
          this.callbacks?.onClosed();
        }
      } catch {
        // Ignore malformed server message
      }
    };

    ws.onerror = () => {
      const msg = 'Live voice WebSocket connection interrupted. Recovering automatically...';
      this.emitDiagnostics({ geminiConnection: 'error', latestError: msg }, true);
      this.callbacks?.onError(msg);
    };

    ws.onclose = () => {
      this.liveReady = false;
      this.cleanupAudioOnly(false);
      this.emitDiagnostics(
        {
          geminiConnection: 'disconnected',
          micAudioInput: 'inactive',
        },
        true
      );
      this.callbacks?.onClosed();
    };
  }

  private handleCapturedSamples(rawSamples: Float32Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.inputAudioCtx) return;
    if (this.micPaused) return;

    const micLevel = computeRms(rawSamples);
    const now = performance.now();
    if (micLevel >= 0.002) {
      this.lastNonZeroMicAt = now;
    }

    if (now - this.lastLevelEmitAt > 65) {
      this.lastLevelEmitAt = now;
      this.callbacks?.onAudioLevel?.(micLevel, this.currentSpeakerLevel);
    }

    const receiving = now - this.lastNonZeroMicAt < 1800;

    // Wait until Gemini Live session is ready before streaming PCM chunks
    if (!this.liveReady) {
      this.emitDiagnostics({
        micAudioInput: receiving ? 'receiving' : 'silent',
        micRms: Number(micLevel.toFixed(4)),
      });
      return;
    }

    // Batch small worklet chunks (128 samples) into ~40ms packets before sending over WebSocket
    this.pcmBufferQueue.push(new Float32Array(rawSamples));
    this.pcmBufferedLength += rawSamples.length;
    const targetChunkSamples = Math.max(1024, Math.floor(this.inputAudioCtx.sampleRate * 0.04));

    if (this.pcmBufferedLength < targetChunkSamples) {
      return;
    }

    const combined = new Float32Array(this.pcmBufferedLength);
    let offset = 0;
    for (const chunk of this.pcmBufferQueue) {
      combined.set(chunk, offset);
      offset += chunk.length;
    }
    this.pcmBufferQueue = [];
    this.pcmBufferedLength = 0;

    const resampled = downsampleFloat32(combined, this.inputAudioCtx.sampleRate, 16000);
    const base64 = pcmFloatToInt16Base64(resampled);
    try {
      this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
      this.audioPacketsSent += 1;
      this.emitDiagnostics({
        micAudioInput: receiving ? 'receiving' : 'silent',
        micRms: Number(micLevel.toFixed(4)),
        audioPacketsSent: this.audioPacketsSent,
        micSampleRate: this.inputAudioCtx.sampleRate,
      });
    } catch {
      // Ignore send if socket just closed
    }
  }

  private async startMicStreaming(): Promise<void> {
    if (!this.inputAudioCtx || !this.micStream || !this.ws) return;

    try {
      await this.resumeAudioContexts();

      this.sourceNode = this.inputAudioCtx.createMediaStreamSource(this.micStream);
      this.silentGainNode = this.inputAudioCtx.createGain();
      this.silentGainNode.gain.value = 0;

      let workletAttached = false;
      if (typeof AudioWorkletNode !== 'undefined' && this.inputAudioCtx.audioWorklet) {
        try {
          const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
          this.workletBlobUrl = URL.createObjectURL(blob);
          await this.inputAudioCtx.audioWorklet.addModule(this.workletBlobUrl);
          if (!this.inputAudioCtx || !this.sourceNode || !this.silentGainNode) return;

          this.workletNode = new AudioWorkletNode(this.inputAudioCtx, 'visionmate-mic-processor');
          this.workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
            if (ev.data && ev.data.length > 0) {
              this.handleCapturedSamples(ev.data);
            }
          };
          this.sourceNode.connect(this.workletNode);
          this.workletNode.connect(this.silentGainNode);
          this.silentGainNode.connect(this.inputAudioCtx.destination);
          workletAttached = true;
        } catch {
          workletAttached = false;
        }
      }

      if (!workletAttached) {
        this.processor = this.inputAudioCtx.createScriptProcessor(2048, 1, 1);
        this.sourceNode.connect(this.processor);
        this.processor.connect(this.silentGainNode);
        this.silentGainNode.connect(this.inputAudioCtx.destination);
        this.processor.onaudioprocess = (ev) => {
          this.handleCapturedSamples(ev.inputBuffer.getChannelData(0));
        };
      }

      this.emitDiagnostics(
        {
          micAudioInput: 'silent',
          micSampleRate: this.inputAudioCtx.sampleRate,
        },
        true
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? `Microphone audio capture failed: ${err.message}`
          : 'Microphone audio capture failed in this browser.';
      this.emitDiagnostics({ micAudioInput: 'error', latestError: msg }, true);
      this.callbacks?.onError(msg);
    }
  }

  private schedulePcmPlayback(base64Pcm: string): void {
    if (!this.outputAudioCtx || this.outputAudioCtx.state === 'closed') {
      this.emitDiagnostics({ audioPlaybackState: 'error', latestError: 'Output AudioContext closed.' }, true);
      return;
    }

    if (this.outputAudioCtx.state === 'suspended') {
      this.outputAudioCtx
        .resume()
        .then(() => {
          this.emitDiagnostics(
            { audioPlaybackState: this.activeSources.size > 0 ? 'playing' : 'idle' },
            true
          );
        })
        .catch(() => {
          this.emitDiagnostics(
            {
              audioPlaybackState: 'blocked',
              latestError: 'Speaker audio blocked by browser autoplay. Tap anywhere to enable sound.',
            },
            true
          );
        });
    }

    if (this.outputAudioCtx.state === 'suspended') {
      this.emitDiagnostics(
        {
          audioPlaybackState: 'blocked',
          latestError: 'Speaker audio is suspended by browser autoplay policy. Tap Enable Audio.',
        },
        true
      );
    }

    try {
      const float32 = base64Pcm16ToFloat32(base64Pcm);
      if (float32.length === 0) return;

      this.currentSpeakerLevel = computeRms(float32);

      // Gemini Live emits 24kHz PCM; createBuffer(..., 24000) plays at exact pitch on any native AudioContext rate
      const buffer = this.outputAudioCtx.createBuffer(1, float32.length, 24000);
      buffer.copyToChannel(new Float32Array(float32), 0);

      const source = this.outputAudioCtx.createBufferSource();
      source.buffer = buffer;

      const gain = this.outputAudioCtx.createGain();
      gain.gain.value = this.volume;

      source.connect(gain);
      gain.connect(this.outputAudioCtx.destination);

      const now = this.outputAudioCtx.currentTime;
      if (this.nextStartTime < now) {
        this.nextStartTime = now + 0.02;
      }

      this.activeSources.add(source);
      this.callbacks?.onSpeakingChange(true);
      if (this.outputAudioCtx.state === 'running') {
        this.emitDiagnostics({ audioPlaybackState: 'playing' });
      }

      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          this.currentSpeakerLevel = 0;
          this.callbacks?.onSpeakingChange(false);
          this.callbacks?.onAudioLevel?.(0, 0);
          this.emitDiagnostics({
            audioPlaybackState: this.outputAudioCtx?.state === 'running' ? 'idle' : 'blocked',
          });
        }
      };

      source.start(this.nextStartTime);
      this.nextStartTime += buffer.duration;
    } catch (err) {
      const msg = err instanceof Error ? `Audio playback decode error: ${err.message}` : 'Audio playback failed.';
      this.emitDiagnostics({ audioPlaybackState: 'error', latestError: msg }, true);
    }
  }

  public clearPlaybackQueue(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped
      }
    }
    this.activeSources.clear();
    this.currentSpeakerLevel = 0;
    if (this.outputAudioCtx && this.outputAudioCtx.state !== 'closed') {
      this.nextStartTime = this.outputAudioCtx.currentTime;
    }
    this.callbacks?.onSpeakingChange(false);
    this.emitDiagnostics({ audioPlaybackState: 'idle' });
  }

  public sendVideoFrame(base64Jpeg: string): boolean {
    if (this.ws?.readyState === WebSocket.OPEN && this.liveReady) {
      this.ws.send(JSON.stringify({ type: 'video', data: base64Jpeg }));
      return true;
    }
    return false;
  }

  public sendText(text: string): boolean {
    if (this.ws?.readyState === WebSocket.OPEN && this.liveReady) {
      this.ws.send(JSON.stringify({ type: 'text', text }));
      return true;
    }
    return false;
  }

  private cleanupAudioOnly(closeContexts: boolean): void {
    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // Ignore
      }
      this.workletNode = null;
    }
    if (this.workletBlobUrl) {
      try {
        URL.revokeObjectURL(this.workletBlobUrl);
      } catch {
        // Ignore
      }
      this.workletBlobUrl = null;
    }
    if (this.processor) {
      try {
        this.processor.disconnect();
        this.processor.onaudioprocess = null;
      } catch {
        // Ignore
      }
      this.processor = null;
    }
    if (this.silentGainNode) {
      try {
        this.silentGainNode.disconnect();
      } catch {
        // Ignore
      }
      this.silentGainNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }
    if (this.micStream) {
      for (const t of this.micStream.getTracks()) {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      }
      this.micStream = null;
    }
    this.clearPlaybackQueue();
    if (closeContexts) {
      if (this.inputAudioCtx) {
        this.inputAudioCtx.close().catch(() => {});
        this.inputAudioCtx = null;
      }
      if (this.outputAudioCtx) {
        this.outputAudioCtx.close().catch(() => {});
        this.outputAudioCtx = null;
      }
    }
  }

  public disconnect(fullTeardown = true): void {
    this.liveReady = false;
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.cleanupAudioOnly(fullTeardown);
  }
}
