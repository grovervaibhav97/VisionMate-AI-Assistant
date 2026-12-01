import {
  AlertTriangle,
  Camera,
  CameraOff,
  Mic,
  SunMedium,
} from 'lucide-react';
import React from 'react';
import {
  DetectedObject,
  HazardUrgency,
  LightingCondition,
} from '../types/vision';

interface CameraViewportProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  assistantActive: boolean;
  cameraActive: boolean;
  cameraFacing: 'environment' | 'user';
  cameraError: string | null;
  isAnalyzing: boolean;
  awarenessPaused: boolean;
  guidanceActive?: boolean;
  detectedObjects: DetectedObject[];
  showBoundingBoxes: boolean;
  showZoneGuides: boolean;
  lighting: LightingCondition;
  clarity: 'clear' | 'blurry' | 'obstructed';
  urgentWarning: string | null;
  onActivateVisionMate: () => void;
}

export const CameraViewport: React.FC<CameraViewportProps> = ({
  videoRef,
  assistantActive,
  cameraActive,
  cameraFacing,
  cameraError,
  isAnalyzing,
  awarenessPaused,
  guidanceActive = false,
  detectedObjects,
  showBoundingBoxes,
  showZoneGuides,
  lighting,
  clarity,
  urgentWarning,
  onActivateVisionMate,
}) => {
  return (
    <section
      aria-label="Live Camera Intelligence"
      className="rounded-2xl border border-slate-800 bg-[#0B172F] overflow-hidden"
    >
      {/* Clean unboxed viewport status line */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-300">
          <span className="font-semibold text-white">Live Camera</span>
          <span aria-hidden="true">·</span>
          <span>
            {cameraActive
              ? cameraFacing === 'environment'
                ? 'Rear Lens'
                : 'Front Lens'
              : 'Off'}
          </span>
          {cameraActive && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className={
                  isAnalyzing
                    ? 'text-cyan-300 font-medium'
                    : guidanceActive && !awarenessPaused
                    ? 'text-teal-300 font-medium'
                    : 'text-slate-400'
                }
              >
                {awarenessPaused
                  ? 'Hazard Scan Paused'
                  : isAnalyzing
                  ? 'Analyzing View…'
                  : guidanceActive
                  ? 'Guidance Active'
                  : 'Seeing Live'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-300">
          {lighting !== LightingCondition.GOOD && cameraActive && (
            <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
              <SunMedium className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lighting: {lighting}</span>
            </span>
          )}
          {clarity !== 'clear' && cameraActive && (
            <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View {clarity}</span>
            </span>
          )}
        </div>
      </div>

      {/* Video canvas container */}
      <div className="relative aspect-[4/3] sm:aspect-[16/10] w-full bg-[#040914] overflow-hidden">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="Live camera preview"
          className={`h-full w-full object-cover ${
            cameraFacing === 'user' ? 'scale-x-[-1]' : ''
          } ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
        />

        {/* Subtle 3-Zone Spatial Guides (Left | Center | Right) */}
        {cameraActive && showZoneGuides && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 grid grid-cols-3"
          >
            <div className="border-r border-dashed border-cyan-400/20 flex items-end justify-center pb-2.5">
              <span className="text-[11px] font-medium text-cyan-200/75 bg-slate-950/65 px-2 py-0.5 rounded">
                Left
              </span>
            </div>
            <div className="border-r border-dashed border-cyan-400/20 flex items-end justify-center pb-2.5">
              <span className="text-[11px] font-medium text-cyan-200/75 bg-slate-950/65 px-2 py-0.5 rounded">
                Center
              </span>
            </div>
            <div className="flex items-end justify-center pb-2.5">
              <span className="text-[11px] font-medium text-cyan-200/75 bg-slate-950/65 px-2 py-0.5 rounded">
                Right
              </span>
            </div>
          </div>
        )}

        {/* Real-time Bounding Box Overlay */}
        {cameraActive && showBoundingBoxes && detectedObjects.length > 0 && (
          <svg
            aria-hidden="true"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {detectedObjects.map((obj) => {
              const [ymin, xmin, ymax, xmax] = obj.box_2d;
              const width = Math.max(20, xmax - xmin);
              const height = Math.max(20, ymax - ymin);
              const strokeColor =
                obj.urgency === HazardUrgency.URGENT
                  ? '#EF4444'
                  : obj.urgency === HazardUrgency.CAUTION
                  ? '#F59E0B'
                  : '#22D3EE';
              const labelY = ymin > 65 ? ymin - 12 : Math.min(980, ymin + 36);
              const displayLabel =
                obj.confidence !== undefined
                  ? `${obj.label} (${Math.round(obj.confidence * 100)}%) · ${obj.zone}`
                  : `${obj.label} · ${obj.zone}`;

              return (
                <g key={obj.id}>
                  <rect
                    x={xmin}
                    y={ymin}
                    width={width}
                    height={height}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="5"
                    rx="8"
                  />
                  <rect
                    x={xmin}
                    y={Math.max(0, labelY - 32)}
                    width={Math.min(1000 - xmin, Math.max(150, displayLabel.length * 14))}
                    height="36"
                    fill="rgba(6, 14, 31, 0.88)"
                    rx="6"
                  />
                  <text
                    x={xmin + 10}
                    y={Math.max(24, labelY - 7)}
                    fill="#F8FAFC"
                    fontSize="22"
                    fontWeight="600"
                    fontFamily="DM Sans, sans-serif"
                  >
                    {displayLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        )}

        {/* Urgent Obstacle Alert Scrim */}
        {cameraActive && urgentWarning && (
          <div
            role="alert"
            className="absolute top-3 left-3 right-3 rounded-xl border border-red-400/70 bg-red-950/90 px-4 py-3 text-sm sm:text-base font-semibold text-red-100 shadow-lg flex items-center gap-3"
          >
            <AlertTriangle className="h-5 w-5 text-red-300 shrink-0" aria-hidden="true" />
            <span>{urgentWarning}</span>
          </div>
        )}

        {/* Single Accessible Activation Overlay when standby or camera paused by voice */}
        {!cameraActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-[#081226] to-[#040914]">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              {cameraError ? (
                <CameraOff className="h-8 w-8 text-amber-300" aria-hidden="true" />
              ) : (
                <Mic className="h-8 w-8" aria-hidden="true" />
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-white">
              {cameraError
                ? 'Camera Unavailable'
                : assistantActive
                ? 'Voice Active · Camera Off'
                : 'Hands-Free AI Vision & Voice'}
            </h2>
            <p className="mt-2 max-w-md text-sm text-slate-300 leading-relaxed">
              {cameraError
                ? cameraError
                : assistantActive
                ? 'Say "Camera chalu karo" or "Start camera" anytime to turn the rear camera back on.'
                : 'Tap once below to start camera and continuous voice conversation in English, Hindi, or Hinglish.'}
            </p>
            {!assistantActive && (
              <button
                type="button"
                onClick={onActivateVisionMate}
                className="mt-6 inline-flex min-h-[56px] items-center gap-2.5 rounded-2xl bg-cyan-500 px-7 py-3.5 text-base font-bold text-slate-950 hover:bg-cyan-400 active:scale-[0.99] transition-all"
              >
                <Camera className="h-5 w-5" aria-hidden="true" />
                <span>Start VisionMate</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
