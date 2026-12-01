import { Power, SlidersHorizontal, VolumeX } from 'lucide-react';
import React from 'react';
import { AssistantStatus } from '../types/vision';
import { VoiceWaveform } from './VoiceWaveform';

interface MobileActionDockProps {
  assistantActive: boolean;
  status: AssistantStatus;
  micLevel: number;
  speakerLevel: number;
  onActivateOrStop: () => void;
  onInterruptSpeech: () => void;
  onOpenAccessibility: () => void;
}

const STATUS_LABELS: Record<AssistantStatus, string> = {
  standby: 'Standby',
  connecting: 'Connecting…',
  listening: 'Listening',
  thinking: 'Thinking…',
  speaking: 'Speaking',
  reconnecting: 'Reconnecting…',
  fallback: 'Fallback Voice',
};

export const MobileActionDock: React.FC<MobileActionDockProps> = ({
  assistantActive,
  status,
  micLevel,
  speakerLevel,
  onActivateOrStop,
  onInterruptSpeech,
  onOpenAccessibility,
}) => {
  return (
    <nav
      aria-label="Mobile voice bar"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800 bg-[#060E1F]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex h-16 items-center justify-between gap-2 px-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <VoiceWaveform
            status={status}
            micLevel={micLevel}
            speakerLevel={speakerLevel}
            compact
          />
          <span className="text-xs font-semibold text-slate-200 truncate">
            {STATUS_LABELS[status]}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {assistantActive && status === 'speaking' && (
            <button
              type="button"
              onClick={onInterruptSpeech}
              aria-label="Stop speaking"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3.5 text-xs font-semibold text-amber-100 whitespace-nowrap"
            >
              <VolumeX className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <span>Interrupt</span>
            </button>
          )}

          <button
            type="button"
            onClick={onActivateOrStop}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap transition-colors ${
              assistantActive
                ? 'border border-red-400/50 bg-red-500/20 text-red-100'
                : 'bg-cyan-500 text-slate-950'
            }`}
          >
            <Power className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{assistantActive ? 'Emergency Stop' : 'Start VisionMate'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenAccessibility}
            aria-label="Open accessibility and fallback controls"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-[#0B172F] text-slate-200"
          >
            <SlidersHorizontal className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          </button>
        </div>
      </div>
    </nav>
  );
};
