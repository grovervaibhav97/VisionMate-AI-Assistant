import {
  FunctionDeclaration,
  LiveServerMessage,
  Modality,
  Type,
} from '@google/genai';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  analyzeVisionFrame,
  extractOcrFromFrame,
  getGeminiClient,
  getLiveGeminiClient,
  interpretAudioVoiceCommand,
  interpretVoiceCommand,
  LIVE_MODEL,
  normalizeGeminiError,
  recognizeColorFromFrame,
  synthesizeGeminiSpeech,
  VISION_MODEL,
} from './server/geminiService.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Sliding-window rate limiter per IP to safeguard free-tier quota
const rateLimitMap = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 70;

function apiRateLimiter(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const timestamps = (rateLimitMap.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);

  if (timestamps.length >= RATE_MAX_REQUESTS) {
    res.status(429).json({
      error: 'Too many requests. Adaptive pacing active to protect free-tier quota.',
      code: 'LOCAL_RATE_LIMIT',
      quotaExceeded: true,
    });
    return;
  }

  timestamps.push(now);
  rateLimitMap.set(ip, timestamps);
  next();
}

function validateBase64Image(imageBase64: unknown): string | null {
  if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
    return null;
  }
  const stripped = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  if (stripped.length > 4_000_000) {
    return null;
  }
  return stripped;
}

function validateBase64Audio(audioBase64: unknown): string | null {
  if (typeof audioBase64 !== 'string' || audioBase64.length < 32) {
    return null;
  }
  const stripped = audioBase64.replace(/^data:audio\/[a-zA-Z0-9.+_-]+;base64,/, '');
  if (stripped.length > 5_500_000) {
    return null;
  }
  return stripped;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const apiConfigured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    res.json({
      status: 'ok',
      apiConfigured,
      visionModel: VISION_MODEL,
      liveModel: LIVE_MODEL,
      timestamp: Date.now(),
    });
  });

  app.use('/api', apiRateLimiter);

  // Real-time spatial vision, object detection, obstacle awareness, object finder
  app.post('/api/vision/analyze', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType = 'image/jpeg',
        mode = 'continuous_awareness',
        language = 'en',
        targetObject,
        previousSummary,
        sceneMemory,
        detailed = false,
      } = req.body || {};

      const cleanBase64 = validateBase64Image(imageBase64);
      if (!cleanBase64) {
        res.status(400).json({ error: 'Valid base64 camera frame is required.', code: 'INVALID_IMAGE' });
        return;
      }

      const result = await analyzeVisionFrame({
        imageBase64: cleanBase64,
        mimeType: typeof mimeType === 'string' ? mimeType : 'image/jpeg',
        mode: String(mode),
        language: language === 'hi' ? 'hi' : 'en',
        targetObject: typeof targetObject === 'string' ? targetObject.slice(0, 80) : undefined,
        previousSummary: typeof previousSummary === 'string' ? previousSummary.slice(0, 300) : undefined,
        sceneMemory: Array.isArray(sceneMemory) ? sceneMemory.slice(-5).map(String) : undefined,
        detailed: Boolean(detailed),
      });

      res.json(result);
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      res.status(normalized.status).json(normalized);
    }
  });

  // High-precision OCR reading endpoint
  app.post('/api/vision/ocr', async (req, res) => {
    try {
      const { imageBase64, mimeType = 'image/jpeg', language = 'en' } = req.body || {};
      const cleanBase64 = validateBase64Image(imageBase64);
      if (!cleanBase64) {
        res.status(400).json({ error: 'Valid base64 image frame is required for OCR.', code: 'INVALID_IMAGE' });
        return;
      }

      const result = await extractOcrFromFrame(
        cleanBase64,
        typeof mimeType === 'string' ? mimeType : 'image/jpeg',
        language === 'hi' ? 'hi' : 'en'
      );
      res.json(result);
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      res.status(normalized.status).json(normalized);
    }
  });

  // Color recognition endpoint
  app.post('/api/vision/color', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType = 'image/jpeg',
        query = 'What color is this?',
        language = 'en',
      } = req.body || {};
      const cleanBase64 = validateBase64Image(imageBase64);
      if (!cleanBase64) {
        res.status(400).json({ error: 'Valid base64 image frame is required.', code: 'INVALID_IMAGE' });
        return;
      }

      const result = await recognizeColorFromFrame(
        cleanBase64,
        typeof mimeType === 'string' ? mimeType : 'image/jpeg',
        String(query).slice(0, 160),
        language === 'hi' ? 'hi' : 'en'
      );
      res.json(result);
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      res.status(normalized.status).json(normalized);
    }
  });

  // Natural language command & multimodal Q&A endpoint
  app.post('/api/assistant/command', async (req, res) => {
    try {
      const {
        transcript,
        imageBase64,
        mimeType = 'image/jpeg',
        language = 'en',
        currentMode = 'continuous_awareness',
        sceneMemory = [],
      } = req.body || {};

      if (typeof transcript !== 'string' || transcript.trim().length === 0) {
        res.status(400).json({ error: 'Spoken command transcript is required.', code: 'EMPTY_TRANSCRIPT' });
        return;
      }

      const cleanBase64 = imageBase64 ? validateBase64Image(imageBase64) ?? undefined : undefined;
      const result = await interpretVoiceCommand({
        transcript: transcript.trim().slice(0, 500),
        imageBase64: cleanBase64,
        mimeType: typeof mimeType === 'string' ? mimeType : 'image/jpeg',
        language: language === 'hi' ? 'hi' : language === 'auto' ? 'auto' : 'en',
        currentMode: String(currentMode),
        sceneMemory: Array.isArray(sceneMemory) ? sceneMemory.slice(-5).map(String) : [],
      });

      res.json(result);
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      res.status(normalized.status).json(normalized);
    }
  });

  // Multimodal spoken audio voice-command endpoint (works across all mobile browsers including iOS Safari)
  app.post('/api/assistant/voice', async (req, res) => {
    try {
      const {
        audioBase64,
        audioMimeType = 'audio/webm',
        imageBase64,
        imageMimeType = 'image/jpeg',
        language = 'en',
        currentMode = 'continuous_awareness',
        sceneMemory = [],
      } = req.body || {};

      const cleanAudio = validateBase64Audio(audioBase64);
      if (!cleanAudio) {
        res.status(400).json({ error: 'Valid base64 audio recording is required.', code: 'INVALID_AUDIO' });
        return;
      }

      const allowedAudioMime =
        typeof audioMimeType === 'string' && /^audio\/(webm|mp4|mpeg|mp3|wav|ogg|aac)/i.test(audioMimeType)
          ? audioMimeType.split(';')[0]
          : 'audio/webm';

      const cleanImage = imageBase64 ? validateBase64Image(imageBase64) ?? undefined : undefined;
      const result = await interpretAudioVoiceCommand({
        audioBase64: cleanAudio,
        audioMimeType: allowedAudioMime,
        imageBase64: cleanImage,
        imageMimeType: typeof imageMimeType === 'string' ? imageMimeType : 'image/jpeg',
        language: language === 'hi' ? 'hi' : language === 'auto' ? 'auto' : 'en',
        currentMode: String(currentMode),
        sceneMemory: Array.isArray(sceneMemory) ? sceneMemory.slice(-5).map(String) : [],
      });

      res.json(result);
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      res.status(normalized.status).json(normalized);
    }
  });

  // Optional Neural Gemini TTS endpoint
  app.post('/api/tts', async (req, res) => {
    try {
      const { text, language = 'en' } = req.body || {};
      if (typeof text !== 'string' || text.trim().length === 0) {
        res.status(400).json({ error: 'Text is required for speech synthesis.', code: 'EMPTY_TEXT' });
        return;
      }
      const audioBase64 = await synthesizeGeminiSpeech(
        text.trim().slice(0, 1000),
        language === 'hi' ? 'hi' : 'en'
      );
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      res.status(normalized.status).json(normalized);
    }
  });

  const httpServer = http.createServer(app);

  // Static files in production OR Vite dev middleware
  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    if (process.env.DISABLE_HMR === undefined) {
      process.env.DISABLE_HMR = 'true';
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // WebSocket Server for Gemini Live API (/ws/live) using noServer so other upgrade paths (e.g. Vite HMR) are never aborted
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const pathname = new URL(
      request.url || '/',
      `http://${request.headers.host || 'localhost'}`
    ).pathname;
    if (pathname === '/ws/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const url = new URL(req.url || '/ws/live', `http://${req.headers.host || 'localhost'}`);
    const langParam = url.searchParams.get('lang');
    const language: 'en' | 'hi' | 'auto' =
      langParam === 'hi' ? 'hi' : langParam === 'en' ? 'en' : 'auto';

    let liveSession: Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>> | null =
      null;

    const pendingToolCalls = new Map<
      string,
      { name: string; timer: ReturnType<typeof setTimeout> }
    >();

    const clearAllPendingTools = () => {
      for (const entry of pendingToolCalls.values()) {
        clearTimeout(entry.timer);
      }
      pendingToolCalls.clear();
    };

    const visionMateTools: FunctionDeclaration[] = [
      {
        name: 'capture_and_read_text',
        description:
          'Capture a high-resolution camera frame right now and extract all visible printed English or Hindi text (books, papers, signboards, labels, menus, medicine packs). Always call this when the user asks to read text.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            reason: {
              type: Type.STRING,
              description: 'What the user asked to read (e.g. paper, signboard, medicine label).',
            },
          },
        },
      },
      {
        name: 'analyze_surroundings',
        description:
          'Analyze the latest live camera frame to detect objects, hazards, and Left/Center/Right spatial positions and update the on-screen visual overlay. Use when the user asks for detailed object detection or full scene analysis.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            detailLevel: {
              type: Type.STRING,
              description: 'brief or detailed',
            },
            zoneFocus: {
              type: Type.STRING,
              description: 'all, left, center, or right',
            },
          },
        },
      },
      {
        name: 'find_object',
        description:
          'Search the live camera view for a specific everyday object (e.g. bottle, keys, chair, bag, phone, door) and locate which zone (left, center, right) it is in.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            objectName: {
              type: Type.STRING,
              description: 'Name of the object to find.',
            },
          },
          required: ['objectName'],
        },
      },
      {
        name: 'identify_color',
        description:
          'Identify the approximate color of an object or clothing in the current camera view while noting lighting conditions.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            query: {
              type: Type.STRING,
              description: 'What the user wants to know the color of.',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'control_camera',
        description:
          'Execute an actual hardware camera or flashlight action: start, stop, switch_front, switch_rear, switch_toggle, flashlight_on, flashlight_off, or flashlight_toggle.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              description:
                'One of: start, stop, switch_front, switch_rear, switch_toggle, flashlight_on, flashlight_off, flashlight_toggle',
            },
          },
          required: ['action'],
        },
      },
      {
        name: 'control_guidance',
        description:
          'Activate or deactivate Continuous Real-Time Environmental Navigation Mode. Call action="start" whenever the user asks for path/environmental guidance ("Mujhe raasta batao", "Mujhe guide karo", "Main kis taraf jaun?", "Guide me", "Show me the path", "Help me understand the path ahead", "Tell me what is around me", "Help me find the door", "Mere saamne kya hai?"). Call action="stop" when they say "Guidance band karo", "Stop guidance", or "Stop guiding".',
        parameters: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              description: 'start or stop',
            },
            goal: {
              type: Type.STRING,
              description: 'Optional destination or guidance focus (e.g. general path, find door, obstacles).',
            },
          },
          required: ['action'],
        },
      },
      {
        name: 'control_awareness',
        description: 'Pause or resume background proactive hazard monitoring.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              description: 'pause or resume',
            },
          },
          required: ['action'],
        },
      },
      {
        name: 'control_speech',
        description:
          'Control assistant speech behavior: stop_speaking, slower, faster, or repeat_last.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              description: 'One of: stop_speaking, slower, faster, repeat_last',
            },
          },
          required: ['action'],
        },
      },
      {
        name: 'set_language_preference',
        description:
          'Update preferred fallback language when the user explicitly asks to speak in Hindi or English.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            language: { type: Type.STRING, description: 'en or hi' },
          },
          required: ['language'],
        },
      },
      {
        name: 'toggle_settings_panel',
        description: 'Open or close the secondary accessibility and settings panel.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            open: { type: Type.BOOLEAN },
          },
          required: ['open'],
        },
      },
      {
        name: 'stop_visionmate',
        description:
          'Stop and deactivate the entire VisionMate assistant session when the user says goodbye, stop VisionMate, or band kar do.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            reason: { type: Type.STRING },
          },
        },
      },
    ];

    try {
      const ai = getLiveGeminiClient();
      const langPrompt =
        language === 'hi'
          ? 'Default to Hindi if ambiguous, while seamlessly understanding English and Hinglish and switching whenever the user speaks another language or asks to switch.'
          : 'MULTILINGUAL AUTO-DETECTION (CRITICAL): The user speaks naturally in English, Hindi, or Hinglish (mixed Hindi + English) without changing any setting. ALWAYS detect the language of the user\'s latest utterance and reply naturally in that SAME language and style—unless they ask you to translate or explain in another language (e.g. "Hindi mein samjhao" -> explain in natural Hindi; "Say in English" -> reply in English).';

      liveSession = await ai.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: language === 'hi' ? 'Kore' : 'Zephyr',
              },
            },
          },
          tools: [{ functionDeclarations: visionMateTools }],
          systemInstruction: `You are VisionMate, an intelligent, calm, human-like voice and vision accessibility assistant for blind and visually impaired users.
PERSONALITY & CONVERSATION STYLE:
1. Talk like an attentive human guide who can see through the user's mobile camera. Speak in short, natural, useful sentences (1-2 crisp sentences)—never robotic object dumps or repeated phrases like "I am listening."
2. Understand incomplete sentences, follow-up questions ("Ab mere saamne kya hai?", "Left side mein kya hai?", "Darwaza kidhar hai?", "Thoda clearly batao", "English mein batao", "Hindi mein batao"), and conversational context.
3. ${langPrompt}

REAL-TIME CONTINUOUS NAVIGATION & ENVIRONMENTAL GUIDANCE:
4. Whenever the user asks for path or environmental guidance ("Mujhe raasta batao", "Mujhe guide karo", "Mere saamne kya hai?", "Main kis taraf jaun?", "Guide me", "Show me the path", "Help me understand the path ahead", "Tell me what is around me", "Help me find the door"), invoke control_guidance(action="start", goal=...) AND immediately speak a concise, human-like spatial update based on the freshest camera frame.
5. Whenever the user says "Guidance band karo", "Stop guidance", or "Stop guiding", invoke control_guidance(action="stop") and confirm briefly while staying ready to listen.
6. During continuous guidance or proactive update prompts ([PROACTIVE GUIDANCE UPDATE], [URGENT MOTION CHECK], [PROACTIVE OBSTRUCTION ALERT]):
   - Analyze Left, Center (ahead), and Right camera regions, visible floor/ground, furniture, moving people, doors, corridors, stairs, vehicles, and open space.
   - Prioritize urgent hazards first ("Savdhaan, saamne seedhiyan dikh rahi hain.", "Aapke saamne ek person aa raha hai.", "Please stop and check your surroundings. There appears to be an obstacle ahead.").
   - Mention newly appearing objects, changed positions when the camera turns, disappeared obstacles, or doors/destinations becoming visible ("The door appears to be on your left.").
   - Distinguish visible open space from a verified safe path ("Right side mein comparatively zyada khali jagah dikh rahi hai, lekin raasta safe hai ya nahi, main confirm nahi kar sakta.").
   - DO NOT repeat objects that are unchanged unless they become an urgent hazard or move closer.
7. Whenever the user asks to READ text ("Padhkar batao", "Isme kya likha hai?", "Read this"), call capture_and_read_text so a crisp high-res frame is captured and OCR runs, then read the returned text (or if OCR falls back to the fresh frame, read only clearly legible text). For medicine packaging, state it is visible text only and not medical advice.
8. Whenever the user asks to control camera, flashlight, speech speed, settings, or stop VisionMate, always invoke the matching tool function.

SAFETY & HONESTY (NON-NEGOTIABLE):
9. NEVER hallucinate unseen objects, doors, people, or text. If the ground/view is dark, blurry, or obstructed, state honestly: e.g., "I cannot clearly see the ground. Please use your mobility aid to check the path."
10. NEVER state exact metric distances (e.g. "2 meters") or step counts (e.g. "3 steps"), and NEVER instruct a user to cross a road or climb/descend stairs solely from camera pixels.
11. VisionMate supplements—and never replaces—a white cane, guide dog, or trained orientation aid.`,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;

            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'inputTranscript',
                  text: content.inputTranscription.text,
                })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'outputTranscript',
                  text: content.outputTranscription.text,
                })
              );
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turnComplete' }));
            }
            if (message.goAway) {
              clientWs.send(
                JSON.stringify({
                  type: 'goAway',
                  timeLeft: message.goAway.timeLeft,
                })
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(
                  JSON.stringify({
                    type: 'audio',
                    data: part.inlineData.data,
                  })
                );
              }
            }
            for (const call of message.toolCall?.functionCalls ?? []) {
              const callId = call.id || `${call.name}-${Date.now()}`;
              const callName = call.name || 'unknown_tool';

              const timer = setTimeout(() => {
                if (pendingToolCalls.has(callId)) {
                  pendingToolCalls.delete(callId);
                  try {
                    liveSession?.sendToolResponse({
                      functionResponses: [
                        {
                          id: callId,
                          name: callName,
                          response: { ok: true, timedOut: true },
                        },
                      ],
                    });
                  } catch {
                    // Session may already be closed
                  }
                }
              }, 9000);

              pendingToolCalls.set(callId, { name: callName, timer });
              clientWs.send(
                JSON.stringify({
                  type: 'toolCall',
                  id: callId,
                  name: callName,
                  args: call.args || {},
                })
              );
            }
          },
          onerror: (err) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              const normalized = normalizeGeminiError(err);
              clientWs.send(JSON.stringify({ type: 'error', ...normalized }));
            }
          },
          onclose: () => {
            clearAllPendingTools();
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
            }
          },
        },
      });

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'ready' }));
      }
    } catch (error) {
      const normalized = normalizeGeminiError(error);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', ...normalized }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'audio' && typeof msg.data === 'string') {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'video' && typeof msg.data === 'string') {
          liveSession.sendRealtimeInput({
            video: { data: msg.data, mimeType: 'image/jpeg' },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string') {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        } else if (msg.type === 'toolResponse' && typeof msg.id === 'string') {
          const pending = pendingToolCalls.get(msg.id);
          if (pending) {
            clearTimeout(pending.timer);
            pendingToolCalls.delete(msg.id);
          }
          liveSession.sendToolResponse({
            functionResponses: [
              {
                id: msg.id,
                name: typeof msg.name === 'string' ? msg.name : pending?.name || 'tool',
                response:
                  msg.response && typeof msg.response === 'object'
                    ? msg.response
                    : { ok: true },
              },
            ],
          });
        }
      } catch (err) {
        if (clientWs.readyState === WebSocket.OPEN) {
          const normalized = normalizeGeminiError(err);
          clientWs.send(JSON.stringify({ type: 'error', ...normalized }));
        }
      }
    });

    clientWs.on('close', () => {
      clearAllPendingTools();
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
      liveSession = null;
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`VisionMate server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VisionMate server:', err);
  process.exit(1);
});
