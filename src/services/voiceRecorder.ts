export interface RecordedAudioResult {
  base64: string;
  mimeType: string;
}

/**
 * Cross-browser mobile MediaRecorder helper (supports iOS Safari audio/mp4 and Android Chrome audio/webm)
 * so voice commands work even on devices where Web SpeechRecognition is unsupported.
 */
export class VoiceRecorderService {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private activeMimeType = 'audio/webm';
  private recording = false;

  public isSupported(): boolean {
    return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  }

  public isRecording(): boolean {
    return this.recording;
  }

  private pickMimeType(): string {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return 'audio/webm';
    }
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    for (const type of candidates) {
      if (MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    }
    return '';
  }

  public async start(): Promise<void> {
    if (this.recording) return;
    if (!this.isSupported()) {
      throw new Error('Audio recording is unavailable in this browser.');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    });

    this.chunks = [];
    const preferred = this.pickMimeType();
    const recorder = preferred
      ? new MediaRecorder(this.stream, { mimeType: preferred })
      : new MediaRecorder(this.stream);

    this.activeMimeType = recorder.mimeType || preferred || 'audio/webm';

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.mediaRecorder = recorder;
    this.recording = true;
    recorder.start(250);
  }

  public stop(): Promise<RecordedAudioResult | null> {
    return new Promise((resolve) => {
      const recorder = this.mediaRecorder;
      if (!recorder || !this.recording) {
        this.cleanupStream();
        resolve(null);
        return;
      }

      recorder.onstop = async () => {
        this.recording = false;
        const blob = new Blob(this.chunks, { type: this.activeMimeType });
        this.chunks = [];
        this.cleanupStream();

        if (blob.size < 200) {
          resolve(null);
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const base64 = dataUrl.split(',')[1] || '';
          if (!base64) {
            resolve(null);
            return;
          }
          resolve({
            base64,
            mimeType: this.activeMimeType.split(';')[0] || 'audio/webm',
          });
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      };

      try {
        recorder.stop();
      } catch {
        this.recording = false;
        this.cleanupStream();
        resolve(null);
      }
    });
  }

  public cancel(): void {
    this.recording = false;
    try {
      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        this.mediaRecorder.onstop = null;
        this.mediaRecorder.stop();
      }
    } catch {
      // Ignore
    }
    this.chunks = [];
    this.cleanupStream();
  }

  private cleanupStream(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      this.stream = null;
    }
    this.mediaRecorder = null;
  }
}

export const voiceRecorderService = new VoiceRecorderService();
