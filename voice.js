/**
 * Voice input (Web Speech API) and Voice output (SpeechSynthesis) for Aida.
 * Supports Cantonese (zh-HK) and English (en-US) only.
 */

export const LANGUAGES = {
  'zh-HK': {
    code: 'zh-HK',
    short: '粵',
    name: '廣東話',
    fullLabel: 'Cantonese (zh-HK)'
  },
  'en-US': {
    code: 'en-US',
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
 * Start speech recognition in the chosen language (zh-HK or en-US).
 */
export function startListening({
  lang = 'en-US',
  interimResults = true,
  onStart,
  onInterim,
  onResult,
  onError,
  onEnd
} = {}) {
  if (!SpeechRecognitionCtor) {
    onError?.('unsupported', 'Voice recognition is not supported in this browser. You can type or use your keyboard mic.');
    return null;
  }

  stopListening();

  const recognition = new SpeechRecognitionCtor();
  recognition.lang = normalizeLang(lang);
  recognition.continuous = false;
  recognition.interimResults = interimResults;
  recognition.maxAlternatives = 1;

  let finalTranscript = '';
  let latestInterim = '';
  let emittedResult = false;

  recognition.onstart = () => {
    onStart?.();
  };

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const text = result[0]?.transcript || '';
      if (result.isFinal) {
        finalTranscript += text;
      } else {
        interim += text;
      }
    }
    latestInterim = interim;
    const combined = (finalTranscript + ' ' + interim).trim();
    if (combined) {
      onInterim?.(combined);
    }
    if (finalTranscript.trim()) {
      emittedResult = true;
      onResult?.(finalTranscript.trim());
    }
  };

  recognition.onerror = (event) => {
    const code = event.error || 'unknown';
    if (code === 'aborted') return;

    const messages = {
      'not-allowed': 'Microphone access was blocked. Allow microphone permission in Chrome settings.',
      'service-not-allowed': 'Speech service is unavailable. You can type or use your keyboard mic.',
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
    // Some Android browsers end without marking isFinal=true; use last interim if available
    if (!emittedResult && latestInterim.trim()) {
      emittedResult = true;
      onResult?.(latestInterim.trim());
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

function pickBestVoice(lang) {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;

  const target = normalizeLang(lang).toLowerCase();

  if (target === 'zh-hk') {
    return (
      voices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'zh-hk') ||
      voices.find((v) => /yue|cantonese|hong\s*kong/i.test(`${v.lang} ${v.name}`)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('zh-hk')) ||
      null
    );
  }

  return (
    voices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'en-us') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    null
  );
}

/**
 * Speak text aloud using SpeechSynthesis in Cantonese (zh-HK) or English (en-US).
 */
export function speak(text, { lang = 'en-US', muted = false, onStart, onEnd } = {}) {
  if (muted || !text || !isSpeechSynthesisSupported()) {
    return false;
  }

  stopSpeaking();

  const normalizedLang = normalizeLang(lang);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = normalizedLang;
  utterance.rate = 1.0;

  const voice = pickBestVoice(normalizedLang);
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
