import {
  Camera,
  Eye,
  Volume2,
} from 'lucide-react';
import React from 'react';
import { PWAInstallButton } from './PWAInstallButton';

interface InfoSectionsProps {
  onExecuteSampleCommand: (cmd: string) => void;
}

const CONVERSATION_EXAMPLES = [
  {
    category: 'Natural Scene & Follow-Up Questions',
    examples: [
      { prompt: 'Mere saamne kya hai?', note: 'Analyzes the live camera and replies in Hindi/Hinglish' },
      { prompt: 'Aur right side mein?', note: 'Understands conversational follow-up using live view' },
      { prompt: 'What is on my left?', note: 'Checks camera-relative left zone immediately' },
      { prompt: 'Is there any obstacle ahead?', note: 'Checks stairs, furniture, people, or hazards' },
    ],
  },
  {
    category: 'Smart Reading (OCR) & Translation',
    examples: [
      { prompt: 'Padhkar batao isme kya likha hai?', note: 'Captures sharp frame and reads Hindi or English text' },
      { prompt: 'What does this signboard say?', note: 'Reads signboards, menus, labels, and medicine packs' },
      { prompt: 'Hindi mein samjhao', note: 'Explains or translates the previous reading naturally' },
      { prompt: 'Short mein batao', note: 'Summarizes what was just read aloud' },
    ],
  },
  {
    category: 'Object Finding & Color',
    examples: [
      { prompt: 'Achha, ab bottle dhundho', note: 'Searches surroundings and guides Left / Center / Right' },
      { prompt: 'Where are my keys?', note: 'Locates requested item in the live view' },
      { prompt: 'Ye kis color ka hai?', note: 'Identifies approximate color with lighting awareness' },
    ],
  },
  {
    category: 'Hands-Free Hardware & Voice Control',
    examples: [
      { prompt: 'Camera band kar do', note: 'Stops camera tracks while keeping voice active' },
      { prompt: 'Switch to front camera', note: 'Switches device camera lens hands-free' },
      { prompt: 'Flashlight on karo', note: 'Toggles rear torch on supported mobile devices' },
      { prompt: 'VisionMate band karo', note: 'Stops camera, microphone, and session cleanly' },
    ],
  },
];

export const InfoSections: React.FC<InfoSectionsProps> = ({ onExecuteSampleCommand }) => {
  return (
    <div className="space-y-16 pt-12 pb-20">
      {/* How It Works Section */}
      <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-20">
        <div className="max-w-2xl">
          <h2 id="how-heading" className="text-2xl sm:text-3xl font-bold text-white">
            Continuous Conversational Intelligence
          </h2>
          <p className="mt-2 text-base text-slate-300">
            One tap activates camera and bidirectional Gemini Live voice—no modes, wake phrases, or repeated button clicks required.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              step: '01. Listen & Interrupt Naturally',
              icon: Volume2,
              body: 'Streams 16kHz echo-cancelled microphone audio continuously on Android Chrome, iPhone Safari, and desktop browsers. Speak mid-sentence to interrupt anytime.',
            },
            {
              step: '02. Real-Time Camera & Tool AI',
              icon: Camera,
              body: 'Sees live camera frames continuously and automatically invokes high-resolution OCR, object finding, color checks, or camera controls based on your meaning.',
            },
            {
              step: '03. Proactive Hazard Safety',
              icon: Eye,
              body: 'Monitors scene changes silently in the background and speaks urgent obstacle alerts first—without interrupting ongoing conversation unnecessarily.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-slate-800 bg-[#0B172F] p-6"
            >
              <div className="flex items-center gap-3">
                <item.icon className="h-5 w-5 text-teal-300 shrink-0" aria-hidden="true" />
                <h3 className="text-base font-semibold text-white">{item.step}</h3>
              </div>
              <p className="mt-3 text-sm text-slate-300 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Natural Voice Examples */}
      <section id="voice-guide" aria-labelledby="voice-guide-heading" className="scroll-mt-20">
        <div className="max-w-2xl">
          <h2 id="voice-guide-heading" className="text-2xl sm:text-3xl font-bold text-white">
            Speak Naturally in English, Hindi, or Hinglish
          </h2>
          <p className="mt-2 text-base text-slate-300">
            No preset keywords or language toggles needed. VisionMate understands context, incomplete questions, and follow-ups—tap any example to try it.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
          {CONVERSATION_EXAMPLES.map((group) => (
            <div
              key={group.category}
              className="rounded-2xl border border-slate-800 bg-[#0B172F] p-6"
            >
              <h3 className="text-base font-semibold text-cyan-300 mb-4">{group.category}</h3>
              <ul className="space-y-2.5">
                {group.examples.map((item) => (
                  <li key={item.prompt}>
                    <button
                      type="button"
                      onClick={() => onExecuteSampleCommand(item.prompt)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-[#081226] px-4 py-2.5 text-left hover:border-cyan-500/50 hover:bg-[#112242] transition-colors"
                    >
                      <div className="text-sm font-medium text-white">&ldquo;{item.prompt}&rdquo;</div>
                      <div className="text-xs text-slate-400 mt-0.5">{item.note}</div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Safety, Cross-Platform Notes & Install */}
      <section id="about" aria-labelledby="about-heading" className="scroll-mt-20">
        <div className="rounded-2xl border border-slate-800 bg-[#0B172F] p-6 sm:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-4">
              <h2 id="about-heading" className="text-2xl font-bold text-white">
                Safety &amp; Mobile Platform Notes
              </h2>
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4">
                <h3 className="text-sm font-semibold text-amber-200">
                  Mobility Safety Notice
                </h3>
                <p className="mt-1 text-sm text-amber-100/90 leading-relaxed">
                  VisionMate supplements—and never replaces—a white cane, guide dog, or trained orientation aid. Single-lens camera vision cannot measure exact distances or guarantee an obstacle-free walking path.
                </p>
              </div>
              <div className="text-xs sm:text-sm text-slate-400 space-y-2 pt-1">
                <p>
                  <strong>Android Chrome &amp; iPhone Safari:</strong> Both platforms support camera, microphone, live bidirectional WebSocket audio streaming, and Bluetooth headsets over HTTPS. iPhone Safari requires one initial tap to unlock WebAudio and blocks background listening when the phone is locked or Safari is minimized.
                </p>
                <p>
                  <strong>Privacy &amp; Free-Tier Operation:</strong> Camera frames and voice streams are processed transiently with API keys kept strictly on the server. Uses free-tier-eligible Gemini models (`gemini-3.8-live` and `gemini-4-hydrogen`) with adaptive frame throttling and local offline fallback.
                </p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#081226] p-5">
              <div>
                <h3 className="text-base font-semibold text-white">Install Mobile Web App</h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Add VisionMate to your Android or iPhone home screen for instant launch directly from HTTPS without any laptop or local server.
                </p>
              </div>
              <div className="mt-5">
                <PWAInstallButton />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
