import { LanguageCode } from '../types/vision';
import { ttsService } from './ttsService';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export interface SttCallbacks {
  onInterimTranscript: (text: string) => void;
  onFinalTranscript: (text: string) => void;
  onListeningChange: (listening: boolean) => void;
  onError: (message: string, fatal: boolean) => void;
}

export class SttService {
  private recognition: SpeechRecognitionInstance | null = null;
  private shouldKeepListening = false;
  private isListening = false;
  private language: LanguageCode = LanguageCode.EN;
  private callbacks: SttCallbacks | null = null;
  private restartTimer: number | null = null;
  private consecutiveErrors = 0;
  private lastFinalText = '';
  private lastFinalTime = 0;

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  public start(language: LanguageCode, callbacks: SttCallbacks): boolean {
    this.language = language;
    this.callbacks = callbacks;

    if (!this.isSupported()) {
      callbacks.onError(
        language === LanguageCode.HI
          ? 'इस ब्राउज़र में स्पीच रिकग्निशन समर्थित नहीं है। कृपया लाइव वॉइस मोड या मैनुअल बटन का उपयोग करें।'
          : 'Continuous browser speech recognition is not supported here. Try Chrome/Safari or use Gemini Live Voice mode.',
        true
      );
      return false;
    }

    this.shouldKeepListening = true;
    this.consecutiveErrors = 0;
    this.initAndStart();
    return true;
  }

  public setLanguage(language: LanguageCode): void {
    if (this.language === language) return;
    this.language = language;
    if (this.shouldKeepListening && this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Will restart via onend with updated language
      }
    }
  }

  public stop(): void {
    this.shouldKeepListening = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.onerror = null;
        this.recognition.onresult = null;
        this.recognition.stop();
      } catch {
        // Ignore stop errors
      }
      this.recognition = null;
    }
    if (this.isListening) {
      this.isListening = false;
      this.callbacks?.onListeningChange(false);
    }
  }

  public getIsListening(): boolean {
    return this.isListening;
  }

  private initAndStart(): void {
    if (!this.shouldKeepListening) return;

    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      // en-IN naturally handles both English and Hinglish phrases; hi-IN handles Hindi
      rec.lang = this.language === LanguageCode.HI ? 'hi-IN' : 'en-IN';
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        this.isListening = true;
        this.consecutiveErrors = 0;
        this.callbacks?.onListeningChange(true);
      };

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        // Prevent VisionMate from hearing its own TTS output
        if (ttsService.isSpeakingOrCoolingDown()) {
          return;
        }

        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) {
            finalText += text + ' ';
          } else {
            interim += text;
          }
        }

        if (interim.trim()) {
          this.callbacks?.onInterimTranscript(interim.trim());
        }
        const cleanedFinal = finalText.trim();
        if (cleanedFinal) {
          const now = Date.now();
          if (
            cleanedFinal.toLowerCase() === this.lastFinalText.toLowerCase() &&
            now - this.lastFinalTime < 1500
          ) {
            return;
          }
          this.lastFinalText = cleanedFinal;
          this.lastFinalTime = now;
          this.callbacks?.onFinalTranscript(cleanedFinal);
        }
      };

      rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
        const errCode = event.error;
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          this.shouldKeepListening = false;
          this.isListening = false;
          this.callbacks?.onListeningChange(false);
          this.callbacks?.onError(
            this.language === LanguageCode.HI
              ? 'माइक्रोफ़ोन अनुमति अस्वीकृत है। कृपया ब्राउज़र सेटिंग्स में माइक्रोफ़ोन की अनुमति दें।'
              : 'Microphone permission was denied. Please allow microphone access in your browser settings.',
            true
          );
          return;
        }

        if (errCode === 'audio-capture') {
          this.shouldKeepListening = false;
          this.isListening = false;
          this.callbacks?.onListeningChange(false);
          this.callbacks?.onError(
            this.language === LanguageCode.HI
              ? 'कोई माइक्रोफ़ोन उपलब्ध नहीं है या वह किसी अन्य ऐप द्वारा उपयोग में है।'
              : 'Microphone is unavailable or busy in another application.',
            true
          );
          return;
        }

        // Transient interruptions ('no-speech', 'aborted', 'network') recover automatically
        this.consecutiveErrors++;
        if (errCode === 'network') {
          this.callbacks?.onError(
            this.language === LanguageCode.HI
              ? 'स्पीच रिकग्निशन नेटवर्क बाधित हुआ, पुनः कनेक्ट किया जा रहा है।'
              : 'Speech recognition interrupted by network. Reconnecting automatically.',
            false
          );
        }
      };

      rec.onend = () => {
        this.isListening = false;
        this.callbacks?.onListeningChange(false);
        if (this.shouldKeepListening) {
          const delay = Math.min(2500, 350 + this.consecutiveErrors * 400);
          this.restartTimer = window.setTimeout(() => {
            this.initAndStart();
          }, delay);
        }
      };

      this.recognition = rec;
      rec.start();
    } catch {
      if (this.shouldKeepListening) {
        this.restartTimer = window.setTimeout(() => {
          this.initAndStart();
        }, 1200);
      }
    }
  }
}

export const sttService = new SttService();
