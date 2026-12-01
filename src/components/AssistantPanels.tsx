import {
  AlertTriangle,
  Check,
  Copy,
  Power,
  ShieldAlert,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import {
  AssistantStatus,
  DetectedObject,
  HazardUrgency,
  LiveConnectionStatus,
  OcrResult,
  SpatialZone,
  TranscriptEntry,
} from '../types/vision';
import { VoiceWaveform } from './VoiceWaveform';

interface AssistantPanelsProps {
  assistantActive: boolean;
  guidanceActive?: boolean;
  status: AssistantStatus;
  connectionStatus: LiveConnectionStatus;
  micLevel: number;
  speakerLevel: number;
  latestResponse: string;
  urgentWarning: string | null;
  interimTranscript: string;
  lastUnderstoodVoice: string | null;
  micError: string | null;
  detectedObjects: DetectedObject[];
  ocrResult: OcrResult | null;
  transcripts: TranscriptEntry[];
  onToggleAssistant: () => void;
  onStopSpeaking: () => void;
}

const STATUS_DISPLAY: Record<AssistantStatus, { title: string; color: string }> = {
  standby: { title: 'Standby', color: 'text-slate-300' },
  connecting: { title: 'Connecting…', color: 'text-amber-300' },
  listening: { title: 'Listening', color: 'text-cyan-300' },
  thinking: { title: 'Thinking…', color: 'text-amber-300' },
  speaking: { title: 'Speaking', color: 'text-teal-300' },
  reconnecting: { title: 'Reconnecting…', color: 'text-amber-300' },
  fallback: { title: 'Voice Fallback Active', color: 'text-cyan-300' },
};

const CONNECTION_LABELS: Record<LiveConnectionStatus, string> = {
  disconnected: 'Not Connected',
  connecting: 'Connecting Live AI',
  connected: 'Live Multimodal Connected',
  reconnecting: 'Recovering Connection',
  offline: 'Offline Local Safety Mode',
};

export const AssistantPanels: React.FC<AssistantPanelsProps> = ({
  assistantActive,
  guidanceActive = false,
  status,
  connectionStatus,
  micLevel,
  speakerLevel,
  latestResponse,
  urgentWarning,
  interimTranscript,
  lastUnderstoodVoice,
  micError,
  detectedObjects,
  ocrResult,
  transcripts,
  onToggleAssistant,
  onStopSpeaking,
}) => {
  const [copiedOcr, setCopiedOcr] = useState(false);

  const handleCopyOcr = async () => {
    if (!ocrResult?.extractedText) return;
    try {
      await navigator.clipboard.writeText(ocrResult.extractedText);
      setCopiedOcr(true);
      window.setTimeout(() => setCopiedOcr(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const statusMeta = STATUS_DISPLAY[status];
  const zoneGroups = [
    { zone: SpatialZone.LEFT, title: 'Left' },
    { zone: SpatialZone.CENTER, title: 'Ahead' },
    { zone: SpatialZone.RIGHT, title: 'Right' },
  ];

  return (
    <div className="space-y-5">
      {/* Conversational Voice Core Card */}
      <section
        aria-label="VisionMate Voice Assistant"
        className="rounded-2xl border border-slate-800 bg-[#0B172F] p-5"
      >
        {/* Top status row: clean unboxed metadata + accessible emergency stop */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-4 min-w-0">
            <VoiceWaveform
              status={status}
              micLevel={micLevel}
              speakerLevel={speakerLevel}
            />
            <div className="min-w-0">
              <div className={`text-base font-semibold ${statusMeta.color}`}>
                {statusMeta.title}
              </div>
              <div className="text-xs text-slate-400 truncate">
                {CONNECTION_LABELS[connectionStatus]}
                {assistantActive && guidanceActive ? ' · Guidance Active' : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {assistantActive && status === 'speaking' && (
              <button
                type="button"
                onClick={onStopSpeaking}
                aria-label="Interrupt speaking"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-100 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
              >
                <VolumeX className="h-4 w-4 text-amber-300" aria-hidden="true" />
                <span>Stop Speech</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleAssistant}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                assistantActive
                  ? 'border border-red-400/50 bg-red-500/20 text-red-100 hover:bg-red-500/30'
                  : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
              }`}
            >
              <Power className="h-4 w-4" aria-hidden="true" />
              <span>{assistantActive ? 'Emergency Stop' : 'Start VisionMate'}</span>
            </button>
          </div>
        </div>

        {/* Screen reader live regions */}
        <div aria-live="assertive" className="sr-only">
          {urgentWarning || ''}
        </div>

        <div aria-live="polite" className="mt-4 space-y-3">
          {urgentWarning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/50 bg-red-950/40 p-3.5 text-sm font-semibold text-red-100">
              <ShieldAlert className="h-5 w-5 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{urgentWarning}</span>
            </div>
          )}

          {micError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3.5 py-2.5 text-xs sm:text-sm text-amber-100"
            >
              <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{micError}</span>
            </div>
          )}

          {(interimTranscript || lastUnderstoodVoice) && (
            <div className="text-sm text-cyan-200/90">
              <span className="text-slate-400 font-medium">You: </span>
              <span>&ldquo;{interimTranscript || lastUnderstoodVoice}&rdquo;</span>
            </div>
          )}

          <p className="text-base sm:text-lg text-slate-50 leading-relaxed font-medium">
            {latestResponse ||
              (assistantActive
                ? 'Listening continuously. Speak naturally in English, Hindi, or Hinglish—ask what is ahead, read text, or find an object.'
                : 'Tap Start VisionMate once. Afterward, simply speak naturally in Hindi, English, or Hinglish without pressing any buttons.')}
          </p>
        </div>
      </section>

      {/* Conversation Transcript */}
      <section
        aria-label="Conversation Transcript"
        className="rounded-2xl border border-slate-800 bg-[#0B172F] p-5"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-base font-semibold text-white">Conversation</h2>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {transcripts.length} {transcripts.length === 1 ? 'turn' : 'turns'}
          </span>
        </div>

        {transcripts.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            Your voice conversation with VisionMate will appear here in real time.
          </p>
        ) : (
          <ul className="mt-3 max-h-72 overflow-y-auto space-y-2.5 pr-1">
            {transcripts.map((entry) => (
              <li
                key={entry.id}
                className={`rounded-xl border px-3.5 py-2.5 text-sm ${
                  entry.speaker === 'user'
                    ? 'border-cyan-500/30 bg-[#08152C]'
                    : entry.urgent
                    ? 'border-red-500/40 bg-red-950/30'
                    : 'border-slate-800/80 bg-[#081226]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-1">
                  <span
                    className={`font-semibold ${
                      entry.urgent
                        ? 'text-red-300'
                        : entry.speaker === 'user'
                        ? 'text-cyan-300'
                        : entry.speaker === 'assistant'
                        ? 'text-teal-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {entry.speaker === 'user'
                      ? 'You'
                      : entry.speaker === 'assistant'
                      ? 'VisionMate'
                      : 'Notice'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-slate-100 leading-snug">{entry.text}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Contextual OCR Text Card (automatically appears when text has been read) */}
      {ocrResult && (
        <section
          aria-label="Extracted Text"
          className="rounded-2xl border border-slate-800 bg-[#0B172F] p-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-semibold text-white">Read Text</h2>
              <div className="text-xs text-slate-400 mt-0.5">
                {ocrResult.documentType} · {ocrResult.detectedLanguage.toUpperCase()} · {ocrResult.clarityStatus}
              </div>
            </div>
            {ocrResult.extractedText && (
              <button
                type="button"
                onClick={handleCopyOcr}
                aria-label="Copy extracted text"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-[#112242] text-slate-200 hover:bg-slate-700"
              >
                {copiedOcr ? <Check className="h-4 w-4 text-teal-300" /> : <Copy className="h-4 w-4" />}
              </button>
            )}
          </div>

          <div className="mt-3 space-y-2.5">
            {ocrResult.isMedicinePackaging && (
              <div
                role="note"
                className="rounded-xl border border-amber-500/50 bg-amber-950/40 p-3 text-xs text-amber-100"
              >
                Visible text only, not medical advice. Verify dosage with a doctor or pharmacist.
              </div>
            )}
            {ocrResult.guidance && (
              <p className="text-sm text-cyan-200">{ocrResult.guidance}</p>
            )}
            {ocrResult.extractedText && (
              <pre className="whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-[#060E1F] p-3.5 text-sm text-slate-100 leading-relaxed font-sans max-h-48 overflow-y-auto">
                {ocrResult.extractedText}
              </pre>
            )}
          </div>
        </section>
      )}

      {/* Compact Contextual Spatial Summary (only when objects detected) */}
      {detectedObjects.length > 0 && (
        <section
          aria-label="Visible Camera Zones"
          className="rounded-2xl border border-slate-800 bg-[#0B172F] p-4"
        >
          <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
            <span className="font-semibold text-slate-200 text-sm">Visible Surroundings</span>
            <span className="font-mono tabular-nums">{detectedObjects.length} detected</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {zoneGroups.map((group) => {
              const items = detectedObjects.filter((o) => o.zone === group.zone);
              return (
                <div
                  key={group.zone}
                  className="rounded-xl border border-slate-800 bg-[#081226] p-2.5"
                >
                  <div className="text-xs font-semibold text-cyan-300 mb-1">{group.title}</div>
                  {items.length === 0 ? (
                    <div className="text-xs text-slate-500">Clear</div>
                  ) : (
                    <ul className="space-y-1 text-xs text-slate-200">
                      {items.slice(0, 4).map((obj) => (
                        <li
                          key={obj.id}
                          className={`truncate ${
                            obj.urgency === HazardUrgency.URGENT
                              ? 'text-red-300 font-semibold'
                              : obj.urgency === HazardUrgency.CAUTION
                              ? 'text-amber-200'
                              : ''
                          }`}
                        >
                          {obj.label}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
