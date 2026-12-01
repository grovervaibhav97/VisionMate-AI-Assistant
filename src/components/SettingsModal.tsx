import {
  Camera,
  Eye,
  FileText,
  Flashlight,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Square,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import {
  AssistantSettings,
  LanguageCode,
  VoiceEngine,
} from '../types/vision';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AssistantSettings;
  onUpdateSettings: (patch: Partial<AssistantSettings>) => void;
  cameraActive: boolean;
  torchSupported: boolean;
  torchEnabled: boolean;
  awarenessPaused: boolean;
  isRecordingClip: boolean;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onSwitchCamera: () => void;
  onToggleTorch: () => void;
  onManualOcr: () => void;
  onManualDescribe: () => void;
  onTogglePauseAwareness: () => void;
  onRepeatLast: () => void;
  onStopSpeaking: () => void;
  onToggleVoiceClip: () => void;
  onSubmitCommand: (text: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  cameraActive,
  torchSupported,
  torchEnabled,
  awarenessPaused,
  isRecordingClip,
  onStartCamera,
  onStopCamera,
  onSwitchCamera,
  onToggleTorch,
  onManualOcr,
  onManualDescribe,
  onTogglePauseAwareness,
  onRepeatLast,
  onStopSpeaking,
  onToggleVoiceClip,
  onSubmitCommand,
}) => {
  const [typedInput, setTypedInput] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    onSubmitCommand(typedInput.trim());
    setTypedInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-[#0B172F] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-cyan-300" aria-hidden="true" />
            <h2 id="settings-dialog-title" className="text-xl font-bold text-white">
              Accessibility &amp; Manual Fallback Controls
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close accessibility panel"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-6">
          {/* Manual / Emergency Fallback Controls */}
          <div className="rounded-xl border border-slate-800 bg-[#081226] p-4 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Manual &amp; Emergency Fallback Controls
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Routine operation is 100% voice-controlled. Use these controls only in noisy environments or when manual control is preferred.
              </p>
            </div>

            {/* Typed fallback command */}
            <form onSubmit={handleSubmit} className="flex gap-2">
              <label htmlFor="fallback-command-input" className="sr-only">
                Type a question or command
              </label>
              <input
                id="fallback-command-input"
                type="text"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder="Type in English, Hindi, or Hinglish..."
                className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-[#060E1F] px-4 text-sm text-white placeholder:text-slate-400"
              />
              <button
                type="submit"
                aria-label="Send typed command"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onToggleVoiceClip}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-medium ${
                  isRecordingClip
                    ? 'border-red-400/60 bg-red-500/20 text-red-100'
                    : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25'
                }`}
              >
                {isRecordingClip ? (
                  <>
                    <Square className="h-4 w-4 text-red-300" aria-hidden="true" />
                    <span>Stop &amp; Send Clip</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                    <span>Record Voice Clip</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={cameraActive ? onStopCamera : onStartCamera}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700"
              >
                <Camera className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <span>{cameraActive ? 'Stop Camera' : 'Start Camera'}</span>
              </button>

              <button
                type="button"
                onClick={onSwitchCamera}
                disabled={!cameraActive}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-45"
              >
                <RefreshCw className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <span>Switch Camera</span>
              </button>

              {torchSupported && (
                <button
                  type="button"
                  onClick={onToggleTorch}
                  disabled={!cameraActive}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-45"
                >
                  <Flashlight className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  <span>{torchEnabled ? 'Flashlight Off' : 'Flashlight On'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onManualDescribe}
                disabled={!cameraActive}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-45"
              >
                <Eye className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <span>Describe Scene</span>
              </button>

              <button
                type="button"
                onClick={onManualOcr}
                disabled={!cameraActive}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-45"
              >
                <FileText className="h-4 w-4 text-teal-300" aria-hidden="true" />
                <span>Read Text (OCR)</span>
              </button>

              <button
                type="button"
                onClick={onTogglePauseAwareness}
                disabled={!cameraActive}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-45"
              >
                {awarenessPaused ? (
                  <>
                    <Play className="h-4 w-4 text-teal-300" aria-hidden="true" />
                    <span>Resume Hazard Scan</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-4 w-4 text-amber-300" aria-hidden="true" />
                    <span>Pause Hazard Scan</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onRepeatLast}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700"
              >
                <RotateCcw className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <span>Repeat Last</span>
              </button>

              <button
                type="button"
                onClick={onStopSpeaking}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#112242] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700"
              >
                <VolumeX className="h-4 w-4 text-red-300" aria-hidden="true" />
                <span>Stop Speech</span>
              </button>
            </div>
          </div>

          {/* Language Preference Note */}
          <div>
            <label className="block text-sm font-semibold text-white mb-1">
              Default Fallback Language (Live AI Auto-Detects English, Hindi &amp; Hinglish)
            </label>
            <p className="text-xs text-slate-400 mb-2">
              In Live conversation, VisionMate automatically mirrors English, Hindi, and Hinglish without switching this setting.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onUpdateSettings({ language: LanguageCode.EN })}
                className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${
                  settings.language === LanguageCode.EN
                    ? 'border-cyan-400 bg-cyan-500/20 text-white'
                    : 'border-slate-700 bg-[#112242] text-slate-300 hover:text-white'
                }`}
              >
                Auto / English Default
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ language: LanguageCode.HI })}
                className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${
                  settings.language === LanguageCode.HI
                    ? 'border-cyan-400 bg-cyan-500/20 text-white'
                    : 'border-slate-700 bg-[#112242] text-slate-300 hover:text-white'
                }`}
              >
                हिन्दी (Hindi Preferred)
              </button>
            </div>
          </div>

          {/* Fallback TTS Voice Engine */}
          <div>
            <label className="block text-sm font-semibold text-white mb-2">
              Fallback &amp; Offline Voice Engine
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onUpdateSettings({ voiceEngine: VoiceEngine.BROWSER })}
                className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-left text-sm transition-colors ${
                  settings.voiceEngine === VoiceEngine.BROWSER
                    ? 'border-cyan-400 bg-cyan-500/20 text-white'
                    : 'border-slate-700 bg-[#112242] text-slate-300 hover:text-white'
                }`}
              >
                <div className="font-semibold">Browser Speech (Fast &amp; Offline)</div>
                <div className="text-xs text-slate-300 mt-0.5">Instant fallback when Live voice is offline</div>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ voiceEngine: VoiceEngine.GEMINI_TTS })}
                className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-left text-sm transition-colors ${
                  settings.voiceEngine === VoiceEngine.GEMINI_TTS
                    ? 'border-cyan-400 bg-cyan-500/20 text-white'
                    : 'border-slate-700 bg-[#112242] text-slate-300 hover:text-white'
                }`}
              >
                <div className="font-semibold">Gemini Neural TTS Fallback</div>
                <div className="text-xs text-slate-300 mt-0.5">Studio voice for fallback prompts</div>
              </button>
            </div>
          </div>

          {/* Speech Speed & Volume */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <div className="flex justify-between text-sm font-medium text-white mb-2">
                <label htmlFor="speech-rate-range">Fallback Voice Speed</label>
                <span className="font-mono text-cyan-300 tabular-nums">{settings.speechRate.toFixed(2)}x</span>
              </div>
              <input
                id="speech-rate-range"
                type="range"
                min="0.65"
                max="1.55"
                step="0.05"
                value={settings.speechRate}
                onChange={(e) => onUpdateSettings({ speechRate: parseFloat(e.target.value) })}
                className="w-full h-3 accent-cyan-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-sm font-medium text-white mb-2">
                <label htmlFor="speech-vol-range">Assistant Volume</label>
                <span className="font-mono text-cyan-300 tabular-nums">{Math.round(settings.speechVolume * 100)}%</span>
              </div>
              <input
                id="speech-vol-range"
                type="range"
                min="0.1"
                max="1.0"
                step="0.05"
                value={settings.speechVolume}
                onChange={(e) => onUpdateSettings({ speechVolume: parseFloat(e.target.value) })}
                className="w-full h-3 accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Proactive Hazard Scan Interval */}
          <div>
            <div className="flex justify-between text-sm font-medium text-white mb-2">
              <label htmlFor="scan-interval-range">Proactive Hazard Check Interval</label>
              <span className="font-mono text-cyan-300 tabular-nums">{(settings.scanIntervalMs / 1000).toFixed(1)}s</span>
            </div>
            <input
              id="scan-interval-range"
              type="range"
              min="3000"
              max="10000"
              step="500"
              value={settings.scanIntervalMs}
              onChange={(e) => onUpdateSettings({ scanIntervalMs: parseInt(e.target.value, 10) })}
              className="w-full h-3 accent-cyan-400 cursor-pointer"
            />
            <p className="mt-1 text-xs text-slate-400">
              Only runs when scene motion is detected and you are not speaking, saving mobile battery and API quota.
            </p>
          </div>

          {/* Visual & Accessibility Checkboxes */}
          <div className="space-y-3 border-t border-slate-800 pt-4">
            {[
              {
                key: 'showBoundingBoxes' as const,
                label: 'Show object bounding boxes on camera preview',
              },
              {
                key: 'showZoneGuides' as const,
                label: 'Show Left / Center / Right spatial zone dividers',
              },
              {
                key: 'detailedSceneMode' as const,
                label: 'Prefer detailed descriptions when analyzing scenes',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex min-h-[44px] items-center gap-3 rounded-xl border border-slate-800 bg-[#081226] px-4 py-2.5 cursor-pointer hover:border-slate-700"
              >
                <input
                  type="checkbox"
                  checked={settings[item.key]}
                  onChange={(e) => onUpdateSettings({ [item.key]: e.target.checked })}
                  className="h-5 w-5 accent-cyan-400 rounded cursor-pointer"
                />
                <span className="text-sm text-slate-200">{item.label}</span>
              </label>
            ))}
          </div>

          {/* PWA & Mobile Platform Notes */}
          <div className="border-t border-slate-800 pt-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Mobile Installation &amp; Compatibility</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Works on Android Chrome, iPhone Safari, and desktop browsers over HTTPS. Mobile operating systems suspend microphone/camera capture if the screen is locked or browser is minimized; VisionMate automatically recovers when brought back to the foreground.
            </p>
            <PWAInstallButton />
          </div>
        </div>

        <div className="mt-6 flex justify-end border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-cyan-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
