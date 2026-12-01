import { WifiOff } from 'lucide-react';
import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2.5 rounded-xl border border-amber-400/50 bg-amber-950/95 px-4 py-2.5 text-sm font-medium text-amber-100 shadow-lg"
    >
      <WifiOff className="h-4 w-4 text-amber-300 shrink-0" aria-hidden="true" />
      <span>Offline Mode — Local brightness &amp; motion fallback active</span>
    </div>
  );
};
