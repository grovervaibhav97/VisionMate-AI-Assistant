import {
  Camera,
  Mic,
  Settings,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AssistantPanels } from './components/AssistantPanels';
import { CameraViewport } from './components/CameraViewport';
import { DebugDiagnosticsPanel } from './components/DebugDiagnosticsPanel';
import { Header } from './components/Header';
import { InfoSections } from './components/InfoSections';
import { MobileActionDock } from './components/MobileActionDock';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SettingsModal } from './components/SettingsModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  CameraFacing,
  captureVideoFrameBase64,
  mapCameraError,
  setTorchEnabled,
  startCameraStream,
  stopCameraStream,
} from './services/cameraService';
import { extractWakeCommand, parseLocalVoiceCommand } from './services/commandParser';
import { GeminiLiveClient } from './services/liveApiClient';
import { LocalVisionAnalyzer } from './services/localVision';
import { sttService } from './services/sttService';
import { ttsService } from './services/ttsService';
import { voiceRecorderService } from './services/voiceRecorder';
import {
  AssistantMode,
  AssistantSettings,
  AssistantStatus,
  ClarityStatus,
  ColorRecognitionResult,
  DetectedObject,
  LanguageCode,
  LightingCondition,
  LiveConnectionStatus,
  LiveDiagnosticsState,
  OcrResult,
  SpatialZone,
  TranscriptEntry,
  VisionAnalysisResponse,
  VoiceEngine,
} from './types/vision';

const DEFAULT_SETTINGS: AssistantSettings = {
  language: LanguageCode.EN,
  voiceEngine: VoiceEngine.BROWSER,
  speechRate: 1.0,
  speechVolume: 1.0,
  scanIntervalMs: 4000,
  wakePhraseRequired: false,
  showBoundingBoxes: true,
  showZoneGuides: true,
  detailedSceneMode: false,
};

function mergeTranscriptChunk(existing: string, incoming: string): string {
  const next = incoming;
  if (!existing) return next.trimStart();
  if (!next) return existing;
  const endsWithSpace = /\s$/.test(existing);
  const startsWithSpaceOrPunct = /^[\s.,!?;:।]/.test(next);
  if (endsWithSpace || startsWithSpaceOrPunct) {
    return existing + next;
  }
  return `${existing} ${next}`;
}

type ConversationLanguageHint = 'auto' | 'en' | 'hi' | 'hinglish';

function detectConversationLanguageHint(
  text: string,
  previous: ConversationLanguageHint
): ConversationLanguageHint {
  const clean = text.trim();
  if (!clean) return previous;

  if (
    /\b(switch to english|speak in english|english mode|english please|in english)\b/i.test(clean) ||
    /(english mein|english me|अंग्रेजी में|इंग्लिश में)/i.test(clean)
  ) {
    return 'en';
  }
  if (
    /\b(switch to hindi|speak in hindi|hindi mode|hindi please|in hindi)\b/i.test(clean) ||
    /(hindi mein|hindi me|हिंदी में)/i.test(clean)
  ) {
    return 'hi';
  }
  if (/[\u0900-\u097F]/.test(clean)) {
    return 'hi';
  }
  if (
    /\b(mujhe|mera|mere|saamne|samne|raasta|rasta|batao|karo|kidhar|kahan|kya|hai|kaun|jaun|taraf|aage|peeche|baaye|daaye|baayein|daayein|darwaza|kursi|seedhi|band|chalu|samjhao|dekho|madad)\b/i.test(
      clean
    )
  ) {
    return 'hinglish';
  }
  if (/[a-z]{3,}/i.test(clean) && clean.split(/\s+/).length >= 2) {
    return 'en';
  }
  return previous;
}

function getLanguageDirective(hint: ConversationLanguageHint, fallback: LanguageCode): string {
  if (hint === 'hi') return 'Reply in natural, clear Hindi.';
  if (hint === 'hinglish') return 'Reply in natural, easy-to-follow Hinglish (or simple Hindi/English mix).';
  if (hint === 'en') return 'Reply in natural, concise English.';
  return fallback === LanguageCode.HI
    ? 'Reply in natural Hindi.'
    : 'Reply in the user’s most recent conversation language (English, Hindi, or Hinglish).';
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [assistantActive, setAssistantActive] = useState(false);
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatus>('standby');
  const [connectionStatus, setConnectionStatus] =
    useState<LiveConnectionStatus>('disconnected');
  const [settings, setSettings] = useState<AssistantSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabledState] = useState(false);

  // Voice & Audio Level state
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastUnderstoodVoice, setLastUnderstoodVoice] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);

  // Vision & Analysis state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [awarenessPaused, setAwarenessPaused] = useState(false);
  const [guidanceActive, setGuidanceActive] = useState(false);
  const [detectedObjects, setDetectedObjects] = useState<DetectedObject[]>([]);
  const [lighting, setLighting] = useState<LightingCondition>(LightingCondition.GOOD);
  const [clarity, setClarity] = useState<'clear' | 'blurry' | 'obstructed'>('clear');
  const [urgentWarning, setUrgentWarning] = useState<string | null>(null);
  const [latestResponse, setLatestResponse] = useState<string>('');
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [apiStatusNote, setApiStatusNote] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<LiveDiagnosticsState>({
    apiAuth: 'checking',
    geminiConnection: 'disconnected',
    micPermission: 'unknown',
    micAudioInput: 'inactive',
    micRms: 0,
    micSampleRate: null,
    audioPacketsSent: 0,
    inputAudioCtxState: 'uninitialized',
    cameraPermission: 'unknown',
    cameraFramesSent: 0,
    cameraResolution: null,
    aiResponsesReceived: 0,
    audioResponsesReceived: 0,
    audioPlaybackState: 'idle',
    outputAudioCtxState: 'uninitialized',
    latestError: null,
  });

  // Refs for async/timer safety
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const localVisionRef = useRef<LocalVisionAnalyzer>(new LocalVisionAnalyzer());
  const liveClientRef = useRef<GeminiLiveClient>(new GeminiLiveClient());

  const assistantActiveRef = useRef(assistantActive);
  const assistantStatusRef = useRef(assistantStatus);
  const settingsRef = useRef(settings);
  const cameraActiveRef = useRef(cameraActive);
  const cameraFacingRef = useRef(cameraFacing);
  const torchEnabledRef = useRef(torchEnabled);
  const awarenessPausedRef = useRef(awarenessPaused);
  const guidanceActiveRef = useRef(guidanceActive);
  const isOnlineRef = useRef(isOnline);

  const intentionalStopRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const inFlightAnalysisRef = useRef(false);
  const lastHazardCheckAtRef = useRef(0);
  const lastVideoFrameAtRef = useRef(0);
  const lastSpokenAnnouncementRef = useRef('');
  const lastAnnouncementAtRef = useRef(0);
  const quotaCooldownUntilRef = useRef(0);
  const sceneMemoryRef = useRef<string[]>([]);
  const previousSummaryRef = useRef<string>('');
  const activeUserTurnIdRef = useRef<string | null>(null);
  const activeAssistantTurnIdRef = useRef<string | null>(null);
  const pendingToolCountRef = useRef(0);
  const pendingLivePromptRef = useRef<string | null>(null);

  const guidanceGoalRef = useRef<string>('');
  const guidanceInFlightRef = useRef(false);
  const guidanceInFlightTimerRef = useRef<number | null>(null);
  const lastGuidanceTriggerAtRef = useRef(0);
  const lastObstructionAlertAtRef = useRef(0);
  const lastGuidanceSpokenRef = useRef('');
  const userLastSpokeAtRef = useRef(0);
  const conversationLangHintRef = useRef<ConversationLanguageHint>('auto');
  const currentUserTurnTextRef = useRef('');
  const disconnectNotifiedRef = useRef(false);
  const micLevelRef = useRef(0);
  const latestResponseRef = useRef(latestResponse);

  const setGuidanceInFlight = useCallback((active: boolean) => {
    if (guidanceInFlightTimerRef.current !== null) {
      window.clearTimeout(guidanceInFlightTimerRef.current);
      guidanceInFlightTimerRef.current = null;
    }
    guidanceInFlightRef.current = active;
    if (active) {
      guidanceInFlightTimerRef.current = window.setTimeout(() => {
        guidanceInFlightRef.current = false;
        guidanceInFlightTimerRef.current = null;
      }, 9000);
    }
  }, []);

  useEffect(() => {
    assistantActiveRef.current = assistantActive;
  }, [assistantActive]);
  useEffect(() => {
    assistantStatusRef.current = assistantStatus;
  }, [assistantStatus]);
  useEffect(() => {
    settingsRef.current = settings;
    sttService.setLanguage(settings.language);
    liveClientRef.current.setVolume(settings.speechVolume);
  }, [settings]);
  useEffect(() => {
    cameraActiveRef.current = cameraActive;
  }, [cameraActive]);
  useEffect(() => {
    cameraFacingRef.current = cameraFacing;
  }, [cameraFacing]);
  useEffect(() => {
    torchEnabledRef.current = torchEnabled;
  }, [torchEnabled]);
  useEffect(() => {
    awarenessPausedRef.current = awarenessPaused;
  }, [awarenessPaused]);
  useEffect(() => {
    guidanceActiveRef.current = guidanceActive;
  }, [guidanceActive]);
  useEffect(() => {
    latestResponseRef.current = latestResponse;
  }, [latestResponse]);
  useEffect(() => {
    isOnlineRef.current = isOnline;
    if (!isOnline && assistantActiveRef.current) {
      setConnectionStatus('offline');
    } else if (isOnline) {
      disconnectNotifiedRef.current = false;
    }
  }, [isOnline]);

  useEffect(() => {
    if (!captureCanvasRef.current) {
      captureCanvasRef.current = document.createElement('canvas');
    }

    // Check real server API authentication status on startup
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => {
        setDiagnostics((prev) => ({
          ...prev,
          apiAuth: data?.apiConfigured ? 'configured' : 'missing',
        }));
      })
      .catch(() => {
        setDiagnostics((prev) => ({
          ...prev,
          apiAuth: 'error',
          latestError: 'Unable to reach VisionMate backend /api/health.',
        }));
      });

    // Query browser permissions if Permissions API is available
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          setDiagnostics((prev) => ({ ...prev, micPermission: status.state }));
          status.onchange = () => {
            setDiagnostics((prev) => ({ ...prev, micPermission: status.state }));
          };
        })
        .catch(() => {});
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          setDiagnostics((prev) => ({ ...prev, cameraPermission: status.state }));
          status.onchange = () => {
            setDiagnostics((prev) => ({ ...prev, cameraPermission: status.state }));
          };
        })
        .catch(() => {});
    }

    const unsubTts = ttsService.subscribe((speaking) => {
      if (!liveClientRef.current.isConnected() && assistantActiveRef.current) {
        setAssistantStatus(speaking ? 'speaking' : 'fallback');
      }
    });
    return () => {
      unsubTts();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (guidanceInFlightTimerRef.current !== null) {
        window.clearTimeout(guidanceInFlightTimerRef.current);
      }
      sttService.stop();
      ttsService.stop();
      liveClientRef.current.disconnect(true);
      stopCameraStream(streamRef.current);
    };
  }, []);

  // Automatically unlock suspended output AudioContext on next pointer/key gesture
  useEffect(() => {
    if (diagnostics.audioPlaybackState !== 'blocked') return;
    const handleUnlock = () => {
      void liveClientRef.current.unlockPlaybackIfBlocked();
    };
    window.addEventListener('pointerdown', handleUnlock, { once: true });
    window.addEventListener('keydown', handleUnlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, [diagnostics.audioPlaybackState]);

  const appendTranscript = useCallback(
    (speaker: 'user' | 'assistant' | 'system', text: string, urgent = false) => {
      if (!text.trim()) return;
      setTranscripts((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          speaker,
          text: text.trim(),
          timestamp: Date.now(),
          urgent,
        },
        ...prev.slice(0, 39),
      ]);
    },
    []
  );

  const upsertStreamingTurn = useCallback(
    (speaker: 'user' | 'assistant', chunk: string) => {
      if (!chunk) return;
      const activeIdRef =
        speaker === 'user' ? activeUserTurnIdRef : activeAssistantTurnIdRef;
      const otherIdRef =
        speaker === 'user' ? activeAssistantTurnIdRef : activeUserTurnIdRef;
      otherIdRef.current = null;

      if (!activeIdRef.current) {
        const newId = `${speaker}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        activeIdRef.current = newId;
        const cleanStart = chunk.trimStart();
        if (speaker === 'user') {
          setLastUnderstoodVoice(cleanStart);
          setInterimTranscript('');
        } else {
          setLatestResponse(cleanStart);
        }
        setTranscripts((prev) => [
          {
            id: newId,
            speaker,
            text: cleanStart,
            timestamp: Date.now(),
          },
          ...prev.slice(0, 39),
        ]);
        return;
      }

      const targetId = activeIdRef.current;
      setTranscripts((prev) =>
        prev.map((entry) => {
          if (entry.id !== targetId) return entry;
          const merged = mergeTranscriptChunk(entry.text, chunk);
          if (speaker === 'user') {
            setLastUnderstoodVoice(merged);
          } else {
            setLatestResponse(merged);
          }
          return { ...entry, text: merged };
        })
      );
    },
    []
  );

  const speakFallback = useCallback(
    async (text: string, priority: 'urgent' | 'normal' = 'normal', logToTranscript = true) => {
      const clean = text.trim();
      if (!clean) return;
      setLatestResponse(clean);
      if (logToTranscript) {
        appendTranscript('assistant', clean, priority === 'urgent');
      }
      if (liveClientRef.current.isConnected() && priority !== 'urgent') {
        return;
      }
      const cfg = settingsRef.current;
      await ttsService.speak(clean, {
        priority,
        language: cfg.language,
        rate: cfg.speechRate,
        volume: cfg.speechVolume,
        engine: cfg.voiceEngine,
        onError: (msg) => setApiStatusNote(msg),
      });
    },
    [appendTranscript]
  );

  const startCamera = useCallback(
    async (
      facing: CameraFacing = cameraFacingRef.current,
      waitForHardwareRelease = false
    ): Promise<boolean> => {
      setCameraError(null);
      stopCameraStream(streamRef.current);
      streamRef.current = null;
      setTorchEnabledState(false);

      try {
        const res = await startCameraStream(facing, waitForHardwareRelease);
        streamRef.current = res.stream;
        setCameraFacing(res.facingMode);
        setTorchSupported(res.torchSupported);
        setCameraActive(true);
        localVisionRef.current.reset();
        setDiagnostics((prev) => ({
          ...prev,
          cameraPermission: 'granted',
        }));

        if (videoRef.current) {
          const v = videoRef.current;
          v.muted = true;
          v.playsInline = true;
          v.setAttribute('playsinline', '');
          v.srcObject = res.stream;
          await v.play().catch(() => {});
          if (v.videoWidth > 0 && v.videoHeight > 0) {
            setDiagnostics((prev) => ({
              ...prev,
              cameraResolution: `${v.videoWidth}x${v.videoHeight}`,
            }));
          } else {
            v.onloadedmetadata = () => {
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setDiagnostics((prev) => ({
                  ...prev,
                  cameraResolution: `${v.videoWidth}x${v.videoHeight}`,
                }));
              }
            };
          }
        }
        return true;
      } catch (err) {
        const errName = (err as { name?: string })?.name || '';
        const denied = errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
        const msg = mapCameraError(err, settingsRef.current.language);
        setCameraError(msg);
        setCameraActive(false);
        setTorchSupported(false);
        setDiagnostics((prev) => ({
          ...prev,
          cameraPermission: denied ? 'denied' : 'unavailable',
          latestError: msg,
        }));
        appendTranscript('system', msg);
        return false;
      }
    },
    [appendTranscript]
  );

  const stopCamera = useCallback(() => {
    stopCameraStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchSupported(false);
    setTorchEnabledState(false);
    setDetectedObjects([]);
    setUrgentWarning(null);
    localVisionRef.current.reset();
  }, []);

  const switchCamera = useCallback(
    async (explicitFacing?: CameraFacing): Promise<boolean> => {
      const nextFacing: CameraFacing =
        explicitFacing ?? (cameraFacingRef.current === 'environment' ? 'user' : 'environment');
      return startCamera(nextFacing, true);
    },
    [startCamera]
  );

  const handleToggleTorch = useCallback(async (desiredState?: boolean): Promise<boolean> => {
    const next = typeof desiredState === 'boolean' ? desiredState : !torchEnabledRef.current;
    const ok = await setTorchEnabled(streamRef.current, next);
    if (ok) {
      setTorchEnabledState(next);
    }
    return ok;
  }, []);

  const captureFrame = useCallback((maxWidth = 640, quality = 0.72) => {
    if (!videoRef.current || !captureCanvasRef.current) return null;
    return captureVideoFrameBase64(videoRef.current, captureCanvasRef.current, {
      maxWidth,
      quality,
    });
  }, []);

  const runVisionAnalysis = useCallback(
    async (
      options: {
        mode?: AssistantMode;
        force?: boolean;
        zoneFilter?: SpatialZone;
        detailed?: boolean;
        overrideTarget?: string;
        silent?: boolean;
      } = {}
    ): Promise<VisionAnalysisResponse | null> => {
      if (!cameraActiveRef.current || !videoRef.current) {
        return null;
      }
      if (inFlightAnalysisRef.current && !options.force) return null;

      const activeMode = options.mode ?? AssistantMode.CONTINUOUS_AWARENESS;
      const lang = settingsRef.current.language;
      const localMetrics = localVisionRef.current.analyzeVideo(videoRef.current);

      if (localMetrics) {
        setLighting(localMetrics.lighting);
        setClarity(
          localMetrics.obstructionDetected
            ? 'obstructed'
            : localMetrics.isBlurry
            ? 'blurry'
            : 'clear'
        );
      }

      if (!isOnlineRef.current || Date.now() < quotaCooldownUntilRef.current) {
        if (localMetrics) {
          const fallback = localVisionRef.current.buildLocalFallbackResponse(localMetrics, lang);
          setDetectedObjects(fallback.objects);
          setUrgentWarning(fallback.urgentWarning);
          if (fallback.urgentWarning && !options.silent) {
            await speakFallback(fallback.urgentWarning, 'urgent');
          } else if (options.force && !options.silent) {
            await speakFallback(fallback.sceneSummary);
          }
          return fallback;
        }
        return null;
      }

      const frame = captureFrame(activeMode === AssistantMode.OBJECT_DETECTION ? 720 : 640, 0.72);
      if (!frame) return null;

      inFlightAnalysisRef.current = true;
      setIsAnalyzing(true);
      lastHazardCheckAtRef.current = Date.now();

      try {
        const res = await fetch('/api/vision/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: frame.base64,
            mimeType: 'image/jpeg',
            mode: activeMode,
            language: lang,
            targetObject: options.overrideTarget,
            previousSummary: previousSummaryRef.current,
            sceneMemory: sceneMemoryRef.current,
            detailed: Boolean(options.detailed ?? settingsRef.current.detailedSceneMode),
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          if (res.status === 429 || data.quotaExceeded) {
            quotaCooldownUntilRef.current = Date.now() + 30_000;
            setApiStatusNote('Free-tier rate limit reached briefly; local obstacle fallback active.');
          }
          return null;
        }

        const analysis = data as VisionAnalysisResponse;
        setApiStatusNote(null);
        setDetectedObjects(analysis.objects || []);
        setLighting(analysis.lighting);
        setClarity(analysis.clarity);
        setUrgentWarning(analysis.urgentWarning);

        if (analysis.sceneSummary) {
          previousSummaryRef.current = analysis.sceneSummary;
          sceneMemoryRef.current = [...sceneMemoryRef.current.slice(-4), analysis.sceneSummary];
        }

        // Proactive urgent obstacle alert
        if (analysis.urgentWarning && !options.silent) {
          if (
            analysis.urgentWarning !== lastSpokenAnnouncementRef.current ||
            Date.now() - lastAnnouncementAtRef.current > 6000
          ) {
            lastSpokenAnnouncementRef.current = analysis.urgentWarning;
            lastAnnouncementAtRef.current = Date.now();
            if (liveClientRef.current.isConnected()) {
              liveClientRef.current.playUrgentAlertTone();
              liveClientRef.current.clearPlaybackQueue();
              liveClientRef.current.sendText(
                `[PROACTIVE HAZARD ALERT] ${analysis.urgentWarning} — Give a brief 1-sentence safety warning in the user's conversation language.`
              );
            } else {
              await speakFallback(analysis.urgentWarning, 'urgent');
            }
          }
          return analysis;
        }

        if (options.force && !options.silent) {
          if (options.zoneFilter) {
            const inZone = analysis.objects.filter((o) => o.zone === options.zoneFilter);
            const reply =
              inZone.length > 0
                ? `In the camera's ${options.zoneFilter} view: ${inZone.map((i) => i.label).join(', ')}.`
                : `No clear objects appear in the ${options.zoneFilter} view.`;
            await speakFallback(reply);
          } else if (activeMode === AssistantMode.OBJECT_FINDER && analysis.targetGuidance) {
            await speakFallback(analysis.targetGuidance);
          } else if (analysis.sceneSummary) {
            await speakFallback(analysis.sceneSummary);
          }
        }

        return analysis;
      } catch {
        return null;
      } finally {
        inFlightAnalysisRef.current = false;
        setIsAnalyzing(false);
      }
    },
    [captureFrame, speakFallback]
  );

  const runOcrCapture = useCallback(
    async (silent = false): Promise<OcrResult | null> => {
      const lang = settingsRef.current.language;
      if (!cameraActiveRef.current) {
        if (!silent) {
          await speakFallback(
            lang === LanguageCode.HI
              ? 'टेक्स्ट पढ़ने के लिए कैमरा चालू करें।'
              : 'Camera is off. Say start camera to read text.'
          );
        }
        return null;
      }
      if (!isOnlineRef.current) {
        if (!silent) {
          await speakFallback('Internet is disconnected. OCR reading requires a network connection.');
        }
        return null;
      }

      const frame = captureFrame(1024, 0.88);
      if (!frame) return null;

      setIsAnalyzing(true);
      try {
        const res = await fetch('/api/vision/ocr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: frame.base64,
            mimeType: 'image/jpeg',
            language: lang,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) {
            await speakFallback(data.message || data.error || 'Could not read text right now.');
          }
          return null;
        }

        const ocr = data as OcrResult;
        setOcrResult(ocr);
        setApiStatusNote(null);

        if (!silent) {
          let spoken = '';
          if (ocr.clarityStatus !== ClarityStatus.CLEAR && ocr.guidance) {
            spoken += `${ocr.guidance} `;
          }
          if (ocr.extractedText) {
            spoken += ocr.extractedText;
          } else if (!spoken) {
            spoken = 'No readable text was detected in this view.';
          }
          if (ocr.isMedicinePackaging) {
            spoken +=
              ' Note: This is visible text only and not medical advice. Confirm dosage with a doctor or pharmacist.';
          }
          await speakFallback(spoken);
        }
        return ocr;
      } catch {
        if (!silent) {
          await speakFallback('Network error while reading text.');
        }
        return null;
      } finally {
        setIsAnalyzing(false);
      }
    },
    [captureFrame, speakFallback]
  );

  const runColorCheck = useCallback(
    async (query: string, silent = false): Promise<ColorRecognitionResult | null> => {
      if (!cameraActiveRef.current) return null;
      const frame = captureFrame(640, 0.75);
      if (!frame) return null;

      setIsAnalyzing(true);
      try {
        const res = await fetch('/api/vision/color', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: frame.base64,
            mimeType: 'image/jpeg',
            query,
            language: settingsRef.current.language,
          }),
        });
        const data = (await res.json()) as ColorRecognitionResult & { message?: string };
        if (!res.ok) {
          if (!silent) await speakFallback(data.message || 'Could not identify color right now.');
          return null;
        }
        if (!silent) {
          const reply = data.lightingNote ? `${data.description} ${data.lightingNote}` : data.description;
          await speakFallback(reply);
        }
        return data;
      } catch {
        return null;
      } finally {
        setIsAnalyzing(false);
      }
    },
    [captureFrame, speakFallback]
  );

  const deactivateAssistant = useCallback(() => {
    intentionalStopRef.current = true;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    setAssistantActive(false);
    setAssistantStatus('standby');
    setConnectionStatus('disconnected');
    setLiveConnected(false);
    setGuidanceActive(false);
    guidanceActiveRef.current = false;
    guidanceGoalRef.current = '';
    setGuidanceInFlight(false);
    lastGuidanceSpokenRef.current = '';
    currentUserTurnTextRef.current = '';
    disconnectNotifiedRef.current = false;
    setMicLevel(0);
    micLevelRef.current = 0;
    setSpeakerLevel(0);
    setInterimTranscript('');
    activeUserTurnIdRef.current = null;
    activeAssistantTurnIdRef.current = null;
    pendingToolCountRef.current = 0;
    pendingLivePromptRef.current = null;

    sttService.stop();
    voiceRecorderService.cancel();
    setIsRecordingClip(false);
    liveClientRef.current.disconnect(true);
    stopCamera();
    ttsService.stop();
    setDiagnostics((prev) => ({
      ...prev,
      geminiConnection: 'disconnected',
      micAudioInput: 'inactive',
      micRms: 0,
      audioPlaybackState: 'idle',
      inputAudioCtxState: 'closed',
      outputAudioCtxState: 'closed',
    }));
  }, [setGuidanceInFlight, stopCamera]);

  // Execute tool calls requested autonomously by Gemini Live
  const handleLiveToolCall = useCallback(
    async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
      setAssistantStatus('thinking');

      if (name === 'capture_and_read_text') {
        if (!cameraActiveRef.current) {
          return {
            ok: false,
            error: 'camera_off',
            message: 'The camera is currently off. Ask the user or start the camera first.',
          };
        }
        // Push a fresh high-res frame straight into Gemini Live first so Live always sees sharp text
        const hiResFrame = captureFrame(1024, 0.88);
        if (hiResFrame && liveClientRef.current.sendVideoFrame(hiResFrame.base64)) {
          setDiagnostics((prev) => ({
            ...prev,
            cameraFramesSent: prev.cameraFramesSent + 1,
            cameraResolution: `${hiResFrame.width}x${hiResFrame.height}`,
          }));
        }

        if (Date.now() < quotaCooldownUntilRef.current) {
          return {
            ok: false,
            error: 'ocr_rate_limited',
            freshFrameSent: Boolean(hiResFrame),
            fallbackInstruction:
              'A fresh high-resolution camera frame was just captured and sent to you. Read only clearly visible printed text directly from that fresh frame, and ask the user to move closer/steadier if blurry.',
          };
        }

        const ocr = await runOcrCapture(true);
        if (!ocr) {
          return {
            ok: false,
            error: 'ocr_unavailable',
            freshFrameSent: Boolean(hiResFrame),
            fallbackInstruction:
              'High-resolution REST OCR is temporarily unavailable or rate-limited, so a fresh high-resolution frame was sent to your live stream. Read only clearly legible text directly from that latest frame without guessing.',
          };
        }
        return {
          ok: true,
          extractedText: ocr.extractedText,
          detectedLanguage: ocr.detectedLanguage,
          documentType: ocr.documentType,
          clarityStatus: ocr.clarityStatus,
          guidance: ocr.guidance,
          isMedicinePackaging: ocr.isMedicinePackaging,
        };
      }

      if (name === 'analyze_surroundings') {
        if (!cameraActiveRef.current) {
          return { ok: false, error: 'camera_off', message: 'Camera is currently off.' };
        }
        const detailed = args.detailLevel === 'detailed';
        const analysis = await runVisionAnalysis({
          mode: detailed ? AssistantMode.SCENE_DESCRIPTION : AssistantMode.OBJECT_DETECTION,
          detailed,
          force: true,
          silent: true,
        });
        localVisionRef.current.commitAnchor(videoRef.current);
        if (!analysis) {
          return {
            ok: false,
            error: 'vision_unavailable',
            fallbackInstruction:
              'Analyze the surroundings directly from your latest live camera frame, noting Left, Center, Right positions and any visible hazards honestly.',
          };
        }
        return {
          ok: true,
          sceneSummary: analysis.sceneSummary,
          urgentWarning: analysis.urgentWarning,
          lighting: analysis.lighting,
          clarity: analysis.clarity,
          objects: analysis.objects.map((o) => ({
            label: o.label,
            zone: o.zone,
            isObstacle: o.isObstacle,
            urgency: o.urgency,
            approximateColor: o.approximateColor,
          })),
        };
      }

      if (name === 'find_object') {
        if (!cameraActiveRef.current) {
          return { ok: false, error: 'camera_off', message: 'Camera is currently off.' };
        }
        const objectName = typeof args.objectName === 'string' ? args.objectName : 'object';
        const analysis = await runVisionAnalysis({
          mode: AssistantMode.OBJECT_FINDER,
          overrideTarget: objectName,
          force: true,
          silent: true,
        });
        localVisionRef.current.commitAnchor(videoRef.current);
        if (!analysis) {
          return {
            ok: false,
            targetFound: false,
            fallbackInstruction: `Check your latest live camera frame directly for ${objectName}. Only report it if clearly visible and give Left/Center/Right guidance.`,
          };
        }
        return {
          ok: true,
          targetFound: analysis.targetFound,
          targetGuidance: analysis.targetGuidance,
          objects: analysis.objects.map((o) => ({ label: o.label, zone: o.zone })),
        };
      }

      if (name === 'identify_color') {
        if (!cameraActiveRef.current) {
          return { ok: false, error: 'camera_off', message: 'Camera is currently off.' };
        }
        const query = typeof args.query === 'string' ? args.query : 'What color is this?';
        const color = await runColorCheck(query, true);
        if (!color) {
          return {
            ok: false,
            fallbackInstruction:
              'Estimate the color directly from your latest live camera frame while mentioning lighting conditions and uncertainty if dim.',
          };
        }
        return {
          ok: true,
          description: color.description,
          lightingNote: color.lightingNote,
          uncertain: color.uncertain,
        };
      }

      if (name === 'control_camera') {
        const action = String(args.action || '');
        if (action === 'stop') {
          stopCamera();
          return { ok: true, cameraActive: false };
        }
        if (action === 'start') {
          const ok = await startCamera(cameraFacingRef.current);
          return { ok, cameraActive: ok, facing: cameraFacingRef.current };
        }
        if (action === 'switch_front') {
          const ok = await switchCamera('user');
          return { ok, cameraActive: ok, facing: 'user' };
        }
        if (action === 'switch_rear') {
          const ok = await switchCamera('environment');
          return { ok, cameraActive: ok, facing: 'environment' };
        }
        if (action === 'switch_toggle') {
          const ok = await switchCamera();
          return { ok, cameraActive: ok, facing: cameraFacingRef.current };
        }
        if (action === 'flashlight_on') {
          const ok = await handleToggleTorch(true);
          return { ok, torchEnabled: ok };
        }
        if (action === 'flashlight_off') {
          const ok = await handleToggleTorch(false);
          return { ok, torchEnabled: false };
        }
        if (action === 'flashlight_toggle') {
          const ok = await handleToggleTorch();
          return { ok, torchEnabled: torchEnabledRef.current };
        }
        return { ok: false, error: 'unknown_camera_action' };
      }

      if (name === 'control_guidance') {
        const action = String(args.action || '').toLowerCase();
        const goal = typeof args.goal === 'string' ? args.goal.trim() : '';

        if (action === 'stop') {
          setGuidanceActive(false);
          guidanceActiveRef.current = false;
          guidanceGoalRef.current = '';
          setGuidanceInFlight(false);
          return {
            ok: true,
            guidanceActive: false,
            instruction:
              'Confirm briefly in the user language that continuous environmental guidance has stopped while you continue listening.',
          };
        }

        setGuidanceActive(true);
        guidanceActiveRef.current = true;
        setAwarenessPaused(false);
        guidanceGoalRef.current = goal;
        disconnectNotifiedRef.current = false;

        if (!cameraActiveRef.current) {
          await startCamera(cameraFacingRef.current);
        }

        let freshFrameSent = false;
        if (cameraActiveRef.current && videoRef.current) {
          const freshFrame = captureFrame(640, 0.75);
          if (freshFrame && liveClientRef.current.sendVideoFrame(freshFrame.base64)) {
            freshFrameSent = true;
            setDiagnostics((prev) => ({
              ...prev,
              cameraFramesSent: prev.cameraFramesSent + 1,
              cameraResolution: `${freshFrame.width}x${freshFrame.height}`,
            }));
          }
          localVisionRef.current.commitAnchor(videoRef.current);
        }
        lastGuidanceTriggerAtRef.current = Date.now();

        return {
          ok: true,
          guidanceActive: true,
          cameraActive: cameraActiveRef.current,
          freshFrameSent,
          goal: goal || 'general environmental guidance',
          instruction: cameraActiveRef.current
            ? 'Continuous guidance is now active. Immediately speak 1-2 short, natural human-like sentences describing the latest camera frame (Left, Center, Right, obstacles, doors/open areas), prioritizing urgent hazards first without exact meters or step counts.'
            : 'Camera is currently unavailable or denied. Inform the user honestly and ask them to verify the path with their cane or mobility aid.',
        };
      }

      if (name === 'control_awareness') {
        const paused = args.action === 'pause';
        setAwarenessPaused(paused);
        return { ok: true, awarenessPaused: paused };
      }

      if (name === 'control_speech') {
        const action = String(args.action || '');
        if (action === 'stop_speaking') {
          liveClientRef.current.clearPlaybackQueue();
          ttsService.stop();
          return { ok: true, stopped: true };
        }
        if (action === 'slower') {
          const nextRate = Math.max(0.65, Number((settingsRef.current.speechRate - 0.15).toFixed(2)));
          setSettings((prev) => ({ ...prev, speechRate: nextRate }));
          return {
            ok: true,
            speechRate: nextRate,
            instruction: 'Speak slightly slower and clearer from now on.',
          };
        }
        if (action === 'faster') {
          const nextRate = Math.min(1.55, Number((settingsRef.current.speechRate + 0.15).toFixed(2)));
          setSettings((prev) => ({ ...prev, speechRate: nextRate }));
          return {
            ok: true,
            speechRate: nextRate,
            instruction: 'Speak slightly faster from now on.',
          };
        }
        if (action === 'repeat_last') {
          return {
            ok: true,
            lastResponse: latestResponse || 'No previous message yet.',
          };
        }
      }

      if (name === 'set_language_preference') {
        const lang = args.language === 'hi' ? LanguageCode.HI : LanguageCode.EN;
        conversationLangHintRef.current = lang === LanguageCode.HI ? 'hi' : 'en';
        setSettings((prev) => ({ ...prev, language: lang }));
        return { ok: true, language: lang };
      }

      if (name === 'toggle_settings_panel') {
        setSettingsOpen(Boolean(args.open));
        return { ok: true, open: Boolean(args.open) };
      }

      if (name === 'stop_visionmate') {
        window.setTimeout(() => {
          deactivateAssistant();
        }, 1600);
        return {
          ok: true,
          shuttingDown: true,
          instruction: 'Say a brief 1-sentence goodbye in the user language.',
        };
      }

      return { ok: true };
    },
    [
      captureFrame,
      deactivateAssistant,
      handleToggleTorch,
      latestResponse,
      runColorCheck,
      runOcrCapture,
      runVisionAnalysis,
      setGuidanceInFlight,
      startCamera,
      stopCamera,
      switchCamera,
    ]
  );

  const handleLiveToolCallRef = useRef(handleLiveToolCall);
  useEffect(() => {
    handleLiveToolCallRef.current = handleLiveToolCall;
  }, [handleLiveToolCall]);

  // Forward declarations via refs for clean reconnect & fallback
  const startLiveConversationRef = useRef<() => Promise<void>>(async () => {});

  const startVoiceFallback = useCallback(() => {
    if (!assistantActiveRef.current) return;
    setAssistantStatus('fallback');
    if (!sttService.isSupported()) {
      setMicError(
        'Live voice disconnected and continuous browser speech is unsupported here. Use Accessibility -> Record Voice Clip or reconnect.'
      );
      return;
    }
    sttService.start(settingsRef.current.language, {
      onInterimTranscript: (txt) => setInterimTranscript(txt),
      onFinalTranscript: (txt) => {
        setInterimTranscript('');
        void handleFallbackTextInputRef.current(txt, true);
      },
      onListeningChange: (listening) => {
        if (assistantActiveRef.current && !liveClientRef.current.isConnected()) {
          setAssistantStatus(listening ? 'fallback' : 'standby');
        }
      },
      onError: (msg, fatal) => {
        setMicError(msg);
        if (fatal) appendTranscript('system', msg);
      },
    });
  }, [appendTranscript]);

  const startLiveConversation = useCallback(async () => {
    if (!assistantActiveRef.current) return;
    if (!isOnlineRef.current) {
      setConnectionStatus('offline');
      setAssistantStatus('fallback');
      return;
    }

    sttService.stop();
    ttsService.stop();
    setMicError(null);
    setConnectionStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');
    setAssistantStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

    await liveClientRef.current.connect('auto', {
      onReady: () => {
        reconnectAttemptsRef.current = 0;
        pendingToolCountRef.current = 0;
        disconnectNotifiedRef.current = false;
        setGuidanceInFlight(false);
        setLiveConnected(true);
        setConnectionStatus('connected');
        setApiStatusNote(null);

        if (guidanceActiveRef.current && cameraActiveRef.current && videoRef.current) {
          const frame = captureFrame(640, 0.72);
          if (frame) {
            liveClientRef.current.sendVideoFrame(frame.base64);
          }
          localVisionRef.current.commitAnchor(videoRef.current);
        }

        const queuedPrompt = pendingLivePromptRef.current;
        if (queuedPrompt) {
          pendingLivePromptRef.current = null;
          setAssistantStatus('thinking');
          liveClientRef.current.sendText(queuedPrompt);
        } else {
          setAssistantStatus('listening');
        }
      },
      onInputTranscript: (chunk) => {
        userLastSpokeAtRef.current = Date.now();
        currentUserTurnTextRef.current = mergeTranscriptChunk(
          currentUserTurnTextRef.current,
          chunk
        );
        conversationLangHintRef.current = detectConversationLanguageHint(
          currentUserTurnTextRef.current,
          conversationLangHintRef.current
        );
        if (guidanceInFlightRef.current) {
          setGuidanceInFlight(false);
        }
        upsertStreamingTurn('user', chunk);
      },
      onOutputTranscript: (chunk) => {
        upsertStreamingTurn('assistant', chunk);
      },
      onSpeakingChange: (speaking) => {
        if (!assistantActiveRef.current) return;
        if (speaking) {
          setAssistantStatus('speaking');
        } else {
          if (pendingToolCountRef.current === 0) {
            setGuidanceInFlight(false);
          }
          setAssistantStatus(pendingToolCountRef.current > 0 ? 'thinking' : 'listening');
        }
      },
      onTurnComplete: () => {
        activeUserTurnIdRef.current = null;
        activeAssistantTurnIdRef.current = null;
        currentUserTurnTextRef.current = '';
        setGuidanceInFlight(false);
        if (guidanceActiveRef.current) {
          if (latestResponseRef.current) {
            lastGuidanceSpokenRef.current = latestResponseRef.current;
          }
          if (videoRef.current && cameraActiveRef.current) {
            localVisionRef.current.commitAnchor(videoRef.current);
          }
        }
        if (
          assistantActiveRef.current &&
          pendingToolCountRef.current === 0 &&
          assistantStatusRef.current !== 'speaking'
        ) {
          setAssistantStatus('listening');
        }
      },
      onGoAway: () => {
        // Proactively refresh Live session cleanly before server timeout
        if (assistantActiveRef.current && !intentionalStopRef.current) {
          reconnectAttemptsRef.current = 1;
          void startLiveConversationRef.current();
        }
      },
      onAudioLevel: (mic, speaker) => {
        micLevelRef.current = mic;
        setMicLevel(mic);
        setSpeakerLevel(speaker);
      },
      onDiagnosticsChange: (patch) => {
        setDiagnostics((prev) => ({ ...prev, ...patch }));
      },
      onToolCall: async (name, args) => {
        pendingToolCountRef.current += 1;
        setAssistantStatus('thinking');
        try {
          return await handleLiveToolCallRef.current(name, args);
        } finally {
          pendingToolCountRef.current = Math.max(0, pendingToolCountRef.current - 1);
        }
      },
      onError: (msg, quotaExceeded, apiKeyInvalid) => {
        setMicError(msg);
        setLiveConnected(false);
        setGuidanceInFlight(false);
        setDiagnostics((prev) => ({
          ...prev,
          latestError: msg,
          ...(apiKeyInvalid ? { apiAuth: 'invalid' } : {}),
          ...(quotaExceeded ? { apiAuth: 'rate_limited' } : {}),
        }));
        if (quotaExceeded) {
          quotaCooldownUntilRef.current = Date.now() + 30_000;
          setApiStatusNote('Free-tier quota limit reached briefly; switching to fallback mode.');
        }
        if (/permission denied/i.test(msg)) {
          intentionalStopRef.current = true;
          setConnectionStatus('disconnected');
          setAssistantStatus('fallback');
        }
      },
      onClosed: () => {
        setLiveConnected(false);
        setGuidanceInFlight(false);
        setMicLevel(0);
        micLevelRef.current = 0;
        setSpeakerLevel(0);
        activeUserTurnIdRef.current = null;
        activeAssistantTurnIdRef.current = null;

        if (!assistantActiveRef.current || intentionalStopRef.current) {
          setConnectionStatus('disconnected');
          setAssistantStatus('standby');
          return;
        }

        const isHindi =
          conversationLangHintRef.current === 'hi' ||
          conversationLangHintRef.current === 'hinglish' ||
          settingsRef.current.language === LanguageCode.HI;

        if (!isOnlineRef.current) {
          setConnectionStatus('offline');
          setAssistantStatus('fallback');
          if (guidanceActiveRef.current && !disconnectNotifiedRef.current) {
            disconnectNotifiedRef.current = true;
            void speakFallback(
              isHindi
                ? 'Internet connection toot gaya hai. Live guidance ruk gayi hai, kripya apni chhadi ya mobility aid ka upyog karein.'
                : 'Internet connection dropped. Live visual guidance is paused; please use your mobility aid.',
              'urgent'
            );
          }
          return;
        }

        if (reconnectAttemptsRef.current < 4) {
          reconnectAttemptsRef.current += 1;
          const delay = Math.min(5000, 1000 * reconnectAttemptsRef.current);
          setConnectionStatus('reconnecting');
          setAssistantStatus('reconnecting');
          reconnectTimerRef.current = window.setTimeout(() => {
            if (assistantActiveRef.current && !intentionalStopRef.current) {
              void startLiveConversationRef.current();
            }
          }, delay);
        } else {
          setConnectionStatus('disconnected');
          if (guidanceActiveRef.current && !disconnectNotifiedRef.current) {
            disconnectNotifiedRef.current = true;
            void speakFallback(
              isHindi
                ? 'Live visual connection ruk gaya hai. Fallback mode chalu hai, kripya savdhani aur mobility aid ka upyog karein.'
                : 'Live visual connection was interrupted. Fallback monitoring is active; please use your mobility aid.',
              'urgent'
            );
          }
          startVoiceFallback();
        }
      },
    });
  }, [captureFrame, setGuidanceInFlight, speakFallback, startVoiceFallback, upsertStreamingTurn]);

  useEffect(() => {
    startLiveConversationRef.current = startLiveConversation;
  }, [startLiveConversation]);

  // Fallback structured intent execution (when Live is disconnected or using typed/sample/clip fallback)
  const executeFallbackIntent = useCallback(
    async (
      cmd: {
        intent: string;
        targetObject?: string | null;
        zoneFilter?: string | null;
        spokenReply?: string | null;
        requiresOcr?: boolean;
        requiresColorCheck?: boolean;
        requiresVisionAnalysis?: boolean;
      },
      cleanedText: string
    ): Promise<boolean> => {
      const cfg = settingsRef.current;
      switch (cmd.intent) {
        case 'stop_speaking':
          ttsService.stop();
          liveClientRef.current.clearPlaybackQueue();
          return true;
        case 'repeat_last':
          await ttsService.repeatLast({
            language: cfg.language,
            rate: cfg.speechRate,
            volume: cfg.speechVolume,
            engine: cfg.voiceEngine,
          });
          return true;
        case 'activate_camera':
          await startCamera();
          await speakFallback('Camera started.');
          return true;
        case 'stop_camera':
          stopCamera();
          await speakFallback('Camera stopped.');
          return true;
        case 'switch_camera': {
          const ok = await switchCamera();
          if (ok) await speakFallback('Camera switched.');
          return true;
        }
        case 'toggle_flashlight': {
          const ok = await handleToggleTorch();
          await speakFallback(ok ? 'Flashlight toggled.' : 'Flashlight unavailable on this camera.');
          return true;
        }
        case 'open_settings':
          setSettingsOpen(true);
          return true;
        case 'close_settings':
          setSettingsOpen(false);
          return true;
        case 'switch_language_hi':
          conversationLangHintRef.current = 'hi';
          setSettings((prev) => ({ ...prev, language: LanguageCode.HI }));
          await speakFallback('अब मैं हिंदी में बात करूँगा।');
          return true;
        case 'switch_language_en':
          conversationLangHintRef.current = 'en';
          setSettings((prev) => ({ ...prev, language: LanguageCode.EN }));
          await speakFallback('Okay, I will speak in English.');
          return true;
        case 'start_guidance': {
          setGuidanceActive(true);
          guidanceActiveRef.current = true;
          setAwarenessPaused(false);
          guidanceGoalRef.current = cmd.targetObject || '';
          disconnectNotifiedRef.current = false;
          if (!cameraActiveRef.current) {
            await startCamera(cameraFacingRef.current);
          }
          localVisionRef.current.commitAnchor(videoRef.current);
          lastGuidanceTriggerAtRef.current = Date.now();
          if (cmd.targetObject) {
            await runVisionAnalysis({
              mode: AssistantMode.OBJECT_FINDER,
              overrideTarget: cmd.targetObject,
              force: true,
              silent: false,
            });
          } else {
            await runVisionAnalysis({
              mode: AssistantMode.CONTINUOUS_AWARENESS,
              force: true,
              silent: false,
            });
          }
          return true;
        }
        case 'stop_guidance': {
          setGuidanceActive(false);
          guidanceActiveRef.current = false;
          guidanceGoalRef.current = '';
          setGuidanceInFlight(false);
          const isHindi =
            conversationLangHintRef.current === 'hi' ||
            conversationLangHintRef.current === 'hinglish' ||
            cfg.language === LanguageCode.HI;
          await speakFallback(
            isHindi
              ? 'Continuous guidance band kar di gayi hai. Main abhi bhi sun raha hoon.'
              : 'Continuous guidance stopped. I am still listening.'
          );
          return true;
        }
        case 'pause_awareness':
          setAwarenessPaused(true);
          await speakFallback('Proactive hazard scan paused.');
          return true;
        case 'resume_awareness':
          setAwarenessPaused(false);
          await speakFallback('Proactive hazard scan resumed.');
          return true;
        case 'stop_listening':
        case 'exit_assistant':
          deactivateAssistant();
          return true;
        case 'read_ocr':
          await runOcrCapture(false);
          return true;
        case 'identify_color':
          await runColorCheck(cleanedText, false);
          return true;
        case 'find_object':
          if (cmd.targetObject) {
            await runVisionAnalysis({
              mode: AssistantMode.OBJECT_FINDER,
              overrideTarget: cmd.targetObject,
              force: true,
              silent: false,
            });
            return true;
          }
          return false;
        case 'describe_left':
        case 'describe_right':
        case 'describe_front': {
          const zone =
            cmd.zoneFilter === 'left'
              ? SpatialZone.LEFT
              : cmd.zoneFilter === 'right'
              ? SpatialZone.RIGHT
              : SpatialZone.CENTER;
          await runVisionAnalysis({
            mode: AssistantMode.OBJECT_DETECTION,
            zoneFilter: zone,
            force: true,
            silent: false,
          });
          return true;
        }
        case 'describe_scene':
        case 'describe_scene_detailed':
        case 'check_obstacle':
        case 'list_objects':
          await runVisionAnalysis({
            mode: AssistantMode.SCENE_DESCRIPTION,
            force: true,
            detailed: cmd.intent === 'describe_scene_detailed',
            silent: false,
          });
          return true;
        default:
          if (cmd.requiresOcr) {
            await runOcrCapture(false);
            return true;
          }
          if (cmd.requiresColorCheck) {
            await runColorCheck(cleanedText, false);
            return true;
          }
          if (cmd.requiresVisionAnalysis) {
            await runVisionAnalysis({ mode: AssistantMode.OBJECT_DETECTION, force: true, silent: false });
            return true;
          }
          return false;
      }
    },
    [
      deactivateAssistant,
      handleToggleTorch,
      runColorCheck,
      runOcrCapture,
      runVisionAnalysis,
      setGuidanceInFlight,
      speakFallback,
      startCamera,
      stopCamera,
      switchCamera,
    ]
  );

  const handleFallbackTextInput = useCallback(
    async (rawSpeech: string, bypassWakeFilter = true) => {
      const { matched, cleaned } = extractWakeCommand(
        rawSpeech,
        bypassWakeFilter ? false : settingsRef.current.wakePhraseRequired
      );
      if (!matched) return;

      userLastSpokeAtRef.current = Date.now();
      conversationLangHintRef.current = detectConversationLanguageHint(
        cleaned,
        conversationLangHintRef.current
      );
      setLastUnderstoodVoice(cleaned);
      appendTranscript('user', cleaned);

      // If Gemini Live is connected or connecting, route directly through Live
      if (liveClientRef.current.isConnected()) {
        setGuidanceInFlight(false);
        setAssistantStatus('thinking');
        liveClientRef.current.sendText(cleaned);
        return;
      }
      if (assistantActiveRef.current && assistantStatusRef.current === 'connecting') {
        pendingLivePromptRef.current = cleaned;
        setAssistantStatus('connecting');
        return;
      }

      const localCmd = parseLocalVoiceCommand(cleaned);
      if (localCmd) {
        const handled = await executeFallbackIntent(localCmd, cleaned);
        if (handled) return;
      }

      if (!isOnlineRef.current) {
        await speakFallback('Internet is disconnected. Local obstacle and camera controls remain available.');
        return;
      }

      setIsAnalyzing(true);
      setAssistantStatus('thinking');
      try {
        const frame = cameraActiveRef.current ? captureFrame(640, 0.72) : null;
        const res = await fetch('/api/assistant/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: cleaned,
            imageBase64: frame?.base64,
            mimeType: 'image/jpeg',
            language: 'auto',
            currentMode: AssistantMode.VOICE_CONVERSATION,
            sceneMemory: sceneMemoryRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          await speakFallback(data.message || data.error || 'Could not process request.');
          return;
        }
        const executed = await executeFallbackIntent(data, cleaned);
        if (!executed && data.spokenReply) {
          await speakFallback(data.spokenReply);
        }
      } catch {
        await speakFallback('Network error contacting VisionMate.');
      } finally {
        setIsAnalyzing(false);
        if (assistantActiveRef.current && !liveClientRef.current.isConnected()) {
          setAssistantStatus('fallback');
        }
      }
    },
    [appendTranscript, captureFrame, executeFallbackIntent, speakFallback]
  );

  const handleFallbackTextInputRef = useRef(handleFallbackTextInput);
  useEffect(() => {
    handleFallbackTextInputRef.current = handleFallbackTextInput;
  }, [handleFallbackTextInput]);

  // Manual Voice Clip fallback inside Accessibility drawer
  const handleToggleVoiceClip = useCallback(async () => {
    ttsService.unlockAudio();
    liveClientRef.current.prepareAudioContexts();

    if (isRecordingClip) {
      setIsRecordingClip(false);
      const recorded = await voiceRecorderService.stop();
      if (!recorded) return;

      if (!isOnlineRef.current) {
        await speakFallback('Internet connection is needed for voice clip processing.');
        return;
      }

      setIsAnalyzing(true);
      setAssistantStatus('thinking');
      try {
        const frame = cameraActiveRef.current ? captureFrame(640, 0.72) : null;
        const res = await fetch('/api/assistant/voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: recorded.base64,
            audioMimeType: recorded.mimeType,
            imageBase64: frame?.base64,
            imageMimeType: 'image/jpeg',
            language: 'auto',
            currentMode: AssistantMode.VOICE_CONVERSATION,
            sceneMemory: sceneMemoryRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          await speakFallback(data.message || data.error || 'Could not process voice audio.');
          return;
        }
        const spokenTranscript = String(data.transcript || '').trim();
        if (spokenTranscript) {
          setLastUnderstoodVoice(spokenTranscript);
          appendTranscript('user', spokenTranscript);
        }
        const executed = await executeFallbackIntent(data, spokenTranscript || 'voice command');
        if (!executed && data.spokenReply) {
          await speakFallback(data.spokenReply);
        }
      } catch {
        await speakFallback('Network error processing your voice clip.');
      } finally {
        setIsAnalyzing(false);
      }
      return;
    }

    setMicError(null);
    ttsService.stop();
    try {
      await voiceRecorderService.start();
      setIsRecordingClip(true);
    } catch {
      setMicError('Unable to record microphone audio in this browser.');
    }
  }, [appendTranscript, captureFrame, executeFallbackIntent, isRecordingClip, speakFallback]);

  // ONE-TAP ACTIVATION / EMERGENCY STOP
  const handleToggleAssistant = useCallback(async () => {
    // Synchronously unlock audio inside the user click/tap gesture for iOS Safari & Android Chrome
    ttsService.unlockAudio();
    liveClientRef.current.prepareAudioContexts();

    if (assistantActiveRef.current) {
      deactivateAssistant();
      return;
    }

    intentionalStopRef.current = false;
    reconnectAttemptsRef.current = 0;
    setAssistantActive(true);
    setAwarenessPaused(false);
    setAssistantStatus('connecting');
    setConnectionStatus('connecting');
    setLatestResponse('');
    setMicError(null);
    setDiagnostics((prev) => ({
      ...prev,
      cameraFramesSent: 0,
      audioPacketsSent: 0,
      aiResponsesReceived: 0,
      audioResponsesReceived: 0,
      latestError: null,
    }));

    // Start camera first, then microphone + Gemini Live sequentially to avoid mobile getUserMedia races
    await startCamera(cameraFacingRef.current);
    if (!assistantActiveRef.current) return;
    await startLiveConversation();
  }, [deactivateAssistant, startCamera, startLiveConversation]);

  // Immediate first camera frame + continuous 1 FPS live video streaming to Gemini Live
  useEffect(() => {
    if (!assistantActive || !cameraActive || !liveConnected) return;

    let firstFrameSent = false;
    const pushFrame = (forceSend: boolean) => {
      if (!liveClientRef.current.isConnected() || !videoRef.current) return;
      const metrics = localVisionRef.current.analyzeVideo(videoRef.current);
      if (metrics) {
        setLighting(metrics.lighting);
        setClarity(metrics.isBlurry ? 'blurry' : 'clear');
      }
      const now = Date.now();
      const hasMotion = !metrics || metrics.motionDelta > 0.015;
      if (forceSend || hasMotion || now - lastVideoFrameAtRef.current >= 1500) {
        const frame = captureFrame(640, 0.72);
        if (frame && liveClientRef.current.sendVideoFrame(frame.base64)) {
          lastVideoFrameAtRef.current = now;
          firstFrameSent = true;
          setDiagnostics((prev) => ({
            ...prev,
            cameraFramesSent: prev.cameraFramesSent + 1,
            cameraResolution: `${frame.width}x${frame.height}`,
          }));
        }
      }
    };

    // Push frame #1 immediately (retry quickly if video element is still warming up)
    pushFrame(true);
    const warmupTimer = window.setInterval(() => {
      if (firstFrameSent) {
        window.clearInterval(warmupTimer);
        return;
      }
      pushFrame(true);
    }, 250);

    const timer = window.setInterval(() => {
      pushFrame(false);
    }, 1000);

    return () => {
      window.clearInterval(warmupTimer);
      window.clearInterval(timer);
    };
  }, [assistantActive, cameraActive, captureFrame, liveConnected]);

  // Adaptive Continuous Environmental Guidance & Proactive Hazard Awareness Loop
  useEffect(() => {
    if (!assistantActive || !cameraActive || awarenessPaused) return;

    const pushFreshFrameToLive = (): boolean => {
      const frame = captureFrame(640, 0.72);
      if (frame && liveClientRef.current.sendVideoFrame(frame.base64)) {
        lastVideoFrameAtRef.current = Date.now();
        setDiagnostics((prev) => ({
          ...prev,
          cameraFramesSent: prev.cameraFramesSent + 1,
          cameraResolution: `${frame.width}x${frame.height}`,
        }));
        return true;
      }
      return false;
    };

    const pollMs = guidanceActive ? 1200 : settings.scanIntervalMs;

    const timer = window.setInterval(() => {
      if (!videoRef.current) return;
      const metrics = localVisionRef.current.analyzeVideo(videoRef.current);
      if (!metrics) return;

      setLighting(metrics.lighting);
      setClarity(
        metrics.obstructionDetected ? 'obstructed' : metrics.isBlurry ? 'blurry' : 'clear'
      );

      const now = Date.now();
      const langDirective = getLanguageDirective(
        conversationLangHintRef.current,
        settingsRef.current.language
      );
      const isHindiFallback =
        conversationLangHintRef.current === 'hi' ||
        conversationLangHintRef.current === 'hinglish' ||
        settingsRef.current.language === LanguageCode.HI;

      // Active Continuous Navigation Guidance Mode
      if (guidanceActiveRef.current) {
        // 1. Immediate Camera Obstruction or Extreme Darkness Alert
        if (
          (metrics.obstructionDetected || metrics.lighting === LightingCondition.DARK) &&
          now - lastObstructionAlertAtRef.current > 9000 &&
          now - userLastSpokeAtRef.current > 1500
        ) {
          lastObstructionAlertAtRef.current = now;
          lastGuidanceTriggerAtRef.current = now;
          localVisionRef.current.commitAnchor();

          const obstructionMsg = isHindiFallback
            ? 'कैमरे का दृश्य स्पष्ट नहीं या बहुत अंधेरा है। कृपया रुकें और अपने सफेद बेंत या मोबिलिटी एड से रास्ता जांचें।'
            : 'Camera view appears blocked or very dark. Please stop and check the path with your cane or mobility aid.';
          setUrgentWarning(obstructionMsg);

          if (liveClientRef.current.isConnected()) {
            liveClientRef.current.clearPlaybackQueue();
            liveClientRef.current.playUrgentAlertTone();
            pushFreshFrameToLive();
            setGuidanceInFlight(true);
            liveClientRef.current.sendText(
              `[PROACTIVE OBSTRUCTION ALERT] The camera view became very dark or obstructed/unclear. ${langDirective} Immediately ask the user in 1 brief sentence to stop and check the path using their white cane or mobility aid.`
            );
          } else {
            void speakFallback(obstructionMsg, 'urgent');
          }
          return;
        }

        // 2. Proactive Live Gemini Multimodal Guidance (only when scene changes meaningfully or urgent motion occurs)
        if (liveClientRef.current.isConnected()) {
          if (guidanceInFlightRef.current || pendingToolCountRef.current > 0) {
            return;
          }
          if (now - userLastSpokeAtRef.current < 2200 || micLevelRef.current > 0.04) {
            return;
          }

          const goalNote = guidanceGoalRef.current
            ? ` Current goal: "${guidanceGoalRef.current}".`
            : '';
          const lastSpokenSnippet = lastGuidanceSpokenRef.current
            ? ` Previously said: "${lastGuidanceSpokenRef.current.slice(0, 140)}". Do NOT repeat unchanged details.`
            : '';

          // 2a. Sudden localized motion / possible approaching person or obstacle (can interrupt non-urgent audio)
          if (metrics.urgentMotionZone && now - lastGuidanceTriggerAtRef.current > 3200) {
            liveClientRef.current.clearPlaybackQueue();
            liveClientRef.current.playUrgentAlertTone();
            pushFreshFrameToLive();
            localVisionRef.current.commitAnchor();
            lastGuidanceTriggerAtRef.current = now;
            setGuidanceInFlight(true);
            liveClientRef.current.sendText(
              `[URGENT MOTION CHECK] Sudden motion or visual shift detected in the ${metrics.urgentMotionZone.toUpperCase()} camera zone.${goalNote} ${langDirective} Inspect the latest frame right now. If there is a person, vehicle, obstacle, or hazard, warn the user in 1-2 short natural sentences prioritizing safety; if nothing hazardous is visible, keep it very brief or stay brief.${lastSpokenSnippet}`
            );
            return;
          }

          if (
            assistantStatusRef.current === 'speaking' ||
            assistantStatusRef.current === 'thinking'
          ) {
            return;
          }

          // 2b. Meaningful scene / panning change relative to last spoken guidance anchor
          if (
            metrics.sceneSignatureDelta >= 0.11 &&
            now - lastGuidanceTriggerAtRef.current > 4800
          ) {
            pushFreshFrameToLive();
            localVisionRef.current.commitAnchor();
            lastGuidanceTriggerAtRef.current = now;
            setGuidanceInFlight(true);
            liveClientRef.current.sendText(
              `[PROACTIVE GUIDANCE UPDATE] The camera view has meaningfully changed.${goalNote} ${langDirective} Look at the newest frame and give 1-2 short, helpful sentences about new obstacles, doors/corridors, moving people, Left/Center/Right shifts, or open areas (never confirm a path is guaranteed safe, and never give exact meters or step counts).${lastSpokenSnippet}`
            );
            return;
          }

          // 2c. Gentle goal-focused check if actively searching (e.g. door) and view shifted slightly
          if (
            guidanceGoalRef.current &&
            metrics.sceneSignatureDelta >= 0.05 &&
            now - lastGuidanceTriggerAtRef.current > 8500
          ) {
            pushFreshFrameToLive();
            localVisionRef.current.commitAnchor();
            lastGuidanceTriggerAtRef.current = now;
            setGuidanceInFlight(true);
            liveClientRef.current.sendText(
              `[PROACTIVE GUIDANCE UPDATE] Continue guiding toward goal "${guidanceGoalRef.current}". ${langDirective} Check the latest frame and only speak a brief update if the target became visible, shifted Left/Center/Right, or a new obstacle appeared.${lastSpokenSnippet}`
            );
            return;
          }
          return;
        }

        // 3. Fallback / Offline Continuous Guidance when Live WebSocket is unavailable
        if (
          assistantStatusRef.current === 'speaking' ||
          assistantStatusRef.current === 'thinking' ||
          inFlightAnalysisRef.current ||
          now - userLastSpokeAtRef.current < 2200
        ) {
          return;
        }

        const fallbackLang = isHindiFallback ? LanguageCode.HI : LanguageCode.EN;
        if (metrics.urgentMotionZone && now - lastGuidanceTriggerAtRef.current > 3800) {
          lastGuidanceTriggerAtRef.current = now;
          localVisionRef.current.commitAnchor();
          if (isOnlineRef.current && now >= quotaCooldownUntilRef.current) {
            void runVisionAnalysis({
              mode: AssistantMode.CONTINUOUS_AWARENESS,
              overrideTarget: guidanceGoalRef.current || undefined,
              force: true,
              silent: false,
            });
          } else {
            const fb = localVisionRef.current.buildLocalFallbackResponse(metrics, fallbackLang);
            void speakFallback(fb.urgentWarning || fb.sceneSummary, 'urgent');
          }
          return;
        }

        if (metrics.sceneSignatureDelta >= 0.12 && now - lastGuidanceTriggerAtRef.current > 5500) {
          lastGuidanceTriggerAtRef.current = now;
          localVisionRef.current.commitAnchor();
          if (isOnlineRef.current && now >= quotaCooldownUntilRef.current) {
            void runVisionAnalysis({
              mode: AssistantMode.CONTINUOUS_AWARENESS,
              overrideTarget: guidanceGoalRef.current || undefined,
              force: true,
              silent: false,
            });
          }
        }
        return;
      }

      // Baseline Silent Proactive Hazard Awareness (when continuous guidance is not active)
      if (assistantStatusRef.current === 'speaking' || assistantStatusRef.current === 'thinking') {
        return;
      }

      if (
        metrics.lighting === LightingCondition.DARK &&
        now - lastAnnouncementAtRef.current > 12_000
      ) {
        lastAnnouncementAtRef.current = now;
        const darkNote = 'Lighting appears very dark. Please move toward brighter light.';
        if (liveClientRef.current.isConnected()) {
          liveClientRef.current.sendText(
            '[LIGHTING NOTICE] View became very dark. Gently inform the user in 1 brief sentence.'
          );
        } else {
          void speakFallback(darkNote);
        }
        return;
      }

      if (liveClientRef.current.isConnected()) {
        if (metrics.motionDelta >= 0.16 && now - lastHazardCheckAtRef.current > 12_000) {
          lastHazardCheckAtRef.current = now;
          pushFreshFrameToLive();
        }
        return;
      }

      if (metrics.motionDelta >= 0.085 && now - lastHazardCheckAtRef.current > 6500) {
        void runVisionAnalysis({ mode: AssistantMode.CONTINUOUS_AWARENESS, silent: false });
      }
    }, pollMs);

    return () => window.clearInterval(timer);
  }, [
    assistantActive,
    awarenessPaused,
    cameraActive,
    captureFrame,
    guidanceActive,
    runVisionAnalysis,
    setGuidanceInFlight,
    settings.scanIntervalMs,
    speakFallback,
  ]);

  // Recover seamlessly when returning to foreground on iOS Safari / Android Chrome or reconnecting internet
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (assistantActiveRef.current) {
          setAwarenessPaused(true);
        }
      } else if (assistantActiveRef.current) {
        setAwarenessPaused(false);
        liveClientRef.current.resumeAudioContexts();
        if (!cameraActiveRef.current && !cameraError) {
          void startCamera(cameraFacingRef.current);
        }
        if (!liveClientRef.current.isConnected() && isOnlineRef.current && !intentionalStopRef.current) {
          reconnectAttemptsRef.current = 0;
          void startLiveConversation();
        }
      }
    };

    const onOnline = () => {
      disconnectNotifiedRef.current = false;
      if (assistantActiveRef.current && !liveClientRef.current.isConnected() && !intentionalStopRef.current) {
        reconnectAttemptsRef.current = 0;
        void startLiveConversation();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, [cameraError, startCamera, startLiveConversation]);

  const handleStopSpeaking = useCallback(() => {
    ttsService.stop();
    liveClientRef.current.clearPlaybackQueue();
    if (assistantActiveRef.current) {
      setAssistantStatus(liveClientRef.current.isConnected() ? 'listening' : 'fallback');
    }
  }, []);

  return (
    <div className="min-h-screen bg-[#060E1F] text-slate-50">
      <a
        href="#workspace"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-cyan-400 focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-slate-950"
      >
        Skip to VisionMate assistant
      </a>

      <Header
        assistantActive={assistantActive}
        onToggleAssistant={() => void handleToggleAssistant()}
        onOpenAccessibility={() => setSettingsOpen(true)}
      />

      <main id="workspace" className="mx-auto max-w-7xl px-4 sm:px-6 pt-5 sm:pt-7">
        {/* Clean Minimal Hero Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-800/80">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-cyan-300 font-medium mb-1.5">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Hands-Free Voice &amp; Camera Intelligence</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="text-slate-300">English, Hindi &amp; Hinglish</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white">
              Speak Naturally. VisionMate Sees With You.
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <Camera className={`h-4 w-4 ${cameraActive ? 'text-teal-300' : 'text-slate-500'}`} aria-hidden="true" />
                <span>{cameraActive ? 'Camera On' : 'Camera Off'}</span>
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Mic className={`h-4 w-4 ${liveConnected ? 'text-teal-300' : 'text-slate-500'}`} aria-hidden="true" />
                <span>{liveConnected ? 'Hands-Free Live' : assistantActive ? 'Fallback' : 'Standby'}</span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#0B172F] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-[#112242] transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="h-4 w-4 text-cyan-300" aria-hidden="true" />
              <span>Accessibility</span>
            </button>
          </div>
        </div>

        {/* Concise Mobility Reminder & API Notices */}
        <div className="mt-4 space-y-2.5">
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#0B172F] px-4 py-2.5 text-xs sm:text-sm text-slate-300"
          >
            <ShieldAlert className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              VisionMate supplements—never replaces—a white cane, guide dog, or physical orientation aid.
            </span>
          </div>

          {apiStatusNote && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-xs sm:text-sm text-amber-100"
            >
              {apiStatusNote}
            </div>
          )}
        </div>

        {/* Primary 2-Column Conversational Workspace */}
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <CameraViewport
              videoRef={videoRef}
              assistantActive={assistantActive}
              cameraActive={cameraActive}
              cameraFacing={cameraFacing}
              cameraError={cameraError}
              isAnalyzing={isAnalyzing}
              awarenessPaused={awarenessPaused}
              guidanceActive={guidanceActive}
              detectedObjects={detectedObjects}
              showBoundingBoxes={settings.showBoundingBoxes}
              showZoneGuides={settings.showZoneGuides}
              lighting={lighting}
              clarity={clarity}
              urgentWarning={urgentWarning}
              onActivateVisionMate={() => void handleToggleAssistant()}
            />
          </div>

          <div className="lg:col-span-5 space-y-5">
            <AssistantPanels
              assistantActive={assistantActive}
              guidanceActive={guidanceActive}
              status={assistantStatus}
              connectionStatus={connectionStatus}
              micLevel={micLevel}
              speakerLevel={speakerLevel}
              latestResponse={latestResponse}
              urgentWarning={urgentWarning}
              interimTranscript={interimTranscript}
              lastUnderstoodVoice={lastUnderstoodVoice}
              micError={micError}
              detectedObjects={detectedObjects}
              ocrResult={ocrResult}
              transcripts={transcripts}
              onToggleAssistant={() => void handleToggleAssistant()}
              onStopSpeaking={handleStopSpeaking}
            />

            <DebugDiagnosticsPanel
              diagnostics={diagnostics}
              onUnlockAudio={() => void liveClientRef.current.unlockPlaybackIfBlocked()}
            />
          </div>
        </div>

        <InfoSections
          onExecuteSampleCommand={(cmd) => {
            ttsService.unlockAudio();
            liveClientRef.current.prepareAudioContexts();
            if (!assistantActiveRef.current) {
              setLastUnderstoodVoice(cmd);
              appendTranscript('user', cmd);
              pendingLivePromptRef.current = cmd;
              void handleToggleAssistant();
            } else {
              void handleFallbackTextInput(cmd, true);
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      </main>

      <footer className="border-t border-slate-800/80 bg-[#040914] py-8 pb-24 lg:pb-8 px-4 sm:px-6">
        <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-slate-400">
          <p>VisionMate – AI Accessibility Assistant · Conversational Visual Guidance</p>
          <p>Camera and microphone streams are processed transiently and never stored permanently.</p>
        </div>
      </footer>

      <MobileActionDock
        assistantActive={assistantActive}
        status={assistantStatus}
        micLevel={micLevel}
        speakerLevel={speakerLevel}
        onActivateOrStop={() => void handleToggleAssistant()}
        onInterruptSpeech={handleStopSpeaking}
        onOpenAccessibility={() => setSettingsOpen(true)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        cameraActive={cameraActive}
        torchSupported={torchSupported}
        torchEnabled={torchEnabled}
        awarenessPaused={awarenessPaused}
        isRecordingClip={isRecordingClip}
        onStartCamera={() => {
          ttsService.unlockAudio();
          void startCamera(cameraFacingRef.current);
        }}
        onStopCamera={stopCamera}
        onSwitchCamera={() => void switchCamera()}
        onToggleTorch={() => void handleToggleTorch()}
        onManualOcr={() => {
          ttsService.unlockAudio();
          void runOcrCapture(false);
        }}
        onManualDescribe={() => {
          ttsService.unlockAudio();
          void runVisionAnalysis({
            mode: AssistantMode.SCENE_DESCRIPTION,
            force: true,
            detailed: settings.detailedSceneMode,
            silent: false,
          });
        }}
        onTogglePauseAwareness={() => setAwarenessPaused((p) => !p)}
        onRepeatLast={() => {
          ttsService.unlockAudio();
          if (liveClientRef.current.isConnected() && latestResponse) {
            liveClientRef.current.sendText(
              `Please repeat your previous response clearly: "${latestResponse}"`
            );
          } else {
            void ttsService.repeatLast({
              language: settings.language,
              rate: settings.speechRate,
              volume: settings.speechVolume,
              engine: settings.voiceEngine,
            });
          }
        }}
        onStopSpeaking={handleStopSpeaking}
        onToggleVoiceClip={() => void handleToggleVoiceClip()}
        onSubmitCommand={(text) => {
          ttsService.unlockAudio();
          void handleFallbackTextInput(text, true);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
