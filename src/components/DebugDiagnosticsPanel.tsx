import { ChevronDown, ChevronUp, Terminal } from 'lucide-react';
import React, { useState } from 'react';
import { LiveDiagnosticsState } from '../types/vision';

interface DebugDiagnosticsPanelProps {
  diagnostics: LiveDiagnosticsState;
  onUnlockAudio?: () => void;
}

function badgeTone(ok: boolean, warn = false, bad = false): string {
  if (bad) return 'text-red-300';
  if (warn) return 'text-amber-300';
  if (ok) return 'text-teal-300';
  return 'text-slate-400';
}

export const DebugDiagnosticsPanel: React.FC<DebugDiagnosticsPanelProps> = ({
  diagnostics,
  onUnlockAudio,
}) => {
  const [expanded, setExpanded] = useState(true);

  const authLabel =
    diagnostics.apiAuth === 'configured'
      ? 'Configured (Server Key Active)'
      : diagnostics.apiAuth === 'checking'
      ? 'Checking…'
      : diagnostics.apiAuth === 'rate_limited'
      ? 'Rate Limited (429)'
      : diagnostics.apiAuth === 'invalid'
      ? 'Invalid / Scope Error'
      : diagnostics.apiAuth === 'missing'
      ? 'Missing GEMINI_API_KEY'
      : 'Health Check Error';

  const geminiLabel =
    diagnostics.geminiConnection === 'connected'
      ? 'Connected (gemini-3.8-live)'
      : diagnostics.geminiConnection === 'connecting'
      ? 'Connecting…'
      : diagnostics.geminiConnection === 'reconnecting'
      ? 'Reconnecting…'
      : diagnostics.geminiConnection === 'error'
      ? 'Connection Error'
      : 'Disconnected';

  const micInputLabel =
    diagnostics.micAudioInput === 'receiving'
      ? `Receiving Audio (RMS ${diagnostics.micRms.toFixed(3)})`
      : diagnostics.micAudioInput === 'silent'
      ? `Silent / Below Threshold (RMS ${diagnostics.micRms.toFixed(3)})`
      : diagnostics.micAudioInput === 'error'
      ? 'Mic Capture Error'
      : 'Inactive';

  const playbackLabel =
    diagnostics.audioPlaybackState === 'playing'
      ? `Playing (${diagnostics.outputAudioCtxState})`
      : diagnostics.audioPlaybackState === 'blocked'
      ? 'Blocked by Browser Autoplay'
      : diagnostics.audioPlaybackState === 'error'
      ? 'Playback Error'
      : `Idle (${diagnostics.outputAudioCtxState})`;

  const rows: Array<{ label: string; value: string; tone: string }> = [
    {
      label: 'API authentication',
      value: authLabel,
      tone: badgeTone(
        diagnostics.apiAuth === 'configured',
        diagnostics.apiAuth === 'checking' || diagnostics.apiAuth === 'rate_limited',
        diagnostics.apiAuth === 'missing' ||
          diagnostics.apiAuth === 'invalid' ||
          diagnostics.apiAuth === 'error'
      ),
    },
    {
      label: 'Gemini connection',
      value: geminiLabel,
      tone: badgeTone(
        diagnostics.geminiConnection === 'connected',
        diagnostics.geminiConnection === 'connecting' ||
          diagnostics.geminiConnection === 'reconnecting',
        diagnostics.geminiConnection === 'error'
      ),
    },
    {
      label: 'Microphone permission',
      value: diagnostics.micPermission,
      tone: badgeTone(
        diagnostics.micPermission === 'granted',
        diagnostics.micPermission === 'prompt' || diagnostics.micPermission === 'unknown',
        diagnostics.micPermission === 'denied' || diagnostics.micPermission === 'unavailable'
      ),
    },
    {
      label: 'Microphone audio input',
      value: micInputLabel,
      tone: badgeTone(
        diagnostics.micAudioInput === 'receiving',
        diagnostics.micAudioInput === 'silent',
        diagnostics.micAudioInput === 'error'
      ),
    },
    {
      label: 'Audio packets sent',
      value: `${diagnostics.audioPacketsSent} packets (inCtx: ${diagnostics.inputAudioCtxState}${
        diagnostics.micSampleRate ? `, ${diagnostics.micSampleRate}Hz` : ''
      })`,
      tone: badgeTone(diagnostics.audioPacketsSent > 0, diagnostics.inputAudioCtxState === 'suspended'),
    },
    {
      label: 'Camera permission',
      value: diagnostics.cameraPermission,
      tone: badgeTone(
        diagnostics.cameraPermission === 'granted',
        diagnostics.cameraPermission === 'prompt' || diagnostics.cameraPermission === 'unknown',
        diagnostics.cameraPermission === 'denied' ||
          diagnostics.cameraPermission === 'unavailable'
      ),
    },
    {
      label: 'Camera frames sent',
      value: `${diagnostics.cameraFramesSent} frames${
        diagnostics.cameraResolution ? ` (${diagnostics.cameraResolution})` : ''
      }`,
      tone: badgeTone(diagnostics.cameraFramesSent > 0),
    },
    {
      label: 'AI responses received',
      value: `${diagnostics.aiResponsesReceived}`,
      tone: badgeTone(diagnostics.aiResponsesReceived > 0),
    },
    {
      label: 'Audio responses received',
      value: `${diagnostics.audioResponsesReceived} chunks`,
      tone: badgeTone(diagnostics.audioResponsesReceived > 0),
    },
    {
      label: 'Audio playback',
      value: playbackLabel,
      tone: badgeTone(
        diagnostics.audioPlaybackState === 'playing' ||
          (diagnostics.audioPlaybackState === 'idle' &&
            diagnostics.outputAudioCtxState === 'running'),
        diagnostics.audioPlaybackState === 'blocked' ||
          diagnostics.outputAudioCtxState === 'suspended',
        diagnostics.audioPlaybackState === 'error'
      ),
    },
  ];

  return (
    <section
      aria-label="Temporary Pipeline Diagnostics"
      className="rounded-2xl border border-slate-800 bg-[#081226] p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Terminal className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          <span>Diagnostics (Temporary)</span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-[#0B172F] px-2.5 py-1 text-xs text-slate-300 hover:bg-[#112242]"
        >
          <span>{expanded ? 'Hide' : 'Show'}</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2 border-t border-slate-800/80 pt-3">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            {rows.map((row) => (
              <div
                key={row.label}
                className="flex items-baseline justify-between gap-2 border-b border-slate-800/50 pb-1"
              >
                <dt className="text-slate-400 shrink-0">{row.label}</dt>
                <dd className={`font-mono text-right truncate ${row.tone}`}>{row.value}</dd>
              </div>
            ))}
          </dl>

          <div className="rounded-xl border border-slate-800 bg-[#060E1F] px-3 py-2 text-xs">
            <span className="text-slate-400">Latest error message: </span>
            <span
              className={`font-mono break-words ${
                diagnostics.latestError ? 'text-red-300' : 'text-slate-400'
              }`}
            >
              {diagnostics.latestError || 'None'}
            </span>
          </div>

          {diagnostics.audioPlaybackState === 'blocked' && onUnlockAudio && (
            <button
              type="button"
              onClick={onUnlockAudio}
              className="w-full min-h-[44px] rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              Tap to Enable Speaker Audio
            </button>
          )}
        </div>
      )}
    </section>
  );
};
