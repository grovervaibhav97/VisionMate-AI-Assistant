import { LanguageCode, VoiceEngine } from '../types/vision';

export type SpeechPriority = 'urgent' | 'normal';

interface SpeakOptions {
  priority?: SpeechPriority;
  language?: LanguageCode;
  rate?: number;
  volume?: number;
  engine?: VoiceEngine;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (msg: string) => void;
}

class TtsService {
  private lastSpokenText = '';
  private lastSpokenLang: LanguageCode = LanguageCode.EN;
  private isSpeakingFlag = false;
  private lastEndTimestamp = 0;
  private currentAudio: HTMLAudioElement | null = null;
  private isPaused = false;
  private listeners: Set<(speaking: boolean) => void> = new Set();

  public subscribe(cb: (speaking: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notifySpeaking(state: boolean) {
    this.isSpeakingFlag = state;
    if (!state) {
      this.lastEndTimestamp = Date.now();
    }
    this.listeners.forEach((cb) => cb(state));
  }

  /**
   * Returns true while TTS is speaking or within 500ms acoustic tail window
   * so STT does not recognize the assistant's own voice.
   */
  public isSpeakingOrCoolingDown(): boolean {
    if (this.isSpeakingFlag) return true;
    return Date.now() - this.lastEndTimestamp < 500;
  }

  public isSpeaking(): boolean {
    return this.isSpeakingFlag;
  }

  public getLastSpoken(): string {
    return this.lastSpokenText;
  }

  /**
   * Synchronously unlocks SpeechSynthesis & WebAudio inside a user tap/click gesture
   * so iOS Safari and Android Chrome allow subsequent spoken responses.
   */
  public unlockAudio(): void {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const silent = new SpeechSynthesisUtterance('');
        silent.volume = 0;
        window.speechSynthesis.speak(silent);
      }
    } catch {
      // Ignore browser unlock quirks
    }
  }

  private pickVoice(language: LanguageCode): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;

    if (language === LanguageCode.HI) {
      return (
        voices.find((v) => v.lang.toLowerCase().startsWith('hi-in')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
        voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
        null
      );
    }

    return (
      voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
      voices.find((v) => v.lang.toLowerCase() === 'en-us') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      null
    );
  }

  public stop(): void {
    this.isPaused = false;
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch {
        // Ignore cleanup error
      }
      this.currentAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel quirk
      }
    }
    this.notifySpeaking(false);
  }

  public pause(): void {
    this.isPaused = true;
    if (this.currentAudio && !this.currentAudio.paused) {
      this.currentAudio.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.pause();
    }
  }

  public resume(): void {
    this.isPaused = false;
    if (this.currentAudio && this.currentAudio.paused) {
      this.currentAudio.play().catch(() => {});
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.resume();
    }
  }

  public getPaused(): boolean {
    return this.isPaused;
  }

  public async speak(text: string, options: SpeakOptions = {}): Promise<void> {
    const cleanText = text.trim();
    if (!cleanText) return;

    const priority = options.priority ?? 'normal';
    const hasDevanagari = /[\u0900-\u097F]/.test(cleanText);
    const language = hasDevanagari ? LanguageCode.HI : (options.language ?? LanguageCode.EN);
    const rate = options.rate ?? 1.0;
    const volume = options.volume ?? 1.0;
    const engine = options.engine ?? VoiceEngine.BROWSER;

    // Urgent warnings interrupt ordinary speech immediately; avoid overlapping audio
    if (priority === 'urgent' || this.isSpeakingFlag) {
      this.stop();
    }

    this.lastSpokenText = cleanText;
    this.lastSpokenLang = language;

    // Urgent warnings always use instant local browser synthesis so zero network latency delays safety alerts
    if (engine === VoiceEngine.GEMINI_TTS && priority !== 'urgent') {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cleanText, language }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.audioBase64) {
            await this.playBase64Wav(data.audioBase64, rate, volume, options);
            return;
          }
        }
      } catch {
        // Fall through cleanly to browser SpeechSynthesis
      }
    }

    await this.speakWithBrowserSynthesis(cleanText, language, rate, volume, options);
  }

  private playBase64Wav(
    base64: string,
    rate: number,
    volume: number,
    options: SpeakOptions
  ): Promise<void> {
    return new Promise((resolve) => {
      const audio = new Audio(`data:audio/wav;base64,${base64}`);
      audio.playbackRate = Math.max(0.6, Math.min(1.6, rate));
      audio.volume = Math.max(0, Math.min(1, volume));
      this.currentAudio = audio;
      this.notifySpeaking(true);
      options.onStart?.();

      audio.onended = () => {
        this.currentAudio = null;
        this.notifySpeaking(false);
        options.onEnd?.();
        resolve();
      };
      audio.onerror = () => {
        this.currentAudio = null;
        this.notifySpeaking(false);
        options.onError?.('Audio playback error; falling back to browser voice.');
        resolve();
      };

      audio.play().catch(() => {
        this.currentAudio = null;
        this.notifySpeaking(false);
        options.onError?.('Audio playback was blocked by browser autoplay policy. Tap the screen to enable audio.');
        resolve();
      });
    });
  }

  private speakWithBrowserSynthesis(
    text: string,
    language: LanguageCode,
    rate: number,
    volume: number,
    options: SpeakOptions
  ): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        options.onError?.('Speech synthesis is not supported in this browser.');
        resolve();
        return;
      }

      const utterance = new SpeechSynthesisUtterance(text);
      const voice = this.pickVoice(language);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = language === LanguageCode.HI ? 'hi-IN' : 'en-US';
      }

      utterance.rate = Math.max(0.6, Math.min(1.7, rate));
      utterance.volume = Math.max(0, Math.min(1, volume));

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        this.notifySpeaking(false);
        options.onEnd?.();
        resolve();
      };

      utterance.onstart = () => {
        this.notifySpeaking(true);
        options.onStart?.();
      };
      utterance.onend = finish;
      utterance.onerror = (ev) => {
        if (ev.error === 'not-allowed') {
          options.onError?.('Browser audio playback blocked. Tap anywhere on VisionMate to enable speech.');
        }
        finish();
      };

      this.notifySpeaking(true);
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finish();
      }
    });
  }

  public async repeatLast(options: Omit<SpeakOptions, 'priority'> = {}): Promise<boolean> {
    if (!this.lastSpokenText) return false;
    await this.speak(this.lastSpokenText, {
      ...options,
      language: options.language ?? this.lastSpokenLang,
      priority: 'normal',
    });
    return true;
  }
}

export const ttsService = new TtsService();
