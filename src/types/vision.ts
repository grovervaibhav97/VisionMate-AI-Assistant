export enum AssistantMode {
  CONTINUOUS_AWARENESS = 'continuous_awareness',
  OBJECT_DETECTION = 'object_detection',
  OCR_READING = 'ocr_reading',
  OBJECT_FINDER = 'object_finder',
  SCENE_DESCRIPTION = 'scene_description',
  VOICE_CONVERSATION = 'voice_conversation',
}

export enum SpatialZone {
  LEFT = 'left',
  CENTER = 'center',
  RIGHT = 'right',
}

export enum HazardUrgency {
  NONE = 'none',
  CAUTION = 'caution',
  URGENT = 'urgent',
}

export enum LanguageCode {
  EN = 'en',
  HI = 'hi',
}

export enum VoiceEngine {
  BROWSER = 'browser',
  GEMINI_TTS = 'gemini_tts',
}

export enum LightingCondition {
  GOOD = 'good',
  DIM = 'dim',
  DARK = 'dark',
  OVEREXPOSED = 'overexposed',
}

export enum ClarityStatus {
  CLEAR = 'clear',
  BLURRY = 'blurry',
  POOR_LIGHTING = 'poor_lighting',
  CUT_OFF = 'cut_off',
  NO_TEXT = 'no_text',
}

export interface DetectedObject {
  id: string;
  label: string;
  zone: SpatialZone;
  /** Normalized [ymin, xmin, ymax, xmax] in 0..1000 coordinates */
  box_2d: [number, number, number, number];
  isObstacle: boolean;
  urgency: HazardUrgency;
  approximateColor?: string;
  /** Only populated when provided by a calibrated detection model */
  confidence?: number;
}

export interface VisionAnalysisResponse {
  objects: DetectedObject[];
  urgentWarning: string | null;
  sceneSummary: string;
  deltaAnnouncement: string | null;
  targetFound: boolean;
  targetGuidance: string | null;
  lighting: LightingCondition;
  clarity: 'clear' | 'blurry' | 'obstructed';
  uncertaintyNote: string | null;
  source: 'gemini' | 'local-fallback';
  timestamp: number;
}

export interface OcrResult {
  extractedText: string;
  detectedLanguage: 'en' | 'hi' | 'mixed' | 'unknown';
  documentType: string;
  clarityStatus: ClarityStatus;
  guidance: string | null;
  isMedicinePackaging: boolean;
  timestamp: number;
}

export interface ColorRecognitionResult {
  description: string;
  lightingNote: string | null;
  uncertain: boolean;
  timestamp: number;
}

export interface TranscriptEntry {
  id: string;
  speaker: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: number;
  urgent?: boolean;
}

export interface AssistantSettings {
  language: LanguageCode;
  voiceEngine: VoiceEngine;
  speechRate: number;
  speechVolume: number;
  scanIntervalMs: number;
  wakePhraseRequired: boolean;
  showBoundingBoxes: boolean;
  showZoneGuides: boolean;
  detailedSceneMode: boolean;
}

export type CommandIntent =
  | 'activate_camera'
  | 'stop_camera'
  | 'switch_camera'
  | 'toggle_flashlight'
  | 'describe_front'
  | 'describe_left'
  | 'describe_right'
  | 'describe_scene'
  | 'describe_scene_detailed'
  | 'check_obstacle'
  | 'list_objects'
  | 'read_ocr'
  | 'find_object'
  | 'identify_color'
  | 'repeat_last'
  | 'speak_slower'
  | 'speak_faster'
  | 'stop_speaking'
  | 'pause_awareness'
  | 'resume_awareness'
  | 'start_guidance'
  | 'stop_guidance'
  | 'switch_language_hi'
  | 'switch_language_en'
  | 'switch_mode'
  | 'open_settings'
  | 'close_settings'
  | 'help'
  | 'stop_listening'
  | 'exit_assistant'
  | 'general_question';

export type AssistantStatus =
  | 'standby'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'fallback';

export type LiveConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline';

export interface ParsedCommandResult {
  intent: CommandIntent;
  targetMode?: AssistantMode;
  targetObject?: string;
  targetLanguage?: LanguageCode;
  spokenReply?: string;
  requiresVisionAnalysis?: boolean;
  requiresOcr?: boolean;
  requiresColorCheck?: boolean;
  zoneFilter?: SpatialZone;
}

export interface LiveDiagnosticsState {
  apiAuth: 'checking' | 'configured' | 'missing' | 'invalid' | 'rate_limited' | 'error';
  geminiConnection: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  micPermission: 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable';
  micAudioInput: 'inactive' | 'receiving' | 'silent' | 'error';
  micRms: number;
  micSampleRate: number | null;
  audioPacketsSent: number;
  inputAudioCtxState: 'uninitialized' | 'suspended' | 'running' | 'interrupted' | 'closed';
  cameraPermission: 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable';
  cameraFramesSent: number;
  cameraResolution: string | null;
  aiResponsesReceived: number;
  audioResponsesReceived: number;
  audioPlaybackState: 'idle' | 'playing' | 'blocked' | 'error';
  outputAudioCtxState: 'uninitialized' | 'suspended' | 'running' | 'interrupted' | 'closed';
  latestError: string | null;
}

