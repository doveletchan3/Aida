/**
 * Voice input (Web Speech API) and Voice output (SpeechSynthesis) for Aida.
 * Supports Cantonese (zh-HK) and English (en-US) only.
 */

export const LANGUAGES = {
  'zh-HK': {
    code: 'zh-HK',
    sttLang: 'yue-Hant-HK',
    sttFallback: 'zh-HK',
    short: '粵',
    name: '廣東話',
    fullLabel: 'Cantonese (zh-HK)'
  },
  'en-US': {
    code: 'en-US',
    sttLang: 'en-US',
    sttFallback: null,
    short: 'EN',
    name: 'English',
    fullLabel: 'English (en-US)'
  }
};

const SpeechRecognitionCtor =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition || null
    : null;

let activeRecognition = null;

export function isSpeechRecognitionSupported() {
  return Boolean(SpeechRecognitionCtor);
}

export function isSpeechSynthesisSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function normalizeLang(lang) {
  return lang === 'zh-HK' ? 'zh-HK' : 'en-US';
}

/**
 * Strip common conversational filler words from English & Cantonese voice queries.
 */
export function cleanAskQuery(rawText) {
  if (!rawText) return '';

  let text = String(rawText).trim();
  const original = text;

  // Strip leading/trailing punctuation and symbols
  text = text.replace(/[?!.,;:"'()[\]{}？！。，、；：「」『』（）]/g, ' ');

  // Remove Cantonese question/filler phrases
  const cantonesePhrases = [
    '好唔好食', '好冇食', '好唔好用', '好唔好飲', '好唔好',
    '好食嗎', '好食唔好食', '好飲嗎', '好用嗎', '伏唔伏',
    '值唔值得買', '買唔買得過', '係咪好食', '係唔係好食',
    '我有冇食過', '我有冇買過', '有冇食過', '有冇買過', '有冇記錄',
    '點樣評價', '評價點樣', '點樣', '係咪', '係唔係',
    '請問', '唔該', '幫我查下', '幫我搵下', '查下', '搵下',
    '呢個', '嗰個', '呢隻', '嗰隻', '呢款', '嗰款', '呢間', '嗰間',
    '愛達', '記錄', '評分', '好食', '唔好食'
  ];

  for (const phrase of cantonesePhrases) {
    text = text.split(phrase).join(' ');
  }

  // Remove trailing Cantonese sentence-final particles
  text = text.replace(/[呀啊呢嗎嘛啦咯㗎嘅囉喎]+(?=\s|$)/g, ' ');

  // Remove English multi-word filler phrases first
  const englishPhrases = [
    /\bhey\s+aida\b/gi,
    /\bhi\s+aida\b/gi,
    /\bask\s+aida\b/gi,
    /\bdid\s+i\s+like\b/gi,
    /\bdo\s+i\s+like\b/gi,
    /\bhave\s+i\s+tried\b/gi,
    /\bshould\s+i\s+buy\b/gi,
    /\bshould\s+i\s+get\b/gi,
    /\bshould\s+i\s+order\b/gi,
    /\btell\s+me\s+about\b/gi,
    /\bwhat\s+did\s+i\s+think\s+of\b/gi,
    /\bwhat\s+did\s+i\s+rate\b/gi,
    /\bhow\s+was\b/gi,
    /\bhow\s+is\b/gi,
    /\bhow\s+are\b/gi,
    /\bis\s+it\s+good\b/gi,
    /\bare\s+they\s+good\b/gi
  ];

  for (const regex of englishPhrases) {
    text = text.replace(regex, ' ');
  }

  // Remove single English filler words
  const englishStopWords = new Set([
    'aida', 'is', 'are', 'was', 'were', 'the', 'a', 'an', 'this', 'that', 'these', 'those',
    'good', 'bad', 'okay', 'ok', 'avoid', 'worth', 'nice', 'tasty', 'yummy', 'delicious',
    'did', 'do', 'does', 'i', 'me', 'my', 'we', 'like', 'liked', 'love', 'loved', 'hate',
    'try', 'tried', 'eat', 'ate', 'buy', 'bought', 'get', 'got', 'order', 'ordered',
    'recommend', 'please', 'check', 'find', 'search', 'for', 'about', 'at', 'from', 'in', 'of'
  ]);

  const tokens = text
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t && !englishStopWords.has(t.toLowerCase()));

  const cleaned = tokens.join(' ').trim();
  return cleaned || original.replace(/[?!.,？！。，]+$/g, '').trim();
}

export function stopListening() {
  if (activeRecognition) {
    try {
      activeRecognition.abort();
    } catch {
      // Ignore abort errors on already-stopped recognition
    }
    activeRecognition = null;
  }
}

/**
 * Start speech recognition in the chosen language (Cantonese yue-Hant-HK or English en-US).
 * Automatically falls back to zh-HK if a browser rejects yue-Hant-HK.
 */
export function startListening({
  lang = 'en-US',
  interimResults = true,
  onStart,
  onInterim,
  onResult,
  onError,
  onEnd,
  _useFallbackLang = false
} = {}) {
  if (!SpeechRecognitionCtor) {
    onError?.('unsupported', 'Voice recognition is not supported in this browser. You can type or use your keyboard mic.');
    return null;
  }

  stopListening();

  const normalized = normalizeLang(lang);
  const langConfig = LANGUAGES[normalized] || LANGUAGES['en-US'];
  const recognitionLang = _useFallbackLang && langConfig.sttFallback
    ? langConfig.sttFallback
    : langConfig.sttLang;

  const recognition = new SpeechRecognitionCtor();
  recognition.lang = recognitionLang;
  recognition.continuous = false;
  recognition.interimResults = interimResults;
  recognition.maxAlternatives = 1;

  let finalTranscript = '';
  let latestInterim = '';
  let emittedResult = false;
  let retryingFallback = false;

  recognition.onstart = () => {
    onStart?.();
  };

  recognition.onresult = (event) => {
    let interim = '';
    let finalAll = '';
    for (let i = 0; i < event.results.length; i += 1) {
      const result = event.results[i];
      const text = result[0]?.transcript || '';
      if (result.isFinal) {
        finalAll += text;
      } else {
        interim += text;
      }
    }
    finalTranscript = finalAll.trim();
    latestInterim = interim.trim();
    const combined = [finalTranscript, latestInterim].filter(Boolean).join(' ').trim();
    if (combined) {
      onInterim?.(combined);
    }
  };

  recognition.onerror = (event) => {
    const code = event.error || 'unknown';
    if (code === 'aborted') return;

    // If browser rejects yue-Hant-HK, transparently retry once with zh-HK
    if (code === 'language-not-supported' && !_useFallbackLang && langConfig.sttFallback) {
      retryingFallback = true;
      startListening({
        lang: normalized,
        interimResults,
        onStart,
        onInterim,
        onResult,
        onError,
        onEnd,
        _useFallbackLang: true
      });
      return;
    }

    const messages = {
      'not-allowed': 'Microphone access was blocked. Allow microphone permission in Chrome settings.',
      'service-not-allowed': 'Speech service is unavailable. You can type or use your keyboard mic.',
      'language-not-supported': normalized === 'zh-HK'
        ? 'Cantonese voice recognition is not installed on this device. You can use your keyboard mic.'
        : 'Voice recognition language is not supported on this device.',
      'no-speech': 'No speech detected. Try tapping the mic and speaking clearly.',
      'audio-capture': 'No microphone was found on this device.',
      network: 'Voice recognition needs an internet connection. Typing or your Android keyboard mic still works offline.'
    };

    onError?.(code, messages[code] || `Voice input error (${code}). You can still type instead.`);
  };

  recognition.onend = () => {
    if (activeRecognition === recognition) {
      activeRecognition = null;
    }
    if (retryingFallback) return;

    const bestText = (finalTranscript || latestInterim).trim();
    if (!emittedResult && bestText) {
      emittedResult = true;
      onResult?.(bestText);
    }
    onEnd?.();
  };

  activeRecognition = recognition;
  try {
    recognition.start();
  } catch (err) {
    activeRecognition = null;
    onError?.('start-failed', err?.message || 'Could not start microphone.');
    return null;
  }

  return {
    stop() {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
    abort() {
      try {
        recognition.abort();
      } catch {
        // ignore
      }
    }
  };
}

export function stopSpeaking() {
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

let cachedVoices = [];

function loadVoicesNow() {
  if (!isSpeechSynthesisSupported()) return [];
  const list = window.speechSynthesis.getVoices() || [];
  if (list.length > 0) {
    cachedVoices = list;
  }
  return cachedVoices;
}

if (isSpeechSynthesisSupported() && typeof window.speechSynthesis.addEventListener === 'function') {
  window.speechSynthesis.addEventListener('voiceschanged', loadVoicesNow);
}

function waitForVoices(timeoutMs = 350) {
  const existing = loadVoicesNow();
  if (existing.length > 0 || !isSpeechSynthesisSupported()) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(loadVoicesNow());
    };
    const timer = setTimeout(finish, timeoutMs);
    const onChanged = () => {
      clearTimeout(timer);
      window.speechSynthesis.removeEventListener?.('voiceschanged', onChanged);
      finish();
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', onChanged);
  });
}

function isMandarinVoice(voice) {
  const lang = (voice.lang || '').toLowerCase().replace('_', '-');
  const name = (voice.name || '').toLowerCase();
  if (lang === 'zh-cn' || lang === 'zh-tw' || lang === 'zh-sg' || lang.startsWith('cmn')) return true;
  if (/mandarin|putonghua|普通話|普通话|國語|国语|taiwan|mainland/i.test(name)) return true;
  return false;
}

function isCantoneseVoice(voice) {
  if (isMandarinVoice(voice)) return false;
  const lang = (voice.lang || '').toLowerCase().replace('_', '-');
  const name = (voice.name || '').toLowerCase();
  return (
    lang === 'zh-hk' ||
    lang === 'yue-hk' ||
    lang === 'yue-hant-hk' ||
    lang.startsWith('yue') ||
    /cantonese|粵語|粤语|廣東話|广东话|hong\s*kong|香港/i.test(name)
  );
}

function pickBestVoice(lang, voices) {
  if (!voices || !voices.length) return null;
  const target = normalizeLang(lang).toLowerCase();

  if (target === 'zh-hk') {
    const cantoneseVoices = voices.filter(isCantoneseVoice);
    if (!cantoneseVoices.length) return null;

    return (
      cantoneseVoices.find((v) => /yue/i.test(v.lang)) ||
      cantoneseVoices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'zh-hk') ||
      cantoneseVoices[0]
    );
  }

  return (
    voices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'en-us') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-')) ||
    voices.find((v) => v.lang.toLowerCase() === 'en') ||
    null
  );
}

/**
 * Speak text aloud using SpeechSynthesis in Cantonese (yue-HK / zh-HK) or English (en-US).
 * Strictly avoids falling back to Mandarin when Cantonese is selected.
 */
export async function speak(text, { lang = 'en-US', muted = false, onStart, onEnd, onUnavailable } = {}) {
  if (muted || !text || !isSpeechSynthesisSupported()) {
    return false;
  }

  stopSpeaking();

  const normalizedLang = normalizeLang(lang);
  const voices = await waitForVoices();
  const voice = pickBestVoice(normalizedLang, voices);

  // If Cantonese is selected and the browser reports voices, never let Android silently speak Mandarin
  if (normalizedLang === 'zh-HK' && voices.length > 0 && !voice) {
    onUnavailable?.(
      'No Cantonese TTS voice installed on this device. Install "Cantonese (Hong Kong)" in Android Settings → Text-to-speech, or switch to EN.'
    );
    return false;
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice?.lang || (normalizedLang === 'zh-HK' ? 'yue-HK' : 'en-US');
  utterance.rate = 1.0;

  if (voice) {
    utterance.voice = voice;
  }

  utterance.onstart = () => onStart?.();
  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onEnd?.();

  try {
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/**
 * Format spoken response for Ask Aida results in English or Cantonese.
 */
export function formatAskResponse(matches, query, lang = 'en-US') {
  const isCantonese = normalizeLang(lang) === 'zh-HK';

  if (!matches || matches.length === 0) {
    if (isCantonese) {
      return `搵唔到關於「${query}」嘅記錄。`;
    }
    return `No record found for ${query}.`;
  }

  const top = matches[0];
  const moreCount = matches.length - 1;

  if (isCantonese) {
    const verdictMap = { good: '好食', okay: '一般', avoid: '伏，唔好買' };
    const verdictText = verdictMap[top.verdict] || '好食';
    const placePart = top.store ? `喺${top.store}` : '';
    const notePart = top.notes ? `備註：${top.notes}。` : '';
    const morePart = moreCount > 0 ? ` 另外仲有${moreCount}個相關記錄。` : '';
    return `你${placePart}評過${top.name}為${verdictText}。${notePart}${morePart}`.trim();
  }

  const verdictMap = { good: 'Good', okay: 'Okay', avoid: 'Avoid' };
  const verdictText = verdictMap[top.verdict] || 'Good';
  const placePart = top.store ? ` at ${top.store}` : '';
  const notePart = top.notes ? ` Note: ${top.notes}.` : '';
  const morePart = moreCount > 0 ? ` Plus ${moreCount} more matching ${moreCount === 1 ? 'record' : 'records'}.` : '';
  return `You rated ${top.name}${placePart} as ${verdictText}.${notePart}${morePart}`.trim();
}
