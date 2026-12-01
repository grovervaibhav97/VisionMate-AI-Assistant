import { Menu, Power, X } from 'lucide-react';
import React, { useState } from 'react';

interface HeaderProps {
  assistantActive: boolean;
  onToggleAssistant: () => void;
  onOpenAccessibility: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  assistantActive,
  onToggleAssistant,
  onOpenAccessibility,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060E1F]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 h-16">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#workspace"
          className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          aria-label="VisionMate Home"
        >
          <svg
            className="h-7 w-7 shrink-0"
            viewBox="0 0 64 64"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M8 32C15 20 23 14 32 14C41 14 49 20 56 32C49 44 41 50 32 50C23 50 15 44 8 32Z"
              stroke="#22D3EE"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="32" cy="32" r="9" stroke="#14B8A6" strokeWidth="3.5" />
            <circle cx="32" cy="32" r="3.5" fill="#22D3EE" />
          </svg>
          <span>VisionMate</span>
        </a>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300"
        >
          <a
            href="#workspace"
            className="py-2 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
          >
            Assistant
          </a>
          <a
            href="#how-it-works"
            className="py-2 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </a>
          <a
            href="#voice-guide"
            className="py-2 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
          >
            Voice Guide
          </a>
          <a
            href="#about"
            className="py-2 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
          >
            Safety
          </a>
          <button
            type="button"
            onClick={onOpenAccessibility}
            className="py-2 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 text-left"
          >
            Accessibility
          </button>
        </nav>

        {/* Zone 3: Single primary activation / emergency stop control */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleAssistant}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              assistantActive
                ? 'bg-red-500/20 text-red-100 border border-red-400/50 hover:bg-red-500/30'
                : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
            }`}
          >
            <Power className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{assistantActive ? 'Stop VisionMate' : 'Start VisionMate'}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex md:hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-slate-800 bg-[#0B172F] px-4 py-3 flex flex-col gap-1"
        >
          {[
            { href: '#workspace', label: 'Assistant' },
            { href: '#how-it-works', label: 'How It Works' },
            { href: '#voice-guide', label: 'Voice Guide' },
            { href: '#about', label: 'Safety & Limits' },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] flex items-center rounded-lg px-3 text-base font-medium text-slate-200 hover:bg-slate-800/80 hover:text-cyan-300"
            >
              {item.label}
            </a>
          ))}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenAccessibility();
            }}
            className="min-h-[44px] flex items-center rounded-lg px-3 text-base font-medium text-cyan-300 hover:bg-slate-800/80 text-left"
          >
            Accessibility &amp; Manual Controls
          </button>
        </nav>
      )}
    </header>
  );
};
