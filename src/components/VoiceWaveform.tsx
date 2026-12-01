import React from 'react';
import { AssistantStatus } from '../types/vision';

interface VoiceWaveformProps {
  status: AssistantStatus;
  micLevel: number;
  speakerLevel: number;
  compact?: boolean;
}

const BAR_WEIGHTS = [0.38, 0.72, 1.0, 0.64, 0.92, 0.55, 0.84, 0.45, 0.68];

export const VoiceWaveform: React.FC<VoiceWaveformProps> = ({
  status,
  micLevel,
  speakerLevel,
  compact = false,
}) => {
  const activeLevel =
    status === 'speaking'
      ? Math.max(0.32, speakerLevel)
      : status === 'listening'
      ? Math.max(0.16, micLevel)
      : status === 'thinking' || status === 'connecting' || status === 'reconnecting'
      ? 0.45
      : 0.12;

  const barColor =
    status === 'speaking'
      ? 'bg-teal-300'
      : status === 'thinking' || status === 'connecting' || status === 'reconnecting'
      ? 'bg-amber-300'
      : status === 'listening' || status === 'fallback'
      ? 'bg-cyan-300'
      : 'bg-slate-600';

  const bars = compact ? BAR_WEIGHTS.slice(0, 5) : BAR_WEIGHTS;

  return (
    <div
      aria-hidden="true"
      className={`flex items-center justify-center ${compact ? 'gap-1 h-6' : 'gap-1.5 h-10'}`}
    >
      {bars.map((weight, idx) => {
        const dynamicScale =
          status === 'standby'
            ? 0.22
            : Math.min(1, Math.max(0.2, activeLevel * (0.65 + weight * 0.65)));

        return (
          <span
            key={idx}
            className={`block rounded-full transition-transform duration-100 ease-out ${
              compact ? 'w-1 h-5' : 'w-1.5 h-9'
            } ${barColor} ${
              status === 'thinking' || status === 'connecting' || status === 'reconnecting'
                ? 'animate-pulse'
                : ''
            }`}
            style={{
              transform: `scaleY(${dynamicScale.toFixed(2)})`,
              opacity: status === 'standby' ? 0.45 : 0.92,
            }}
          />
        );
      })}
    </div>
  );
};
