import {
  AssistantMode,
  LanguageCode,
  ParsedCommandResult,
  SpatialZone,
} from '../types/vision';

/**
 * Strips optional wake phrases ("hey visionmate", "visionmate", "ok visionmate", Hindi variants)
 * and checks whether a wake phrase was present when wakePhraseRequired is enabled.
 */
export function extractWakeCommand(
  rawText: string,
  wakeRequired: boolean
): { matched: boolean; cleaned: string } {
  const normalized = rawText.trim();
  const wakeRegex =
    /^(?:hey|hi|ok|okay|hello|suno|सुनो|हे)?\s*(?:vision\s*mate|visionmate|विज़नमेट|विजन\s*मेट)[,:\s]*/i;

  const hasWake = wakeRegex.test(normalized);
  const cleaned = normalized.replace(wakeRegex, '').trim();

  if (wakeRequired && !hasWake) {
    return { matched: false, cleaned: normalized };
  }

  return { matched: true, cleaned: cleaned || normalized };
}

/**
 * Deterministic local parser for rapid zero-token execution of English, Hindi, and Hinglish commands.
 * Returns null if the utterance is open-ended and should be handled by Gemini multimodal Q&A.
 */
export function parseLocalVoiceCommand(rawText: string): ParsedCommandResult | null {
  const t = rawText.toLowerCase().trim();
  if (!t) return null;

  // Speech controls (highest priority, zero latency)
  if (
    /\b(stop speaking|be quiet|shut up|quiet|silence|mute|stop talking)\b/.test(t) ||
    /(चुप हो जाओ|बोलना बंद करो|शांत हो जाओ|chup ho jao|bolna band karo|ruko)/i.test(t)
  ) {
    return { intent: 'stop_speaking' };
  }

  if (
    /\b(repeat|say that again|what did you say|repeat your last)\b/.test(t) ||
    /(दोहराओ|फिर से बोलो|phir se bolo|dobara bolo|kya kaha)/i.test(t)
  ) {
    return { intent: 'repeat_last' };
  }

  if (
    /\b(speak slower|slow down|slower)\b/.test(t) ||
    /(धीरे बोलो|धीमे बोलो|dheere bolo|ahista bolo|slow bolo)/i.test(t)
  ) {
    return { intent: 'speak_slower' };
  }

  if (
    /\b(speak faster|faster|speed up)\b/.test(t) ||
    /(तेज़ बोलो|जल्दी बोलो|tez bolo|jaldi bolo|fast bolo)/i.test(t)
  ) {
    return { intent: 'speak_faster' };
  }

  // Language switching
  if (
    /\b(switch to hindi|speak in hindi|hindi mode|hindi please)\b/.test(t) ||
    /(हिंदी में बोलो|हिंदी चालू करो|hindi me bolo|hindi mein bolo|hindi karo)/i.test(t)
  ) {
    return { intent: 'switch_language_hi', targetLanguage: LanguageCode.HI };
  }

  if (
    /\b(switch to english|speak in english|english mode|english please)\b/.test(t) ||
    /(अंग्रेजी में बोलो|इंग्लिश में बोलो|english me bolo|english mein bolo|english karo)/i.test(t)
  ) {
    return { intent: 'switch_language_en', targetLanguage: LanguageCode.EN };
  }

  // Camera controls
  if (
    /\b(switch camera|flip camera|change camera|front camera|rear camera|back camera)\b/.test(t) ||
    /(कैमरा बदलो|फ्रंट कैमरा|बैक कैमरा|camera badlo|camera change|camera ghumao)/i.test(t)
  ) {
    return { intent: 'switch_camera' };
  }

  if (
    /\b(start camera|turn on camera|open camera)\b/.test(t) ||
    /(कैमरा चालू करो|कैमरा ऑन करो|camera chalu karo|camera on karo)/i.test(t)
  ) {
    return { intent: 'activate_camera' };
  }

  if (
    /\b(stop camera|turn off camera|close camera)\b/.test(t) ||
    /(कैमरा बंद करो|कैमरा ऑफ करो|camera band karo|camera off karo)/i.test(t)
  ) {
    return { intent: 'stop_camera' };
  }

  if (
    /\b(flashlight|torch|turn on light|turn off light|flash on|flash off)\b/.test(t) ||
    /(फ्लैशलाइट|टॉर्च|लाइट जलाओ|लाइट बंद करो|torch on|torch off|light on|light off|flashlight on|flashlight off)/i.test(
      t
    )
  ) {
    return { intent: 'toggle_flashlight' };
  }

  if (/\b(close settings|hide settings)\b/.test(t) || /(सेटिंग्स बंद करो|settings band karo)/i.test(t)) {
    return { intent: 'close_settings' };
  }

  if (
    /\b(open settings|show settings|settings)\b/.test(t) ||
    /(सेटिंग्स खोलो|सेटिंग खोलो|settings kholo)/i.test(t)
  ) {
    return { intent: 'open_settings' };
  }

  // Continuous Environmental Guidance Mode
  if (
    /\b(stop guidance|stop guiding|stop navigation|end guidance|pause guidance)\b/.test(t) ||
    /(गाइडेंस बंद करो|रास्ता बताना बंद करो|नेविगेशन बंद करो|guidance band karo|raasta batana band karo|navigation band karo|guide karna band karo)/i.test(
      t
    )
  ) {
    return { intent: 'stop_guidance' };
  }

  if (
    /\b(guide me|show me the path|help me understand the path ahead|start guidance|start navigation|navigate me|help me find the door|where should i go|which way)\b/.test(
      t
    ) ||
    /(मुझे रास्ता बताओ|मुझे गाइड करो|मैं किस तरफ जाऊं|रास्ता बताओ|गाइड करो|mujhe raasta batao|mujhe guide karo|main kis taraf jaun|raasta batao|guide karo|darwaza kidhar hai)/i.test(
      t
    )
  ) {
    return {
      intent: 'start_guidance',
      targetObject: /\b(door|darwaza|दरवाज़ा|दरवाजा)\b/i.test(t) ? 'door' : undefined,
      requiresVisionAnalysis: true,
    };
  }

  // Awareness & Assistant lifecycle
  if (
    /\b(pause awareness|pause scanning|pause monitoring|pause)\b/.test(t) ||
    /(रोको|पॉज़ करो|जांच रोको|pause karo|ruk jao)/i.test(t)
  ) {
    return { intent: 'pause_awareness' };
  }

  if (
    /\b(resume awareness|continue awareness|start awareness|resume)\b/.test(t) ||
    /(फिर शुरू करो|जारी रखो|resume karo|chalu rakho)/i.test(t)
  ) {
    return { intent: 'resume_awareness' };
  }

  if (
    /\b(stop listening|exit assistant|turn off assistant|goodbye|bye visionmate)\b/.test(t) ||
    /(सुनना बंद करो|सहायक बंद करो|सुनना रोको|sunna band karo|exit karo)/i.test(t)
  ) {
    return { intent: 'exit_assistant' };
  }

  // Help
  if (
    /\b(help me|what can you do|commands|voice commands|help)\b/.test(t) ||
    /(मदद करो|सहायता|क्या कर सकते हो|madad karo|help karo)/i.test(t)
  ) {
    return { intent: 'help' };
  }

  // Mode switching
  if (
    /\b(live conversation|voice conversation|talk mode|chat mode|live mode)\b/.test(t) ||
    /(लाइव बातचीत|वॉइस चैट|baat karo|live mode)/i.test(t)
  ) {
    return { intent: 'switch_mode', targetMode: AssistantMode.VOICE_CONVERSATION };
  }

  if (/\b(object detection mode|detection mode|detect objects)\b/.test(t)) {
    return { intent: 'switch_mode', targetMode: AssistantMode.OBJECT_DETECTION, requiresVisionAnalysis: true };
  }

  if (/\b(continuous awareness mode|awareness mode)\b/.test(t)) {
    return { intent: 'switch_mode', targetMode: AssistantMode.CONTINUOUS_AWARENESS };
  }

  // OCR / Reading commands
  if (
    /\b(read this text|read text|read this document|read document|read this signboard|read sign|read label|read menu|read book|read medicine|scan text|ocr)\b/.test(
      t
    ) ||
    /(यह पढ़ो|टेक्स्ट पढ़ो|दस्तावेज़ पढ़ो|साइनबोर्ड पढ़ो|पढ़कर सुनाओ|padho|ye padho|likha hua padho|text padho)/i.test(
      t
    )
  ) {
    return {
      intent: 'read_ocr',
      targetMode: AssistantMode.OCR_READING,
      requiresOcr: true,
    };
  }

  // Object Finder commands: "find my bottle", "where is my bag", "bottle dhundo"
  const findMatchEn = t.match(/\b(?:find|locate|search for|where is|look for)\s+(?:my|the|a|an)?\s*([a-z0-9\s]{2,30})/i);
  if (findMatchEn && findMatchEn[1]) {
    const target = findMatchEn[1].replace(/\b(please|now|around me)\b/gi, '').trim();
    if (target.length >= 2) {
      return {
        intent: 'find_object',
        targetMode: AssistantMode.OBJECT_FINDER,
        targetObject: target,
        requiresVisionAnalysis: true,
      };
    }
  }

  const findMatchHi = rawText.match(/(.+?)\s+(?:ढूंढो|खोजो|कहाँ है|dhundo|khojo|kahan hai)/i);
  if (findMatchHi && findMatchHi[1]) {
    const target = findMatchHi[1].replace(/^(मेरा|मेरी|मेरे|mera|meri|mere)\s+/i, '').trim();
    if (target.length >= 2) {
      return {
        intent: 'find_object',
        targetMode: AssistantMode.OBJECT_FINDER,
        targetObject: target,
        requiresVisionAnalysis: true,
      };
    }
  }

  // Color recognition
  if (
    /\b(what color|which color|color is this|colour is this)\b/.test(t) ||
    /(किस रंग का|रंग क्या है|rang kya hai|kaun sa rang)/i.test(t)
  ) {
    return {
      intent: 'identify_color',
      requiresColorCheck: true,
    };
  }

  // Spatial zone queries
  if (
    /\b(what is on my left|on my left|to my left|left side)\b/.test(t) ||
    /(बाएँ क्या है|बाएं तरफ क्या है|mere left me kya hai|left me kya hai)/i.test(t)
  ) {
    return {
      intent: 'describe_left',
      zoneFilter: SpatialZone.LEFT,
      requiresVisionAnalysis: true,
    };
  }

  if (
    /\b(what is on my right|on my right|to my right|right side)\b/.test(t) ||
    /(दाएँ क्या है|दाएं तरफ क्या है|mere right me kya hai|right me kya hai)/i.test(t)
  ) {
    return {
      intent: 'describe_right',
      zoneFilter: SpatialZone.RIGHT,
      requiresVisionAnalysis: true,
    };
  }

  if (
    /\b(what is in front of me|what is ahead|in front of me|ahead of me)\b/.test(t) ||
    /(मेरे सामने क्या है|आगे क्या है|mere aage kya hai|samne kya hai)/i.test(t)
  ) {
    return {
      intent: 'describe_front',
      zoneFilter: SpatialZone.CENTER,
      requiresVisionAnalysis: true,
    };
  }

  if (
    /\b(is there an obstacle|any obstacle|any hazard|obstacle ahead|path clear)\b/.test(t) ||
    /(कोई बाधा है|कोई रुकावट|कोई खतरा|koi rukawat hai|aage rasta)/i.test(t)
  ) {
    return {
      intent: 'check_obstacle',
      requiresVisionAnalysis: true,
    };
  }

  if (
    /\b(what objects can you see|what do you see|list objects|detect objects)\b/.test(t) ||
    /(क्या क्या दिख रहा है|कौन सी वस्तुएं हैं|kya dikh raha hai)/i.test(t)
  ) {
    return {
      intent: 'list_objects',
      targetMode: AssistantMode.OBJECT_DETECTION,
      requiresVisionAnalysis: true,
    };
  }

  if (
    /\b(describe in detail|detailed description|describe everything)\b/.test(t) ||
    /(विस्तार से बताओ|विस्तार में बताओ|detail me batao)/i.test(t)
  ) {
    return {
      intent: 'describe_scene_detailed',
      targetMode: AssistantMode.SCENE_DESCRIPTION,
      requiresVisionAnalysis: true,
    };
  }

  if (
    /\b(describe my surroundings|describe surroundings|describe scene|where am i|what is around me)\b/.test(t) ||
    /(आसपास क्या है|आस-पास बताओ|charon taraf kya hai|aas paas kya hai)/i.test(t)
  ) {
    return {
      intent: 'describe_scene',
      targetMode: AssistantMode.SCENE_DESCRIPTION,
      requiresVisionAnalysis: true,
    };
  }

  // Just wake phrase alone ("Hey VisionMate")
  if (/^(hey|hi|ok|hello|सुनो)?\s*(vision\s*mate|visionmate|विज़नमेट)?$/i.test(t)) {
    return {
      intent: 'help',
    };
  }

  return null;
}
