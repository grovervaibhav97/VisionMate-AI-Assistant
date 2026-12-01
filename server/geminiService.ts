import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export const VISION_MODEL = 'gemini-4-hydrogen';
export const LIVE_MODEL = 'gemini-3.8-live';
export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as Error & { code?: string; status?: number }).code = 'API_KEY_MISSING';
    (err as Error & { code?: string; status?: number }).status = 503;
    throw err;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function getLiveGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as Error & { code?: string; status?: number }).code = 'API_KEY_MISSING';
    (err as Error & { code?: string; status?: number }).status = 503;
    throw err;
  }

  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const raw = err as { status?: number; message?: string; error?: { code?: number; status?: string } };
      const code = Number(raw?.status || raw?.error?.code || 0);
      const isTransient503 = code === 503 || /UNAVAILABLE|high demand/i.test(raw?.message || '');
      if (!isTransient503 || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export interface NormalizedGeminiError {
  status: number;
  code: string;
  message: string;
  quotaExceeded: boolean;
  apiKeyInvalid: boolean;
}

export function normalizeGeminiError(error: unknown): NormalizedGeminiError {
  const raw = error as {
    status?: number;
    code?: string | number;
    message?: string;
    error?: { code?: number; status?: string; message?: string };
  };
  const msg = raw?.error?.message || raw?.message || 'Unexpected Gemini API error.';
  const statusStr = String(raw?.error?.status || raw?.code || '');
  const numericStatus = Number(raw?.status || raw?.error?.code || 500);

  if (
    numericStatus === 429 ||
    statusStr.includes('RESOURCE_EXHAUSTED') ||
    /quota|rate limit|429/i.test(msg)
  ) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: 'Gemini API free-tier quota or rate limit reached. Switching to local fallback temporarily.',
      quotaExceeded: true,
      apiKeyInvalid: false,
    };
  }

  if (
    numericStatus === 403 ||
    statusStr.includes('PERMISSION_DENIED') ||
    statusStr.includes('API_KEY_INVALID') ||
    statusStr.includes('API_KEY_MISSING') ||
    /api key|permission denied/i.test(msg)
  ) {
    return {
      status: numericStatus === 503 ? 503 : 403,
      code: statusStr || 'API_KEY_INVALID',
      message: 'Gemini API key is missing or invalid. Please verify GEMINI_API_KEY in Settings > Secrets.',
      quotaExceeded: false,
      apiKeyInvalid: true,
    };
  }

  if (numericStatus === 404 || statusStr.includes('NOT_FOUND')) {
    return {
      status: 404,
      code: 'NOT_FOUND',
      message: `Requested Gemini model was not found: ${msg}`,
      quotaExceeded: false,
      apiKeyInvalid: false,
    };
  }

  return {
    status: numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    code: statusStr || 'GEMINI_ERROR',
    message: msg,
    quotaExceeded: false,
    apiKeyInvalid: false,
  };
}

export interface AnalyzeFrameInput {
  imageBase64: string;
  mimeType: string;
  mode: string;
  language: 'en' | 'hi';
  targetObject?: string;
  previousSummary?: string;
  sceneMemory?: string[];
  detailed?: boolean;
}

export async function analyzeVisionFrame(input: AnalyzeFrameInput) {
  const ai = getGeminiClient();
  const langInstruction =
    input.language === 'hi'
      ? 'Respond in clear, natural conversational Hindi (Devanagari script) suitable for spoken audio.'
      : 'Respond in clear, concise, natural English suitable for spoken audio.';

  const modeContext =
    input.mode === 'object_finder' && input.targetObject
      ? `Primary task: Locate "${input.targetObject}" in the frame. Set targetFound=true ONLY if clearly visible with strong visual evidence. In targetGuidance, tell the user which camera-relative zone (left, center, right) it appears in, or ask them to pan slowly if not visible.`
      : input.mode === 'scene_description'
      ? input.detailed
        ? 'Primary task: Provide a thorough, natural description of the environment (indoor/outdoor setting, layout, key furniture/objects, lighting, and any people or hazards).'
        : 'Primary task: Provide a concise 1–2 sentence natural description of the surrounding environment.'
      : input.mode === 'object_detection'
      ? 'Primary task: Identify all clearly visible everyday objects (people, chairs, tables, doors, vehicles, stairs, bottles, bags, books, walls, obstacles) with accurate bounding boxes and left/center/right zones.'
      : 'Primary task: Continuous environmental and obstacle awareness. Prioritize urgent hazards (stairs, vehicles, close obstacles, people directly ahead, walls/doors). Compare with previous scene memory and set deltaAnnouncement ONLY if something meaningful changed or newly appeared; set deltaAnnouncement to null if the scene is essentially unchanged.';

  const memoryBlock =
    input.sceneMemory && input.sceneMemory.length > 0
      ? `Recent scene memory: ${input.sceneMemory.slice(-3).join(' | ')}`
      : 'No prior scene memory.';

  const systemInstruction = `You are VisionMate, an AI visual accessibility assistant for blind and visually impaired users.
CRITICAL SAFETY & HONESTY RULES:
1. NEVER hallucinate objects, text, or people that are not clearly visible in the image.
2. NEVER claim exact distances in meters or feet unless obvious scale context exists, and NEVER guarantee a path is safe or issue confident walking commands.
3. Distinguish camera-relative zones strictly by horizontal image position:
   - "left": center X < 333 (0-1000 scale)
   - "center": center X between 333 and 666
   - "right": center X > 666
   Use phrasing like "in the camera's left view" / "on your left" carefully without claiming absolute physical compass orientation.
4. For bounding boxes (box_2d), return [ymin, xmin, ymax, xmax] integers from 0 to 1000.
5. Communicate uncertainty honestly if lighting is poor, the frame is blurry, or objects are partially occluded.
6. ${langInstruction}`;

  const promptText = `${modeContext}
Previous summary: ${input.previousSummary || 'None'}
${memoryBlock}
Analyze this camera frame accurately and return structured JSON.`;

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: VISION_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: input.mimeType || 'image/jpeg',
              data: input.imageBase64,
            },
          },
          { text: promptText },
        ],
      },
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            objects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  zone: { type: Type.STRING, description: 'Must be left, center, or right' },
                  box_2d: {
                    type: Type.ARRAY,
                    items: { type: Type.INTEGER },
                    description: '[ymin, xmin, ymax, xmax] scaled 0-1000',
                  },
                  isObstacle: { type: Type.BOOLEAN },
                  urgency: { type: Type.STRING, description: 'none, caution, or urgent' },
                  approximateColor: { type: Type.STRING },
                },
                required: ['label', 'zone', 'box_2d', 'isObstacle', 'urgency'],
              },
            },
            urgentWarning: { type: Type.STRING, nullable: true },
            sceneSummary: { type: Type.STRING },
            deltaAnnouncement: { type: Type.STRING, nullable: true },
            targetFound: { type: Type.BOOLEAN },
            targetGuidance: { type: Type.STRING, nullable: true },
            lighting: { type: Type.STRING, description: 'good, dim, dark, or overexposed' },
            clarity: { type: Type.STRING, description: 'clear, blurry, or obstructed' },
            uncertaintyNote: { type: Type.STRING, nullable: true },
          },
          required: [
            'objects',
            'sceneSummary',
            'targetFound',
            'lighting',
            'clarity',
          ],
        },
      },
    })
  );

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText);

  const normalizedObjects = Array.isArray(parsed.objects)
    ? parsed.objects.map((obj: Record<string, unknown>, idx: number) => {
        const box = Array.isArray(obj.box_2d) && obj.box_2d.length === 4
          ? (obj.box_2d.map((n) => Math.max(0, Math.min(1000, Number(n) || 0))) as [number, number, number, number])
          : ([250, 250, 750, 750] as [number, number, number, number]);
        const cx = (box[1] + box[3]) / 2;
        const computedZone = cx < 333 ? 'left' : cx > 666 ? 'right' : 'center';
        const zone =
          obj.zone === 'left' || obj.zone === 'center' || obj.zone === 'right'
            ? obj.zone
            : computedZone;
        const urgency =
          obj.urgency === 'urgent' || obj.urgency === 'caution' || obj.urgency === 'none'
            ? obj.urgency
            : obj.isObstacle
            ? 'caution'
            : 'none';
        return {
          id: `obj-${Date.now()}-${idx}`,
          label: String(obj.label || 'Object'),
          zone,
          box_2d: box,
          isObstacle: Boolean(obj.isObstacle),
          urgency,
          approximateColor: obj.approximateColor ? String(obj.approximateColor) : undefined,
        };
      })
    : [];

  return {
    objects: normalizedObjects,
    urgentWarning: parsed.urgentWarning ? String(parsed.urgentWarning) : null,
    sceneSummary: String(parsed.sceneSummary || ''),
    deltaAnnouncement: parsed.deltaAnnouncement ? String(parsed.deltaAnnouncement) : null,
    targetFound: Boolean(parsed.targetFound),
    targetGuidance: parsed.targetGuidance ? String(parsed.targetGuidance) : null,
    lighting:
      parsed.lighting === 'dim' ||
      parsed.lighting === 'dark' ||
      parsed.lighting === 'overexposed'
        ? parsed.lighting
        : 'good',
    clarity:
      parsed.clarity === 'blurry' || parsed.clarity === 'obstructed'
        ? parsed.clarity
        : 'clear',
    uncertaintyNote: parsed.uncertaintyNote ? String(parsed.uncertaintyNote) : null,
    source: 'gemini' as const,
    timestamp: Date.now(),
  };
}

export async function extractOcrFromFrame(
  imageBase64: string,
  mimeType: string,
  language: 'en' | 'hi'
) {
  const ai = getGeminiClient();
  const guidanceLang =
    language === 'hi'
      ? 'Write the guidance message in natural Hindi (Devanagari), while preserving the extracted document text in its original script/language (English, Hindi, or both).'
      : 'Write the guidance message in clear English, while preserving the extracted document text in its original script/language (English, Hindi, or both).';

  const systemInstruction = `You are VisionMate OCR, an optical character recognition assistant for visually impaired users.
RULES:
1. Extract ONLY clearly visible text from the image (books, newspapers, documents, printed notes, signboards, product labels, menus, letters, notices, medicine packaging).
2. Preserve original wording, numbers, dosages, and line breaks faithfully. NEVER guess or invent blurred/missing words—mark illegible sections as "[unclear]".
3. Support both English (Latin script) and Hindi (Devanagari script).
4. If the image shows medicine packaging or pharmaceutical labels, set isMedicinePackaging=true and DO NOT provide any medical advice or dosage interpretation—only transcribe visible text.
5. If the image is blurry, poorly lit, cut off, or contains no readable text, set clarityStatus appropriately and give short, actionable guidance (e.g., move closer/back, hold steady, turn on more light).
6. ${guidanceLang}`;

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: VISION_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: imageBase64,
            },
          },
          { text: 'Read and transcribe all visible text accurately from this image.' },
        ],
      },
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            extractedText: { type: Type.STRING },
            detectedLanguage: { type: Type.STRING, description: 'en, hi, mixed, or unknown' },
            documentType: { type: Type.STRING },
            clarityStatus: {
              type: Type.STRING,
              description: 'clear, blurry, poor_lighting, cut_off, or no_text',
            },
            guidance: { type: Type.STRING, nullable: true },
            isMedicinePackaging: { type: Type.BOOLEAN },
          },
          required: [
            'extractedText',
            'detectedLanguage',
            'documentType',
            'clarityStatus',
            'isMedicinePackaging',
          ],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    extractedText: String(parsed.extractedText || ''),
    detectedLanguage:
      parsed.detectedLanguage === 'en' ||
      parsed.detectedLanguage === 'hi' ||
      parsed.detectedLanguage === 'mixed'
        ? parsed.detectedLanguage
        : 'unknown',
    documentType: String(parsed.documentType || 'document'),
    clarityStatus:
      parsed.clarityStatus === 'blurry' ||
      parsed.clarityStatus === 'poor_lighting' ||
      parsed.clarityStatus === 'cut_off' ||
      parsed.clarityStatus === 'no_text'
        ? parsed.clarityStatus
        : 'clear',
    guidance: parsed.guidance ? String(parsed.guidance) : null,
    isMedicinePackaging: Boolean(parsed.isMedicinePackaging),
    timestamp: Date.now(),
  };
}

export async function recognizeColorFromFrame(
  imageBase64: string,
  mimeType: string,
  query: string,
  language: 'en' | 'hi'
) {
  const ai = getGeminiClient();
  const langRule =
    language === 'hi'
      ? 'Respond in natural Hindi (Devanagari).'
      : 'Respond in clear English.';

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: VISION_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: imageBase64,
            },
          },
          {
            text: `User asks: "${query}". Identify the approximate color of the requested object or center subject. Account for lighting/shadows and state uncertainty honestly if lighting is poor. ${langRule}`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            description: { type: Type.STRING },
            lightingNote: { type: Type.STRING, nullable: true },
            uncertain: { type: Type.BOOLEAN },
          },
          required: ['description', 'uncertain'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    description: String(parsed.description || ''),
    lightingNote: parsed.lightingNote ? String(parsed.lightingNote) : null,
    uncertain: Boolean(parsed.uncertain),
    timestamp: Date.now(),
  };
}

export async function interpretVoiceCommand(input: {
  transcript: string;
  imageBase64?: string;
  mimeType?: string;
  language: 'en' | 'hi' | 'auto';
  currentMode: string;
  sceneMemory?: string[];
}) {
  const ai = getGeminiClient();
  const langRule =
    input.language === 'hi'
      ? 'Reply in natural conversational Hindi unless the user spoke English.'
      : 'Automatically detect whether the user spoke in English, Hindi, or Hinglish, and reply in the SAME language and natural conversational style.';

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
  if (input.imageBase64) {
    parts.push({
      inlineData: {
        mimeType: input.mimeType || 'image/jpeg',
        data: input.imageBase64,
      },
    });
  }
  parts.push({
    text: `User said (may be English, Hindi, or Hinglish): "${input.transcript}"
Current context: ${input.currentMode}
Recent scene memory: ${(input.sceneMemory || []).slice(-3).join(' | ') || 'None'}
Understand the meaning and conversational intent (even if incomplete), and provide a concise, helpful spokenReply grounded ONLY in visible evidence if an image is attached. Never hallucinate unseen objects or claim a path is guaranteed safe. ${langRule}`,
  });

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: VISION_MODEL,
      contents: { parts },
      config: {
        systemInstruction:
          'You are VisionMate, a Siri-like conversational AI visual accessibility assistant. Understand natural English, Hindi, and Hinglish speech and map intent accurately.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            intent: {
              type: Type.STRING,
              description:
                'One of: activate_camera, stop_camera, switch_camera, toggle_flashlight, start_guidance, stop_guidance, describe_front, describe_left, describe_right, describe_scene, describe_scene_detailed, check_obstacle, list_objects, read_ocr, find_object, identify_color, repeat_last, speak_slower, speak_faster, stop_speaking, pause_awareness, resume_awareness, switch_language_hi, switch_language_en, switch_mode, open_settings, close_settings, help, stop_listening, exit_assistant, general_question',
            },
            targetMode: { type: Type.STRING, nullable: true },
            targetObject: { type: Type.STRING, nullable: true },
            zoneFilter: { type: Type.STRING, nullable: true },
            spokenReply: { type: Type.STRING },
            requiresVisionAnalysis: { type: Type.BOOLEAN },
            requiresOcr: { type: Type.BOOLEAN },
            requiresColorCheck: { type: Type.BOOLEAN },
          },
          required: ['intent', 'spokenReply'],
        },
      },
    })
  );

  return JSON.parse((response.text ?? '{}').trim());
}

export async function interpretAudioVoiceCommand(input: {
  audioBase64: string;
  audioMimeType: string;
  imageBase64?: string;
  imageMimeType?: string;
  language: 'en' | 'hi' | 'auto';
  currentMode: string;
  sceneMemory?: string[];
}) {
  const ai = getGeminiClient();
  const langRule =
    input.language === 'hi'
      ? 'Reply in natural conversational Hindi unless the user asked to speak in English.'
      : 'Automatically detect whether the user spoke in English, Hindi, or Hinglish, and reply in that SAME language and natural style unless they asked to translate/switch languages.';

  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
    {
      inlineData: {
        mimeType: input.audioMimeType || 'audio/webm',
        data: input.audioBase64,
      },
    },
  ];

  if (input.imageBase64) {
    parts.push({
      inlineData: {
        mimeType: input.imageMimeType || 'image/jpeg',
        data: input.imageBase64,
      },
    });
  }

  parts.push({
    text: `Listen carefully to the user's spoken voice audio (may be English, Hindi, or Hinglish).
Transcribe what they said into "transcript", identify the matching VisionMate "intent", extract any "targetObject" or "targetMode" or "zoneFilter", and produce a concise "spokenReply" grounded ONLY in the attached camera image if answering a visual question.
Current context: ${input.currentMode}
Recent scene memory: ${(input.sceneMemory || []).slice(-3).join(' | ') || 'None'}
${langRule}`,
  });

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: VISION_MODEL,
      contents: { parts },
      config: {
        systemInstruction:
          'You are VisionMate, a Siri-like voice-first AI visual accessibility assistant. Transcribe the user audio faithfully and map natural spoken requests to structured VisionMate intents.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            transcript: { type: Type.STRING },
            intent: {
              type: Type.STRING,
              description:
                'One of: activate_camera, stop_camera, switch_camera, toggle_flashlight, start_guidance, stop_guidance, describe_front, describe_left, describe_right, describe_scene, describe_scene_detailed, check_obstacle, list_objects, read_ocr, find_object, identify_color, repeat_last, speak_slower, speak_faster, stop_speaking, pause_awareness, resume_awareness, switch_language_hi, switch_language_en, switch_mode, open_settings, close_settings, help, stop_listening, exit_assistant, general_question',
            },
            targetMode: { type: Type.STRING, nullable: true },
            targetObject: { type: Type.STRING, nullable: true },
            zoneFilter: { type: Type.STRING, nullable: true },
            spokenReply: { type: Type.STRING },
            requiresVisionAnalysis: { type: Type.BOOLEAN },
            requiresOcr: { type: Type.BOOLEAN },
            requiresColorCheck: { type: Type.BOOLEAN },
          },
          required: ['transcript', 'intent', 'spokenReply'],
        },
      },
    })
  );

  return JSON.parse((response.text ?? '{}').trim());
}

export async function synthesizeGeminiSpeech(text: string, language: 'en' | 'hi') {
  const ai = getGeminiClient();
  const style =
    language === 'hi'
      ? 'Speak clearly in warm, natural Hindi at a steady, accessible pace.'
      : 'Speak clearly in calm, reassuring, natural English at an accessible pace.';

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text,
              speechMetadata: { style },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: language === 'hi' ? 'Kore' : 'Zephyr',
            },
          },
        },
      },
    })
  );

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('No audio returned from Gemini TTS.');
  }
  return base64Audio;
}
