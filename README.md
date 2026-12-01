# VisionMate – AI Accessibility Assistant

VisionMate is a voice-first, mobile-compatible AI visual assistance web application and Progressive Web App (PWA) designed to help visually impaired users understand their surroundings, detect potential obstacles, read printed text (English and Hindi), locate everyday objects, and converse naturally using voice commands.

> **Mobility Safety Notice:** VisionMate supplements—and never replaces—a white cane, guide dog, or trained orientation and mobility aid. Single-camera vision cannot guarantee a walking path is clear or measure exact metric distances without depth hardware.

---

## Key Features

- **Real-Time Camera System**: Prefers the rear camera (`environment`) on mobile devices, supports rear/front switching via voice or button, handles permission errors clearly, and stops tracks cleanly on shutdown.
- **Spatial Awareness (Left / Center / Right)**: Divides camera view into Left, Center, and Right zones, distinguishes camera-relative positions from physical compass orientation, and overlays high-contrast bounding boxes when detected.
- **Priority Obstacle Alerts**: Interrupts ordinary narration when potential urgent hazards (stairs, vehicles, people directly ahead, low furniture) appear.
- **Adaptive Continuous Awareness**: Uses on-device pixel brightness, gradient sharpness, and motion-delta filtering (`src/services/localVision.ts`) to skip unchanged scenes—conserving battery and free-tier Gemini API quota.
- **Bilingual Voice & Live AI**:
  - Hands-free Speech-to-Text (`en-IN` / `hi-IN`) with echo suppression while VisionMate is speaking, plus natural English, Hindi, and Hinglish command understanding.
  - Real-time multimodal **Gemini Live API** (`gemini-3.8-live`) WebSocket bridge (`/ws/live`) supporting 16kHz PCM mic streaming, 24kHz gapless playback, 1 FPS video streaming, and spoken tool execution.
- **High-Precision OCR Reading**: Reads books, newspapers, signboards, menus, notices, and medicine packaging in English and Hindi while guiding users on blur or poor lighting and avoiding unverified medical advice.
- **Object Finder & Color Recognition**: Voice-guided object search with panning guidance and lighting-aware color reporting.
- **PWA Installable Mobile Experience**: Installable to Android and iOS home screens with offline local lighting/motion fallback.

---

## Architecture Overview

```
Browser (React + TypeScript + Tailwind CSS + PWA)
  ├── Camera & Local Vision (MediaDevices + Canvas motion/brightness/blur)
  ├── Speech-to-Text (Web Speech API en-IN / hi-IN) + Echo Suppression
  ├── Priority TTS Engine (Browser SpeechSynthesis + optional Gemini TTS)
  ├── Gemini Live Client (16kHz PCM mic + 24kHz PCM playback + 1 FPS JPEG)
  │
  ├── HTTPS REST (/api/*) ──▶ Express Backend (server.ts)
  │                             ├── /api/vision/analyze  (gemini-4-hydrogen)
  │                             ├── /api/vision/ocr      (gemini-4-hydrogen)
  │                             ├── /api/vision/color    (gemini-4-hydrogen)
  │                             ├── /api/assistant/command (gemini-4-hydrogen)
  │                             └── /api/tts             (gemini-3.8-flash-lite-tts)
  └── WebSocket (/ws/live) ──▶ Express WS Bridge ──▶ Gemini Live (gemini-3.8-live)
```

---

## Setup & Local Development

### Prerequisites
- Node.js 20+
- A Google Gemini API key (`GEMINI_API_KEY`) configured in your environment or AI Studio Secrets panel.

### Installation & Running
```bash
npm install
cp .env.example .env
# Set GEMINI_API_KEY inside .env
npm run dev
```

Open `http://localhost:3000` (or HTTPS on mobile via deployment URL—required for mobile camera and microphone permissions).

---

## Production Build & Deployment

```bash
npm run build
NODE_ENV=production npm start
```

### Deployment Options (Free / Low-Cost)
1. **Google Cloud Run / AI Studio Deployment**:
   - Exposes port `3000` over HTTPS automatically (required for mobile `getUserMedia` camera/mic).
   - Set `GEMINI_API_KEY` as a runtime secret (never prefixed with `VITE_`).
   - Free tier includes monthly request and compute allowances; upgrading to a billing-enabled Gemini API key is optional if you exceed free-tier rate limits.
2. **Render / Railway / Fly.io**:
   - Build command: `npm install && npm run build`
   - Start command: `NODE_ENV=production npm start`
   - Environment variables: `GEMINI_API_KEY`, `NODE_ENV=production`

---

## Known Limitations

- **Mobile Background / Lock-Screen Listening**: Modern mobile browsers (Android Chrome, iOS Safari) suspend microphone capture when the screen locks or the browser tab is backgrounded. Keep VisionMate open in the foreground during use.
- **No Depth Sensor**: Standard monocular phone cameras cannot reliably measure exact metric distance; VisionMate intentionally avoids inventing meter/foot measurements.
- **Free-Tier API Quotas**: Continuous cloud vision uses free-tier-eligible Gemini models with adaptive frame skipping. If rate limits (`429 RESOURCE_EXHAUSTED`) are reached, VisionMate automatically transitions to local brightness/motion fallback until quota recovers.
