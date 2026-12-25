import {
  getAllEntries,
  saveEntry,
  deleteEntry,
  importEntries,
  estimateEntriesSizeBytes
} from './db.js';
import { compressImage } from './image.js';
import {
  LANGUAGES,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  normalizeLang,
  cleanAskQuery,
  startListening,
  stopListening,
  speak,
  stopSpeaking,
  formatAskResponse
} from './voice.js';

const CATEGORY_EMOJI = {
  'Dim Sum': '🥟',
  Supermarket: '🛒',
  Restaurant: '🍜',
  Snacks: '🍘',
  Other: '🍽️'
};

const VERDICT_META = {
  good: { label: 'Good', emoji: '👍' },
  okay: { label: 'Okay', emoji: '😐' },
  avoid: { label: 'Avoid', emoji: '👎' }
};

const STORAGE_KEYS = {
  lang: 'aida-lang',
  muted: 'aida-tts-muted',
  colorScheme: 'color-scheme'
};

const state = {
  entries: [],
  searchQuery: '',
  selectedVerdict: 'all',
  selectedCategory: 'all',
  lang: loadStoredLang(),
  ttsMuted: loadStoredMuted(),
  editingId: null,
  currentDetailId: null,
  formPhoto: null,
  formCategory: 'Dim Sum',
  formVerdict: 'good',
  activeMicMode: null, // 'ask' | 'notes' | null
  lastAskSpeech: ''
};

// DOM References
const els = {
  recordCountLabel: document.getElementById('recordCountLabel'),
  langButtons: document.querySelectorAll('.lang-btn'),
  ttsToggleBtn: document.getElementById('ttsToggleBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),

  askForm: document.getElementById('askForm'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  askMicBtn: document.getElementById('askMicBtn'),
  askListeningBar: document.getElementById('askListeningBar'),
  askListeningStatus: document.getElementById('askListeningStatus'),
  askLiveTranscript: document.getElementById('askLiveTranscript'),
  stopAskMicBtn: document.getElementById('stopAskMicBtn'),
  statusHintBar: document.getElementById('statusHintBar'),

  askResultCard: document.getElementById('askResultCard'),
  askHeardLabel: document.getElementById('askHeardLabel'),
  askAnswerText: document.getElementById('askAnswerText'),
  replayAskBtn: document.getElementById('replayAskBtn'),
  dismissAskBtn: document.getElementById('dismissAskBtn'),

  verdictFilters: document.getElementById('verdictFilters'),
  categoryFilters: document.getElementById('categoryFilters'),
  recordsGrid: document.getElementById('recordsGrid'),
  emptyState: document.getElementById('emptyState'),
  emptyStateTitle: document.getElementById('emptyStateTitle'),
  emptyStateBody: document.getElementById('emptyStateBody'),
  emptyResetBtn: document.getElementById('emptyResetBtn'),

  fabAddBtn: document.getElementById('fabAddBtn'),
  toast: document.getElementById('toast'),

  // Entry Dialog
  entryDialog: document.getElementById('entryDialog'),
  entryDialogTitle: document.getElementById('entryDialogTitle'),
  closeEntryDialogBtn: document.getElementById('closeEntryDialogBtn'),
  cancelEntryBtn: document.getElementById('cancelEntryBtn'),
  entryForm: document.getElementById('entryForm'),
  cameraInput: document.getElementById('cameraInput'),
  galleryInput: document.getElementById('galleryInput'),
  photoPreviewWrap: document.getElementById('photoPreviewWrap'),
  photoPreviewImg: document.getElementById('photoPreviewImg'),
  removePhotoBtn: document.getElementById('removePhotoBtn'),
  photoStatusText: document.getElementById('photoStatusText'),
  itemNameInput: document.getElementById('itemNameInput'),
  storeInput: document.getElementById('storeInput'),
  itemDateInput: document.getElementById('itemDateInput'),
  entryCategoryGroup: document.getElementById('entryCategoryGroup'),
  entryVerdictGroup: document.getElementById('entryVerdictGroup'),
  notesInput: document.getElementById('notesInput'),
  notesMicBtn: document.getElementById('notesMicBtn'),
  notesMicLabel: document.getElementById('notesMicLabel'),
  notesListeningHint: document.getElementById('notesListeningHint'),
  notesLiveTranscript: document.getElementById('notesLiveTranscript'),
  notesOfflineHint: document.getElementById('notesOfflineHint'),
  saveEntryBtn: document.getElementById('saveEntryBtn'),

  // Detail Dialog
  detailDialog: document.getElementById('detailDialog'),
  detailTitle: document.getElementById('detailTitle'),
  closeDetailBtn: document.getElementById('closeDetailBtn'),
  detailPhotoWrap: document.getElementById('detailPhotoWrap'),
  detailPhotoImg: document.getElementById('detailPhotoImg'),
  detailVerdictBadge: document.getElementById('detailVerdictBadge'),
  detailCategoryTag: document.getElementById('detailCategoryTag'),
  detailStore: document.getElementById('detailStore'),
  detailDate: document.getElementById('detailDate'),
  detailSpeakBtn: document.getElementById('detailSpeakBtn'),
  detailNotes: document.getElementById('detailNotes'),
  detailDeleteBtn: document.getElementById('detailDeleteBtn'),
  detailEditBtn: document.getElementById('detailEditBtn'),

  // Delete Confirm Dialog
  deleteDialog: document.getElementById('deleteDialog'),
  deleteDialogTitle: document.getElementById('deleteDialogTitle'),

  // Settings Dialog
  settingsDialog: document.getElementById('settingsDialog'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  themeControl: document.getElementById('themeControl'),
  themeSystemBtn: document.getElementById('themeSystemBtn'),
  settingsLangControl: document.getElementById('settingsLangControl'),
  settingsTtsCheck: document.getElementById('settingsTtsCheck'),
  storageStats: document.getElementById('storageStats'),
  exportBackupBtn: document.getElementById('exportBackupBtn'),
  importBackupInput: document.getElementById('importBackupInput')
};

let toastTimer = null;

function loadStoredLang() {
  try {
    return normalizeLang(localStorage.getItem(STORAGE_KEYS.lang) || 'en-US');
  } catch {
    return 'en-US';
  }
}

function loadStoredMuted() {
  try {
    return localStorage.getItem(STORAGE_KEYS.muted) === 'true';
  } catch {
    return false;
  }
}

function showToast(message) {
  if (!message) return;
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2800);
}

function toDateInputValue(timestamp) {
  const d = timestamp ? new Date(timestamp) : new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateInputToTimestamp(dateStr, fallbackTimestamp) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return fallbackTimestamp || Date.now();
  }
  // If editing and the YYYY-MM-DD didn't change, preserve the original timestamp
  if (fallbackTimestamp && toDateInputValue(fallbackTimestamp) === dateStr) {
    return fallbackTimestamp;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  // Use local noon so timezone offsets never shift the calendar date
  return new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
}

function formatDate(timestamp) {
  if (!timestamp) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/* ==========================================================================
   Theme Management (System / Light / Dark)
   ========================================================================== */

const darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

function getStoredTheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEYS.colorScheme);
    return val === 'light' || val === 'dark' ? val : 'system';
  } catch {
    return 'system';
  }
}

function applyTheme(mode, { persist = true } = {}) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = mode === 'light' || mode === 'dark' ? mode : 'light dark';
  if (meta) {
    meta.content = content;
  }
  if (persist) {
    try {
      if (mode === 'system') {
        localStorage.removeItem(STORAGE_KEYS.colorScheme);
      } else {
        localStorage.setItem(STORAGE_KEYS.colorScheme, mode);
      }
    } catch {
      // Ignore storage errors
    }
  }
  syncThemeUI(mode);
}

function syncThemeUI(mode = getStoredTheme()) {
  const sysLabel = darkMediaQuery.matches ? 'System (Dark)' : 'System (Light)';
  els.themeSystemBtn.textContent = sysLabel;

  for (const btn of els.themeControl.querySelectorAll('.seg-btn')) {
    const active = btn.dataset.theme === mode;
    btn.setAttribute('aria-checked', String(active));
  }
}

/* ==========================================================================
   Language & TTS Controls (Cantonese zh-HK & English en-US only)
   ========================================================================== */

function setLanguage(lang) {
  state.lang = normalizeLang(lang);
  try {
    localStorage.setItem(STORAGE_KEYS.lang, state.lang);
  } catch {
    // ignore
  }

  for (const btn of els.langButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.lang === state.lang));
  }
  for (const btn of els.settingsLangControl.querySelectorAll('.seg-btn')) {
    btn.setAttribute('aria-checked', String(btn.dataset.lang === state.lang));
  }

  els.searchInput.placeholder =
    state.lang === 'zh-HK'
      ? '問 Aida：「蝦餃好唔好食？」或搜尋…'
      : 'Ask Aida: “Is Har Gow good?” or search…';
}

function setTtsMuted(muted) {
  state.ttsMuted = Boolean(muted);
  if (state.ttsMuted) {
    stopSpeaking();
  }
  try {
    localStorage.setItem(STORAGE_KEYS.muted, String(state.ttsMuted));
  } catch {
    // ignore
  }

  els.ttsToggleBtn.classList.toggle('is-muted', state.ttsMuted);
  els.ttsToggleBtn.setAttribute('aria-pressed', String(state.ttsMuted));
  els.ttsToggleBtn.setAttribute('aria-label', state.ttsMuted ? 'Unmute voice output' : 'Mute voice output');
  els.ttsToggleBtn.title = state.ttsMuted ? 'Voice output muted' : 'Voice output on';

  const onIcon = els.ttsToggleBtn.querySelector('.icon-sound-on');
  const offIcon = els.ttsToggleBtn.querySelector('.icon-sound-off');
  if (onIcon && offIcon) {
    onIcon.hidden = state.ttsMuted;
    offIcon.hidden = !state.ttsMuted;
  }

  els.settingsTtsCheck.checked = !state.ttsMuted;
}

/* ==========================================================================
   Offline & Speech Support Hints
   ========================================================================== */

function updateEnvironmentHints() {
  const offline = !navigator.onLine;
  const speechSupported = isSpeechRecognitionSupported();

  if (offline) {
    els.statusHintBar.textContent =
      'Offline mode: all saved records and photos are available. Typing or your keyboard mic works offline.';
    els.statusHintBar.hidden = false;
    els.notesOfflineHint.hidden = false;
  } else if (!speechSupported) {
    els.statusHintBar.textContent =
      'Browser voice recognition is unavailable here. Typing or your keyboard mic works anytime.';
    els.statusHintBar.hidden = false;
    els.notesOfflineHint.hidden = false;
  } else {
    els.statusHintBar.hidden = true;
    els.notesOfflineHint.hidden = true;
  }
}

/* ==========================================================================
   Search, Filtering & Rendering
   ========================================================================== */

function scoreEntry(entry, query) {
  const q = query.trim().toLowerCase();
  if (!q) return 1;

  const name = (entry.name || '').toLowerCase();
  const store = (entry.store || '').toLowerCase();
  const category = (entry.category || '').toLowerCase();
  const notes = (entry.notes || '').toLowerCase();
  const combined = `${name} ${store} ${category} ${notes}`;

  // Exact or substring match gets highest priority
  if (name === q) return 100;
  if (name.includes(q)) return 80;
  if (store.includes(q)) return 60;
  if (notes.includes(q)) return 45;
  if (category.includes(q)) return 35;

  // Multi-token match (works for phrases like "har gow kirin")
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    let matched = 0;
    for (const token of tokens) {
      if (combined.includes(token)) matched += 1;
    }
    if (matched === tokens.length) return 50;
    if (matched > 0) return matched * 15;
  }

  return 0;
}

function getFilteredEntries(queryOverride = null, { ignoreFilters = false } = {}) {
  const q = (queryOverride !== null ? queryOverride : state.searchQuery).trim();

  const filtered = state.entries
    .filter((entry) => {
      if (!ignoreFilters) {
        if (state.selectedVerdict !== 'all' && entry.verdict !== state.selectedVerdict) {
          return false;
        }
        if (state.selectedCategory !== 'all' && entry.category !== state.selectedCategory) {
          return false;
        }
      }
      if (!q) return true;
      return scoreEntry(entry, q) > 0;
    })
    .map((entry) => ({ entry, score: q ? scoreEntry(entry, q) : 0 }));

  if (q) {
    filtered.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (b.entry.updatedAt || 0) - (a.entry.updatedAt || 0);
    });
  }

  return filtered.map((item) => item.entry);
}

function renderRecords() {
  const total = state.entries.length;
  els.recordCountLabel.textContent = `${total} ${total === 1 ? 'item' : 'items'}`;
  els.clearSearchBtn.hidden = !state.searchQuery.trim();

  const matches = getFilteredEntries();
  els.recordsGrid.replaceChildren();

  if (matches.length === 0) {
    els.emptyState.hidden = false;
    const hasFilters =
      Boolean(state.searchQuery.trim()) ||
      state.selectedVerdict !== 'all' ||
      state.selectedCategory !== 'all';

    if (total === 0) {
      els.emptyStateTitle.textContent = 'No items saved yet';
      els.emptyStateBody.textContent =
        'Tap the + button to snap a photo of dim sum, snacks, or supermarket finds and save your rating.';
      els.emptyResetBtn.hidden = true;
    } else if (hasFilters) {
      els.emptyStateTitle.textContent = 'No matching records';
      els.emptyStateBody.textContent = state.searchQuery.trim()
        ? `No saved items matched “${state.searchQuery.trim()}”.`
        : 'Try switching the category or verdict filter.';
      els.emptyResetBtn.hidden = false;
    }
    return;
  }

  els.emptyState.hidden = true;

  const fragment = document.createDocumentFragment();
  for (const entry of matches) {
    fragment.appendChild(createRecordCard(entry));
  }
  els.recordsGrid.appendChild(fragment);
}

function createRecordCard(entry) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'record-card';
  card.dataset.id = entry.id;

  const media = document.createElement('div');
  media.className = 'card-media';

  if (entry.photo) {
    const img = document.createElement('img');
    img.className = 'card-photo';
    img.src = entry.photo;
    img.alt = entry.name;
    img.loading = 'lazy';
    media.appendChild(img);
  } else {
    const placeholder = document.createElement('div');
    placeholder.className = 'card-placeholder';
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.textContent = CATEGORY_EMOJI[entry.category] || '🍽️';
    media.appendChild(placeholder);
  }

  const verdictInfo = VERDICT_META[entry.verdict] || VERDICT_META.good;
  const badge = document.createElement('span');
  badge.className = `verdict-badge card-badge-overlay ${entry.verdict}`;
  badge.textContent = `${verdictInfo.emoji} ${verdictInfo.label}`;
  media.appendChild(badge);

  const body = document.createElement('div');
  body.className = 'card-body';

  const title = document.createElement('h3');
  title.className = 'card-title';
  title.textContent = entry.name;
  body.appendChild(title);

  if (entry.store) {
    const store = document.createElement('p');
    store.className = 'card-store';
    store.textContent = `📍 ${entry.store}`;
    body.appendChild(store);
  }

  if (entry.notes) {
    const notes = document.createElement('p');
    notes.className = 'card-notes-preview';
    notes.textContent = entry.notes;
    body.appendChild(notes);
  }

  const footer = document.createElement('div');
  footer.className = 'card-meta-footer';

  const cat = document.createElement('span');
  cat.className = 'category-tag';
  cat.textContent = entry.category;

  const date = document.createElement('time');
  date.textContent = formatDate(entry.createdAt);

  footer.append(cat, date);
  body.appendChild(footer);
  card.append(media, body);

  card.addEventListener('click', () => openDetailModal(entry.id));
  return card;
}

/* ==========================================================================
   "Ask Aida" Voice & Text Query Flow
   ========================================================================== */

function runAskQuery(rawQuery, { speakAnswer = true } = {}) {
  const raw = String(rawQuery || '').trim();
  if (!raw) {
    els.askResultCard.hidden = true;
    return;
  }

  const cleaned = cleanAskQuery(raw);
  state.searchQuery = cleaned;
  els.searchInput.value = cleaned;

  // Search with current filters first; if none found while filters are active, widen to all records
  let matches = getFilteredEntries(cleaned);
  if (matches.length === 0 && (state.selectedVerdict !== 'all' || state.selectedCategory !== 'all')) {
    const allMatches = getFilteredEntries(cleaned, { ignoreFilters: true });
    if (allMatches.length > 0) {
      resetFilterChips();
      matches = allMatches;
    }
  }

  renderRecords();

  const answer = formatAskResponse(matches, cleaned, state.lang);
  state.lastAskSpeech = answer;

  els.askHeardLabel.textContent =
    raw.toLowerCase() !== cleaned.toLowerCase()
      ? `Heard “${raw}” → searching “${cleaned}”`
      : `Aida answer for “${cleaned}”`;
  els.askAnswerText.textContent = answer;
  els.askResultCard.hidden = false;

  if (speakAnswer && !state.ttsMuted) {
    speak(answer, {
      lang: state.lang,
      muted: state.ttsMuted,
      onUnavailable: (msg) => showToast(msg)
    });
  }
}

function resetFilterChips() {
  state.selectedVerdict = 'all';
  state.selectedCategory = 'all';
  for (const btn of els.verdictFilters.querySelectorAll('.chip')) {
    btn.classList.toggle('active', btn.dataset.verdict === 'all');
  }
  for (const btn of els.categoryFilters.querySelectorAll('.chip')) {
    btn.classList.toggle('active', btn.dataset.category === 'all');
  }
}

function toggleAskMic() {
  if (state.activeMicMode === 'ask') {
    stopListening();
    return;
  }

  stopSpeaking();
  state.activeMicMode = 'ask';

  const langInfo = LANGUAGES[state.lang] || LANGUAGES['en-US'];
  els.askMicBtn.classList.add('listening');
  els.askListeningStatus.textContent = `Listening (${langInfo.name})…`;
  els.askLiveTranscript.textContent =
    state.lang === 'zh-HK' ? '講出食物名或問「好唔好食？」' : 'Say an item or ask “Is it good?”';
  els.askListeningBar.hidden = false;

  const ctrl = startListening({
    lang: state.lang,
    interimResults: true,
    onInterim(transcript) {
      els.askLiveTranscript.textContent = transcript;
    },
    onResult(transcript) {
      els.askLiveTranscript.textContent = transcript;
      runAskQuery(transcript, { speakAnswer: true });
    },
    onError(_code, message) {
      showToast(message);
    },
    onEnd() {
      state.activeMicMode = null;
      els.askMicBtn.classList.remove('listening');
      els.askListeningBar.hidden = true;
    }
  });

  if (!ctrl) {
    state.activeMicMode = null;
    els.askMicBtn.classList.remove('listening');
    els.askListeningBar.hidden = true;
  }
}

/* ==========================================================================
   Quick Add / Edit Entry Modal
   ========================================================================== */

function openEntryModal(entry = null) {
  stopListening();
  stopSpeaking();

  state.editingId = entry ? entry.id : null;
  state.formPhoto = entry ? entry.photo : null;
  state.formCategory = entry ? entry.category : 'Dim Sum';
  state.formVerdict = entry ? entry.verdict : 'good';

  els.entryDialogTitle.textContent = entry ? 'Edit Item' : 'Quick Add';
  els.saveEntryBtn.textContent = entry ? 'Update Item' : 'Save Item';

  els.itemNameInput.value = entry ? entry.name : '';
  els.storeInput.value = entry ? entry.store : '';
  els.itemDateInput.value = toDateInputValue(entry ? entry.createdAt : Date.now());
  els.notesInput.value = entry ? entry.notes : '';
  els.cameraInput.value = '';
  els.galleryInput.value = '';
  els.photoStatusText.hidden = true;

  updatePhotoPreviewUI();
  updateEntryCategoryUI();
  updateEntryVerdictUI();

  els.entryDialog.showModal();
}

function updatePhotoPreviewUI() {
  if (state.formPhoto) {
    els.photoPreviewImg.src = state.formPhoto;
    els.photoPreviewWrap.hidden = false;
  } else {
    els.photoPreviewImg.removeAttribute('src');
    els.photoPreviewWrap.hidden = true;
  }
}

function updateEntryCategoryUI() {
  for (const btn of els.entryCategoryGroup.querySelectorAll('.chip')) {
    const active = btn.dataset.value === state.formCategory;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  }
}

function updateEntryVerdictUI() {
  for (const btn of els.entryVerdictGroup.querySelectorAll('.verdict-btn')) {
    const active = btn.dataset.value === state.formVerdict;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  }
}

async function handlePhotoSelected(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  els.photoStatusText.textContent = 'Compressing photo…';
  els.photoStatusText.hidden = false;

  try {
    const dataUrl = await compressImage(file, { maxWidth: 800, maxHeight: 1200, quality: 0.75 });
    state.formPhoto = dataUrl;
    updatePhotoPreviewUI();
    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    els.photoStatusText.textContent = `Photo ready (${formatBytes(approxBytes)})`;
  } catch (err) {
    els.photoStatusText.hidden = true;
    showToast(err?.message || 'Could not process that photo.');
  } finally {
    event.target.value = '';
  }
}

function toggleNotesMic() {
  if (state.activeMicMode === 'notes') {
    stopListening();
    return;
  }

  stopSpeaking();
  state.activeMicMode = 'notes';

  const langInfo = LANGUAGES[state.lang] || LANGUAGES['en-US'];
  els.notesMicBtn.classList.add('listening');
  els.notesMicLabel.textContent = 'Stop';
  els.notesLiveTranscript.textContent = `Listening (${langInfo.name})…`;
  els.notesListeningHint.hidden = false;

  const ctrl = startListening({
    lang: state.lang,
    interimResults: true,
    onInterim(transcript) {
      els.notesLiveTranscript.textContent = transcript;
    },
    onResult(transcript) {
      const existing = els.notesInput.value.trim();
      const separator = existing ? (state.lang === 'zh-HK' ? '，' : ' ') : '';
      els.notesInput.value = `${existing}${separator}${transcript}`;
      els.notesInput.focus();
    },
    onError(_code, message) {
      showToast(message);
    },
    onEnd() {
      state.activeMicMode = null;
      els.notesMicBtn.classList.remove('listening');
      els.notesMicLabel.textContent = 'Dictate';
      els.notesListeningHint.hidden = true;
    }
  });

  if (!ctrl) {
    state.activeMicMode = null;
    els.notesMicBtn.classList.remove('listening');
    els.notesMicLabel.textContent = 'Dictate';
    els.notesListeningHint.hidden = true;
  }
}

async function handleEntrySubmit(event) {
  event.preventDefault();

  const name = els.itemNameInput.value.trim();
  if (!name) {
    els.itemNameInput.focus();
    showToast('Please enter an item name.');
    return;
  }

  const existing = state.editingId ? state.entries.find((e) => e.id === state.editingId) : null;
  const createdAt = dateInputToTimestamp(els.itemDateInput.value, existing?.createdAt);

  try {
    await saveEntry({
      id: state.editingId || undefined,
      name,
      store: els.storeInput.value.trim(),
      category: state.formCategory,
      verdict: state.formVerdict,
      notes: els.notesInput.value.trim(),
      photo: state.formPhoto,
      createdAt
    });

    stopListening();
    els.entryDialog.close();
    await refreshEntries();
    showToast(state.editingId ? 'Item updated!' : 'Saved to Aida!');
  } catch (err) {
    showToast(err?.message || 'Failed to save item.');
  }
}

/* ==========================================================================
   Item Detail & Delete Flow
   ========================================================================== */

function openDetailModal(id) {
  const entry = state.entries.find((e) => e.id === id);
  if (!entry) return;

  state.currentDetailId = id;
  els.detailTitle.textContent = entry.name;

  if (entry.photo) {
    els.detailPhotoImg.src = entry.photo;
    els.detailPhotoImg.alt = entry.name;
    els.detailPhotoWrap.hidden = false;
  } else {
    els.detailPhotoImg.removeAttribute('src');
    els.detailPhotoWrap.hidden = true;
  }

  const verdictInfo = VERDICT_META[entry.verdict] || VERDICT_META.good;
  els.detailVerdictBadge.className = `verdict-badge ${entry.verdict}`;
  els.detailVerdictBadge.textContent = `${verdictInfo.emoji} ${verdictInfo.label}`;
  els.detailCategoryTag.textContent = entry.category;

  if (entry.store) {
    els.detailStore.textContent = `📍 ${entry.store}`;
    els.detailStore.hidden = false;
  } else {
    els.detailStore.hidden = true;
  }

  els.detailDate.textContent = `Saved ${formatDate(entry.createdAt)}`;
  els.detailNotes.textContent = entry.notes || 'No notes added.';
  els.detailSpeakBtn.hidden = !isSpeechSynthesisSupported();

  els.detailDialog.showModal();
}

function openDeleteConfirm() {
  const entry = state.entries.find((e) => e.id === state.currentDetailId);
  if (!entry) return;
  els.deleteDialogTitle.textContent = `Delete “${entry.name}”?`;
  els.deleteDialog.returnValue = '';
  els.deleteDialog.showModal();
}

/* ==========================================================================
   Settings, Backup Export & Restore Import
   ========================================================================== */

function openSettingsModal() {
  syncThemeUI();
  const bytes = estimateEntriesSizeBytes(state.entries);
  els.storageStats.textContent = `${state.entries.length} ${state.entries.length === 1 ? 'item' : 'items'} · ${formatBytes(bytes)}`;
  els.settingsDialog.showModal();
}

function handleExportBackup() {
  const payload = {
    app: 'Aida',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries: state.entries
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const dateStamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.download = `aida-backup-${dateStamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Exported ${state.entries.length} items.`);
}

async function handleImportBackup(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const modeInput = document.querySelector('input[name="importMode"]:checked');
  const mode = modeInput?.value === 'replace' ? 'replace' : 'merge';

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : parsed?.entries;

    if (!Array.isArray(list)) {
      throw new Error('Invalid backup format. Expected an Aida JSON backup file.');
    }

    const { imported, skipped } = await importEntries(list, mode);
    await refreshEntries();

    const bytes = estimateEntriesSizeBytes(state.entries);
    els.storageStats.textContent = `${state.entries.length} ${state.entries.length === 1 ? 'item' : 'items'} · ${formatBytes(bytes)}`;

    const skippedNote = skipped > 0 ? ` (${skipped} skipped)` : '';
    showToast(`Imported ${imported} items${skippedNote}.`);
  } catch (err) {
    showToast(err?.message || 'Failed to import backup file.');
  } finally {
    event.target.value = '';
  }
}

/* ==========================================================================
   Dialog Light-Dismiss Fallback (for browsers without closedby="any")
   ========================================================================== */

function setupDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  const isOutside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dialog)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  }
}

/* ==========================================================================
   Data Loading & Event Wiring
   ========================================================================== */

async function refreshEntries() {
  state.entries = await getAllEntries();
  renderRecords();
}

function wireEvents() {
  // Language toggles (header + entry modal)
  for (const btn of els.langButtons) {
    btn.addEventListener('click', () => setLanguage(btn.dataset.lang));
  }

  // Settings language toggle
  els.settingsLangControl.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (btn?.dataset.lang) setLanguage(btn.dataset.lang);
  });

  // TTS mute/unmute
  els.ttsToggleBtn.addEventListener('click', () => setTtsMuted(!state.ttsMuted));
  els.settingsTtsCheck.addEventListener('change', () => setTtsMuted(!els.settingsTtsCheck.checked));

  // Theme selector & cross-tab / system sync
  els.themeControl.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (btn?.dataset.theme) applyTheme(btn.dataset.theme);
  });
  darkMediaQuery.addEventListener('change', () => syncThemeUI());
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEYS.colorScheme) {
      applyTheme(getStoredTheme(), { persist: false });
    }
  });

  // Ask Aida search bar
  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value;
    if (!state.searchQuery.trim()) {
      els.askResultCard.hidden = true;
    }
    renderRecords();
  });

  els.askForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runAskQuery(els.searchInput.value, { speakAnswer: true });
    els.searchInput.blur();
  });

  els.clearSearchBtn.addEventListener('click', () => {
    state.searchQuery = '';
    els.searchInput.value = '';
    els.askResultCard.hidden = true;
    stopSpeaking();
    renderRecords();
    els.searchInput.focus();
  });

  els.askMicBtn.addEventListener('click', toggleAskMic);
  els.stopAskMicBtn.addEventListener('click', () => stopListening());

  els.replayAskBtn.addEventListener('click', () => {
    if (state.lastAskSpeech) {
      speak(state.lastAskSpeech, {
        lang: state.lang,
        muted: false,
        onUnavailable: (msg) => showToast(msg)
      });
    }
  });

  els.dismissAskBtn.addEventListener('click', () => {
    els.askResultCard.hidden = true;
    stopSpeaking();
  });

  // Filter chips
  els.verdictFilters.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    state.selectedVerdict = btn.dataset.verdict;
    for (const c of els.verdictFilters.querySelectorAll('.chip')) {
      c.classList.toggle('active', c === btn);
    }
    renderRecords();
  });

  els.categoryFilters.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    state.selectedCategory = btn.dataset.category;
    for (const c of els.categoryFilters.querySelectorAll('.chip')) {
      c.classList.toggle('active', c === btn);
    }
    renderRecords();
  });

  els.emptyResetBtn.addEventListener('click', () => {
    state.searchQuery = '';
    els.searchInput.value = '';
    els.askResultCard.hidden = true;
    resetFilterChips();
    renderRecords();
  });

  // Quick Add FAB & Entry Modal
  els.fabAddBtn.addEventListener('click', () => openEntryModal(null));
  els.closeEntryDialogBtn.addEventListener('click', () => els.entryDialog.close());
  els.cancelEntryBtn.addEventListener('click', () => els.entryDialog.close());
  els.entryDialog.addEventListener('close', () => {
    if (state.activeMicMode === 'notes') stopListening();
  });

  els.cameraInput.addEventListener('change', handlePhotoSelected);
  els.galleryInput.addEventListener('change', handlePhotoSelected);
  els.removePhotoBtn.addEventListener('click', () => {
    state.formPhoto = null;
    els.photoStatusText.hidden = true;
    updatePhotoPreviewUI();
  });

  els.entryCategoryGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    state.formCategory = btn.dataset.value;
    updateEntryCategoryUI();
  });

  els.entryVerdictGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.verdict-btn');
    if (!btn) return;
    state.formVerdict = btn.dataset.value;
    updateEntryVerdictUI();
  });

  els.notesMicBtn.addEventListener('click', toggleNotesMic);
  els.entryForm.addEventListener('submit', handleEntrySubmit);

  // Detail Modal
  els.closeDetailBtn.addEventListener('click', () => els.detailDialog.close());
  els.detailDialog.addEventListener('close', () => stopSpeaking());

  els.detailSpeakBtn.addEventListener('click', () => {
    const entry = state.entries.find((e) => e.id === state.currentDetailId);
    if (!entry) return;
    const text = formatAskResponse([entry], entry.name, state.lang);
    speak(text, {
      lang: state.lang,
      muted: false,
      onUnavailable: (msg) => showToast(msg)
    });
  });

  els.detailEditBtn.addEventListener('click', () => {
    const entry = state.entries.find((e) => e.id === state.currentDetailId);
    if (!entry) return;
    els.detailDialog.close();
    openEntryModal(entry);
  });

  els.detailDeleteBtn.addEventListener('click', openDeleteConfirm);

  // Delete Confirm Modal
  els.deleteDialog.addEventListener('close', async () => {
    const choice = els.deleteDialog.returnValue;
    els.deleteDialog.returnValue = '';

    if (choice === 'delete' && state.currentDetailId) {
      const idToDelete = state.currentDetailId;
      state.currentDetailId = null;
      els.detailDialog.close();
      try {
        await deleteEntry(idToDelete);
        await refreshEntries();
        showToast('Item deleted.');
      } catch {
        showToast('Failed to delete item.');
      }
    }
  });

  // Settings Modal
  els.openSettingsBtn.addEventListener('click', openSettingsModal);
  els.closeSettingsBtn.addEventListener('click', () => els.settingsDialog.close());
  els.exportBackupBtn.addEventListener('click', handleExportBackup);
  els.importBackupInput.addEventListener('change', handleImportBackup);

  // Online / Offline listeners
  window.addEventListener('online', updateEnvironmentHints);
  window.addEventListener('offline', updateEnvironmentHints);

  // Warm up SpeechSynthesis voices on Android Chrome
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.getVoices();
  }
}

async function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch {
      // Service worker registration may fail on file:// or restricted origins
    }
  }
}

async function init() {
  setupDialogLightDismissFallback();
  applyTheme(getStoredTheme(), { persist: false });
  setLanguage(state.lang);
  setTtsMuted(state.ttsMuted);
  updateEnvironmentHints();
  wireEvents();

  try {
    await refreshEntries();
  } catch {
    showToast('Could not load local database.');
  }

  registerServiceWorker();
}

init();
