(() => {
  'use strict';

  const STORAGE_KEY = 'remina.spaced-revision.v1';
  const LAST_SUBJECT_KEY = 'remina.last-subject.v1';
  const THEME_KEY = 'remina.theme.v1';
  const NAME_KEY = 'remina.name.v1';
  const NAME_ASKED_KEY = 'remina.name-asked.v1';
  const PACE_KEY = 'remina.daily-pace.v1';
  const CAP_KEY = 'remina.daily-cap.v1';
  const BANNER_KEY = 'remina.banner-shown.v1';
  const REMINDERS_KEY = 'remina.reminders.v1';
  const NOTIFIED_KEY = 'remina.notified.v1';
  const RECOVERY_KEY = 'remina-recovery';
  const SCHEMA_VERSION = 2;
  // Single source of truth for the review rhythm: 3 · 7 · 15 · 30, then every 30 days.
  const SCHEDULE = { fixed: [3, 7, 15, 30], repeatEvery: 30 };
  const DAY_MS = 86400000;
  const $ = (selector, root = document) => root.querySelector(selector);
  const svg = (name, extraClass = '') => `<svg class="icon ${extraClass}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const plural = (number, word, pluralWord = `${word}s`) => `${number} ${number === 1 ? word : pluralWord}`;
  const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const addDays = (date, days) => { const result = startOfDay(date); result.setDate(result.getDate() + days); return result; };
  const dayDifference = (a, b) => Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / DAY_MS);
  const keyOf = (date) => `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  function parseKey(key) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return keyOf(date) === key ? date : null;
  }
  const monthFormat = new Intl.DateTimeFormat('en', { month:'long', year:'numeric' });
  const shortFormat = new Intl.DateTimeFormat('en', { month:'short', day:'numeric' });
  const fullFormat = new Intl.DateTimeFormat('en', { weekday:'long', month:'long', day:'numeric' });
  const monthShortFormat = new Intl.DateTimeFormat('en', { month:'short' });
  function formatShort(date, includeYear = false) {
    return shortFormat.format(date) + (includeYear ? `, ${date.getFullYear()}` : '');
  }
  function relativeDate(date) {
    const diff = dayDifference(date, today);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff === -1) return 'Yesterday';
    return formatShort(date, date.getFullYear() !== today.getFullYear());
  }
  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return `entry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  const palettes = [
    { bg:'#e6f2e7', ink:'#698d70', dot:'#90bc94' },
    { bg:'#f0ebf9', ink:'#8977a8', dot:'#b09dcc' },
    { bg:'#fbf1d9', ink:'#a38b5c', dot:'#d9bb78' },
    { bg:'#faeae1', ink:'#ad806d', dot:'#dba98e' },
    { bg:'#e6f1f3', ink:'#6c9094', dot:'#9dc2c3' },
    { bg:'#edf1e1', ink:'#879366', dot:'#b7c88c' }
  ];
  const palettesDark = [
    { bg:'#2b3a30', ink:'#c4ddc7', dot:'#95bc99' },
    { bg:'#342c47', ink:'#d5c7ee', dot:'#ab98d0' },
    { bg:'#3b3222', ink:'#e7d7ab', dot:'#d4b57e' },
    { bg:'#3e2f2b', ink:'#e4cbba', dot:'#d5a98e' },
    { bg:'#26373b', ink:'#c2dde0', dot:'#96bbc0' },
    { bg:'#33372c', ink:'#d3ddc1', dot:'#a9b98f' }
  ];
  function paletteFor(subject) {
    const text = (subject || 'General').toLowerCase().trim();
    let index;
    if (/bio|life|nature/.test(text)) index = 0;
    else if (/math|algebra|geometry|language|french/.test(text)) index = 1;
    else if (/histor|literature|english/.test(text)) index = 2;
    else if (/chem|physics|science/.test(text)) index = 3;
    else if (/econom|computer|tech|coding/.test(text)) index = 4;
    else if (/geograph|environment/.test(text)) index = 5;
    else {
      let hash = 0;
      for (const char of text) hash = ((hash * 31) + char.charCodeAt(0)) >>> 0;
      index = hash % 6;
    }
    const set = currentTheme === 'obsidian' ? palettesDark : palettes;
    return set[index];
  }
  function tone(subject) {
    const color = paletteFor(subject);
    return `--tone-bg:${color.bg};--tone-ink:${color.ink};--tone-dot:${color.dot}`;
  }

  let today = startOfDay(new Date());
  let currentTheme = 'editorial';
  let themeAsked = false;
  let quickSubjectDefault = '';
  let nameAsked = false;
  let userName = '';
  let dailyPace = '';
  try { userName = (localStorage.getItem(NAME_KEY) || '').trim().slice(0,32); dailyPace = localStorage.getItem(PACE_KEY) || ''; } catch (_) { /* Keep the session working. */ }
  let storageUsable = true;
  try {
    const testKey = '__remina_storage_test__';
    localStorage.setItem(testKey, '1');
    localStorage.removeItem(testKey);
  } catch (_) { storageUsable = false; }

  function reviewKey(entryId, offset) { return `${entryId}::${offset}`; }
  // Is `offset` a scheduled review day (3, 7, 15, 30, 60, …)?
  function isReviewOffset(offset) {
    if (!Number.isInteger(offset)) return false;
    if (SCHEDULE.fixed.includes(offset)) return true;
    return offset >= SCHEDULE.repeatEvery && offset % SCHEDULE.repeatEvery === 0;
  }
  // Every scheduled offset n with startOffset <= n <= endOffset.
  function offsetsBetween(startOffset, endOffset) {
    const out = [];
    if (!Number.isFinite(startOffset) || !Number.isFinite(endOffset) || endOffset < SCHEDULE.fixed[0]) return out;
    for (const n of SCHEDULE.fixed) {
      if (n >= SCHEDULE.repeatEvery && n % SCHEDULE.repeatEvery === 0) continue; // first monthly handled below
      if (n >= startOffset && n <= endOffset) out.push(n);
    }
    const firstMonthly = Math.max(1, Math.ceil(startOffset / SCHEDULE.repeatEvery));
    const lastMonthly = Math.floor(endOffset / SCHEDULE.repeatEvery);
    for (let n = firstMonthly; n <= lastMonthly; n++) out.push(n * SCHEDULE.repeatEvery);
    return out;
  }
  // Reviews are scheduled from the anchor (re-anchored by catch-up); studyDate never changes.
  function anchorOf(entry) {
    return (entry && parseKey(entry.anchorDate)) || (entry && parseKey(entry.studyDate)) || null;
  }
  function extraReviewKey(entryId, dateKey) { return `${entryId}::extra:${dateKey}`; }
  function eventKey(event) {
    return event.extra ? extraReviewKey(event.entry.id, keyOf(event.scheduled || event.date)) : reviewKey(event.entry.id, event.offset);
  }
  // Completion values may be 'YYYY-MM-DD', { date, rating }, or legacy `true`.
  function completionDate(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    if (value && typeof value === 'object' && typeof value.date === 'string') return value.date;
    return '';
  }
  function createExample(referenceDate) {
    return {
      version: SCHEMA_VERSION,
      entries: [{
        id: makeId(),
        topic: 'Example',
        subject: 'General',
        studyDate: keyOf(referenceDate),
        notes: 'Your starter entry — log your own topics above and delete this whenever you like.',
        sample: false,
        updatedAt: keyOf(referenceDate)
      }],
      completed: {}
    };
  }
  let pendingRecoveryToast = false;
  function normalizeEntries(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
      if (!item || typeof item.id !== 'string' || typeof item.topic !== 'string' || !parseKey(item.studyDate)) continue;
      const entry = {
        id: item.id,
        topic: item.topic,
        subject: typeof item.subject === 'string' ? item.subject : 'General',
        studyDate: item.studyDate,
        notes: typeof item.notes === 'string' ? item.notes : '',
        sample: Boolean(item.sample),
        updatedAt: typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : item.studyDate
      };
      if (parseKey(item.anchorDate)) entry.anchorDate = item.anchorDate;
      if (parseKey(item.retired)) entry.retired = item.retired;
      if (Array.isArray(item.extraReviews)) {
        const extras = item.extraReviews.filter(date => typeof date === 'string' && parseKey(date));
        if (extras.length) entry.extraReviews = extras;
      }
      if (typeof item.link === 'string' && /^https?:\/\/\S+$/i.test(item.link)) entry.link = item.link;
      out.push(entry);
    }
    return out;
  }
  // Upgrades saved data step by step. Data without `version` is version 1.
  function migrate(saved) {
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.entries) || !saved.completed || typeof saved.completed !== 'object') return null;
    const rawVersion = Number(saved.version);
    const version = Number.isFinite(rawVersion) && rawVersion >= 1 ? Math.floor(rawVersion) : 1;
    if (version > SCHEMA_VERSION) {
      // Never mangle data written by a newer release; keep it as-is.
      const passthrough = {
        version,
        entries: saved.entries.filter(entry => entry && typeof entry.id === 'string' && typeof entry.topic === 'string' && parseKey(entry.studyDate)),
        completed: saved.completed
      };
      if (saved.deferred && typeof saved.deferred === 'object') passthrough.deferred = saved.deferred;
      return passthrough;
    }
    const result = { version, entries: normalizeEntries(saved.entries), completed: { ...saved.completed } };
    if (saved.deferred && typeof saved.deferred === 'object') {
      const deferred = {};
      for (const [key, value] of Object.entries(saved.deferred)) {
        if (typeof value === 'string' && parseKey(value)) deferred[key] = value;
      }
      if (Object.keys(deferred).length) result.deferred = deferred;
    }
    if (result.version < 2) {
      // v1 → v2: completions become the scheduled date of that review (best guess).
      const byId = new Map(result.entries.map(entry => [entry.id, entry]));
      for (const [key, value] of Object.entries(result.completed)) {
        if (value !== true) continue;
        const sep = key.lastIndexOf('::');
        const entry = sep > 0 ? byId.get(key.slice(0, sep)) : null;
        const offset = sep > 0 ? Number(key.slice(sep + 2)) : NaN;
        const studied = entry ? parseKey(entry.studyDate) : null;
        if (studied && Number.isFinite(offset)) result.completed[key] = keyOf(addDays(studied, offset));
        // Otherwise keep the truthy value — everything that reads `completed` treats any truthy value as done.
      }
      result.version = 2;
    }
    return result;
  }
  // Keeps a timestamped copy of unreadable data before we fall back to the example entry.
  function keepRecoveryCopy(raw) {
    if (!storageUsable || !raw) return false;
    try {
      const text = String(raw);
      if (!text.trim()) return false; // Never overwrite a recovery copy with an empty one.
      localStorage.setItem(RECOVERY_KEY, JSON.stringify({ savedAt: new Date().toISOString(), raw: text }));
      return true;
    } catch (_) { return false; }
  }
  function loadData() {
    if (!storageUsable) return createExample(today);
    let raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (_) { raw = null; }
    if (!raw) return createExample(today);
    let saved = null;
    try { saved = JSON.parse(raw); } catch (_) { saved = null; }
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.entries) || !saved.completed || typeof saved.completed !== 'object') {
      keepRecoveryCopy(raw);
      pendingRecoveryToast = true;
      return createExample(today);
    }
    const migrated = migrate(saved);
    if (!migrated) {
      keepRecoveryCopy(raw);
      pendingRecoveryToast = true;
      return createExample(today);
    }
    const dropped = saved.entries.length - migrated.entries.length;
    if (dropped > 0) keepRecoveryCopy(raw);
    const originalVersion = Number.isFinite(Number(saved.version)) ? Number(saved.version) : 1;
    if (migrated.version !== originalVersion || dropped > 0) {
      // Save the migrated result back so the upgrade only happens once.
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated)); } catch (_) { /* saveData will surface storage problems. */ }
    }
    return migrated;
  }
  let data = loadData();
  function saveData() {
    if (!storageUsable) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
    catch (_) {
      storageUsable = false;
      updateStorageLabel();
      toast('Storage is unavailable. Changes will last for this session only.');
    }
  }
  function subjectOptions() {
    const options = [];
    const seen = new Set();
    const push = (value) => {
      const trimmed = String(value || '').trim();
      if (trimmed && trimmed.toLowerCase() !== 'general' && !seen.has(trimmed.toLowerCase())) {
        seen.add(trimmed.toLowerCase());
        options.push(trimmed);
      }
    };
    for (const entry of data.entries) push(entry.subject);
    return options;
  }
  function storedLastSubject() {
    try { return localStorage.getItem(LAST_SUBJECT_KEY) || ''; } catch (_) { return ''; }
  }
  function refreshQuickSubjects() {
    const input = $('#quickSubject');
    if (!input) return;
    const options = subjectOptions();
    const list = $('#quickSubjectList');
    if (list) list.innerHTML = ['General'].concat(options).map(subject => `<option value="${escapeHTML(subject)}">`).join('');
    const remembered = storedLastSubject();
    const preferred = options.includes(remembered) ? remembered : '';
    if (document.activeElement !== input && (input.value === '' || input.value === quickSubjectDefault)) input.value = preferred;
    quickSubjectDefault = preferred;
  }

  const themeOptions = [
    { id:'editorial', name:'Modern Editorial', tag:'Daytime focus & calm planning', desc:'Serif headers + warm off-white paper tones' },
    { id:'frost', name:'Frosted Glass', tag:'Sleek, modern app feel', desc:'Blurred translucent cards + soft shadows' },
    { id:'obsidian', name:'Obsidian & Champagne', tag:'Evening use & luxury dark mode', desc:'Matte dark greys + warm gold accents' }
  ];
  function themePreview(themeId) {
    if (themeId === 'editorial') return `<svg viewBox="0 0 80 56"><rect x="2" y="2" width="76" height="52" rx="7" fill="#fdfcf4" stroke="#e6dfcd"/><text x="11" y="35" font-family="Georgia,'Times New Roman',serif" font-size="19" fill="#6a7a68">Aa</text><circle cx="64" cy="34" r="5" fill="#b9a86a"/></svg>`;
    if (themeId === 'frost') return `<svg viewBox="0 0 80 56"><rect x="2" y="2" width="76" height="52" rx="7" fill="#e9eef3"/><rect x="10" y="10" width="26" height="20" rx="6" fill="#ffffff" opacity=".72"/><rect x="38" y="13" width="26" height="20" rx="6" fill="#ffffff" opacity=".55"/><rect x="20" y="34" width="38" height="14" rx="6" fill="#ffffff" opacity=".66"/></svg>`;
    return `<svg viewBox="0 0 80 56"><rect x="2" y="2" width="76" height="52" rx="7" fill="#1e1e22" stroke="#36363e"/><circle cx="63" cy="28" r="6" fill="#c9a24b"/><path d="M32 30c2-8 6-12 14-14-8 2-12 6-14 14Z" fill="#d8c48f"/></svg>`;
  }
  function storedThemeChoice() {
    try { return localStorage.getItem(THEME_KEY); } catch (_) { return null; }
  }
  const THEME_COLORS = { editorial:'#f9f7f2', frost:'#eef3ee', obsidian:'#131316' };
  function setThemeColorMeta(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[theme] || '#f9f7f2');
  }
  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.dataset.theme = theme;
    setThemeColorMeta(theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch (_) { /* Session-only storage. */ }
  }
  function openThemePicker(firstVisit) {
    const cards = themeOptions.map(theme => `<button type="button" class="theme-card" data-action="choose-theme" data-theme="${theme.id}"><span class="theme-preview">${themePreview(theme.id)}</span><div class="theme-card-copy"><strong>${theme.name}</strong><span>${theme.tag}</span><p>${theme.desc}</p></div></button>`).join('');
    showDialog(`<div class="dialog theme-dialog" role="dialog" aria-modal="true" aria-labelledby="themeDialogTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('sparkle')} WELCOME TO REMINA</div><h2 id="themeDialogTitle">${firstVisit ? 'Make it <em>yours.</em>' : 'Choose your <em>theme.</em>'}</h2><p class="dialog-intro">${firstVisit ? 'Pick the space that feels like you. You can change it anytime from the theme button up top.' : 'Switch between daytime calm, glassy modern, or evening luxury whenever you like.'}</p><div class="theme-cards">${cards}</div><div class="dialog-actions"><button class="secondary-button" data-action="choose-theme" data-theme="editorial">Keep it simple</button></div></div>`);
  }
  function maybeAskName() {
    let askedBefore = false;
    try { askedBefore = localStorage.getItem(NAME_ASKED_KEY) === '1'; } catch (_) { /* Session-only storage. */ }
    if (!userName && !nameAsked && !askedBefore) openNameDialog(true);
  }

  function greetingFor(date = new Date()) {
    const hour = date.getHours();
    // Return a greeting STEM; the caller appends ", <name>."
    if (hour >= 5 && hour < 9)   return 'Good morning, sunshine';
    if (hour >= 9 && hour < 12)  return 'Good morning';
    if (hour >= 12 && hour < 15) return 'Good afternoon';
    if (hour >= 15 && hour < 17) return 'Hope the afternoon is going well';
    if (hour >= 17 && hour < 19) return 'Good evening';
    if (hour >= 19 && hour < 22) return 'Evening wind-down';
    if (hour >= 22 || hour < 2)  return 'Still up';
    return 'Burning the midnight oil';
  }
  function greetingEmoji(date = new Date()) {
    const hour = date.getHours();
    if (hour >= 5 && hour < 12) return '☀️';
    if (hour >= 12 && hour < 17) return '🌥️';
    if (hour >= 17 && hour < 22) return '🌙';
    return '✨️';
  }
  function dailyQuestionFor(date = new Date()) {
    const hour = date.getHours();
    if (hour >= 5 && hour < 12) return 'What are we doing today?';
    if (hour >= 12 && hour < 17) return 'What’s on the cards this afternoon?';
    if (hour >= 17 && hour < 22) return 'What are we wrapping up tonight?';
    return 'Sneaking in a late session? What’s the plan?';
  }
  function paceForToday() {
    return dailyPace === `${keyOf(today)}:no` ? 'no' : dailyPace === `${keyOf(today)}:yes` ? 'yes' : '';
  }
  function updateGreeting() {
    const displayName = userName || 'friend';
    const letter = userName ? Array.from(userName)[0].toLocaleUpperCase() : 'Y';
    if (state.view === 'calendar') {
      const greet = greetingFor();
      const emoji = greetingEmoji();
      // If name isn't set yet, nudge softly instead of "friend".
      const title = userName
        ? `${escapeHTML(greet)}, <em>${escapeHTML(displayName)}</em> ${emoji}`
        : `${escapeHTML(greet)} ${emoji} <span style="opacity:.75;font-weight:500">— <button type="button" class="text-link" data-action="edit-name" style="font:inherit;border:0;padding:0;background:none;cursor:pointer">what should I call you?</button></span>`;
      $('#pageTitle').innerHTML = title;
      $('#pageSubtitle').textContent = `Log in a second. Review in the morning. I’m with you the whole way.`;
    }
    $('#profileName').textContent = userName || 'Your space';
    $('#profileAvatar').textContent = letter;
    $('#topAvatar').textContent = letter;
    $('#topAvatar').setAttribute('aria-label', userName ? `Edit your name, ${userName}` : 'Add your name');
    const pace = paceForToday();
    if (pace === 'no') {
      $('#dailyQuestion').textContent = 'Taking it easy today? Your plan will be right here when you’re ready.';
    } else if (pace === 'yes') {
      const hour = new Date().getHours();
      $('#dailyQuestion').textContent = hour < 12
        ? 'Let’s make something stick today — I’m with you.'
        : hour < 19 ? 'Love the energy. Let’s get to it.' : 'Night owl mode — let’s do this.';
    } else {
      $('#dailyQuestion').textContent = dailyQuestionFor();
    }
    $('#dailyYes').innerHTML = pace === 'no' ? `Changed my mind — let’s go ${svg('arrow-right')}` : `Yes, let’s study ${svg('arrow-right')}`;
    $('#dailyNo').textContent = 'Not today';
    $('#dailyYes').classList.toggle('is-selected', pace === 'yes');
    $('#dailyNo').classList.toggle('is-selected', pace === 'no');
    $('#dailyNo').setAttribute('aria-pressed', String(pace === 'no'));
    $('#dailyYes').setAttribute('aria-pressed', String(pace === 'yes'));
  }
  function openNameDialog(firstVisit = false) {
    nameAsked = true;
    if (firstVisit) { try { localStorage.setItem(NAME_ASKED_KEY, '1'); } catch (_) { /* Session-only storage. */ } }
    showDialog(`<div class="dialog name-dialog" role="dialog" aria-modal="true" aria-labelledby="nameDialogTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('sparkle')} ${firstVisit ? 'ONE LAST THING' : 'YOUR STUDY SPACE'}</div><h2 id="nameDialogTitle">${firstVisit ? 'What should we <em>call you?</em>' : 'Make it <em>personal.</em>'}</h2><p class="dialog-intro">${firstVisit ? 'A little hello feels better with your name. Just your first name is perfect.' : 'Update the name on your workspace anytime.'}</p><form id="nameForm" class="name-form"><div class="form-field"><label for="nameInput">Your name</label><input class="form-input" id="nameInput" name="name" type="text" maxlength="32" autocomplete="given-name" placeholder="e.g. Keshav" value="${escapeHTML(userName)}" required></div><div class="dialog-actions"><button type="button" class="secondary-button" data-action="close-dialog">${firstVisit ? 'Maybe later' : 'Cancel'}</button><button class="primary-button" type="submit">${firstVisit ? 'Let’s get started' : 'Save name'} ${svg('arrow-right')}</button></div></form></div>`, '#nameInput');
  }

  // ---- Settings: backup / restore / recovery (Patch 1.1.3) ----
  let pendingImport = null;
  function downloadFile(filename, text) {
    try {
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch (_) { return false; }
  }
  function storedRecovery() {
    try { return localStorage.getItem(RECOVERY_KEY) || ''; } catch (_) { return ''; }
  }
  function buildBackup() {
    return {
      app: 'remina',
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      data: { version: data.version || SCHEMA_VERSION, entries: data.entries, completed: data.completed, ...(data.deferred ? { deferred: data.deferred } : {}) },
      name: userName,
      theme: currentTheme,
      lastSubject: storedLastSubject()
    };
  }
  function exportBackup() {
    const filename = `remina-backup-${keyOf(today)}.json`;
    if (downloadFile(filename, JSON.stringify(buildBackup(), null, 2))) {
      toast(`Backup downloaded — ${plural(data.entries.length, 'entry', 'entries')} saved to ${filename}.`);
    } else {
      toast('Couldn’t start the download. Please try again.');
    }
  }
  function downloadRecovery() {
    const raw = storedRecovery();
    if (!raw) { toast('No recovery copy found.'); return; }
    let payload = raw;
    let stamp = keyOf(today);
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.raw === 'string') {
        payload = parsed.raw;
        if (parsed.savedAt) stamp = String(parsed.savedAt).slice(0, 10);
      }
    } catch (_) { /* Download the raw text as-is. */ }
    const filename = `remina-recovery-${stamp}.json`;
    if (downloadFile(filename, payload)) toast(`Recovery copy downloaded as ${filename}.`);
    else toast('Couldn’t start the download. Please try again.');
  }
  function openSettings() {
    const hasRecovery = Boolean(storedRecovery());
    showDialog(`<div class="dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settingsTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('sparkle')} SETTINGS</div><h2 id="settingsTitle">Your space, <em>your data.</em></h2><p class="dialog-intro">Everything stays on this device. Keep it safe with a backup.</p>
      <div class="settings-section"><div class="tiny-label">YOUR NAME</div><div class="settings-row"><div><strong>${escapeHTML(userName || 'Not set yet')}</strong><span>Used in your greetings</span></div><button type="button" class="secondary-button" data-action="edit-name">Edit</button></div></div>
      <div class="settings-section"><div class="tiny-label">BACKUP &amp; RESTORE</div><div class="settings-actions"><button type="button" class="primary-button" data-action="export-backup">${svg('download')} Download backup</button><button type="button" class="secondary-button" data-action="import-backup">${svg('upload')} Import backup</button>${hasRecovery ? `<button type="button" class="secondary-button" data-action="download-recovery">${svg('refresh')} Download recovery copy</button>` : ''}</div><p class="form-hint">A backup holds your entries, reviews, name, and theme. Importing asks whether to replace or merge.</p></div>
      <div class="settings-section"><div class="tiny-label">SUBJECTS</div><div class="settings-row"><div><strong>${plural(subjectOptions().length, 'subject')}</strong><span>Rename typos or merge duplicates</span></div><button type="button" class="secondary-button" data-action="subjects">Manage</button></div></div>
      <div class="settings-section"><div class="tiny-label">LIGHT DAY</div><div class="settings-row"><div><strong>Daily review cap</strong><span>Reviews beyond the cap roll to the next day</span></div><div class="cap-control"><input class="form-input cap-input" id="dailyCapInput" type="number" min="1" max="99" inputmode="numeric" placeholder="Off" value="${dailyCap() === Infinity ? '' : dailyCap()}" aria-label="Maximum reviews per day"><span>per day</span></div></div></div>
      <div class="settings-section"><div class="tiny-label">REMINDERS</div><div class="settings-row"><div><strong>Daily reminder</strong><span>${!remindersSupported() ? 'Not supported in this browser' : remindersOn() ? 'On — one nudge a day' : 'Off — nudge me when reviews are due'}</span></div><button type="button" class="${remindersOn() ? 'secondary-button' : 'primary-button'}" data-action="toggle-reminders" aria-pressed="${remindersOn()}" ${remindersSupported() ? '' : 'disabled'}>${remindersOn() ? 'Turn off' : 'Remind me daily'}</button></div><p class="form-hint">Honest note: these nudges only fire while Remina is open in a tab, and iOS Safari often keeps them silent even after adding Remina to your Home Screen. Dependable scheduled alerts belong in the Android app’s native layer.</p></div>
    </div>`);
  }
  function entriesWithSubject(name) {
    const needle = String(name || '').trim().toLowerCase();
    return data.entries.filter(entry => String(entry.subject || 'General').trim().toLowerCase() === needle);
  }
  function retargetSubject(fromName, toName) {
    for (const entry of entriesWithSubject(fromName)) entry.subject = toName;
    if (storedLastSubject().toLowerCase() === String(fromName).trim().toLowerCase()) {
      try { localStorage.setItem(LAST_SUBJECT_KEY, toName); } catch (_) { /* Session-only storage. */ }
    }
    saveData();
    renderAll();
  }
  function openSubjectsDialog() {
    const subjects = subjectOptions();
    const rows = subjects.map(name => {
      const count = entriesWithSubject(name).length;
      return `<div class="subject-row"><button type="button" class="subject-row-name" data-action="subject-detail" data-subject="${escapeHTML(name)}">${escapeHTML(name)} <span>${plural(count, 'topic')}</span> ${svg('arrow-right')}</button><div class="subject-row-actions"><button type="button" class="secondary-button" data-action="subject-rename" data-subject="${escapeHTML(name)}">Rename</button><button type="button" class="secondary-button" data-action="subject-merge" data-subject="${escapeHTML(name)}">Merge</button></div></div>`;
    }).join('');
    const content = subjects.length ? rows : `<div class="list-empty"><div class="empty-day-icon">${svg('layers')}</div><h3>No subjects yet</h3><p>Add a subject to any study entry and it will show up here.</p></div>`;
    showDialog(`<div class="dialog subjects-dialog" role="dialog" aria-modal="true" aria-labelledby="subjectsTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('layers')} SUBJECTS</div><h2 id="subjectsTitle">Keep names <em>tidy.</em></h2><p class="dialog-intro">Rename a typo or merge duplicates — every topic updates at once. Select a subject to see its topics.</p>${content}<div class="dialog-actions"><button type="button" class="primary-button" data-action="close-dialog">Done ${svg('check')}</button></div></div>`);
  }
  function openSubjectRenameDialog(subject) {
    showDialog(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="renameTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('edit')} RENAME SUBJECT</div><h2 id="renameTitle">Rename <em>“${escapeHTML(subject)}”.</em></h2><p class="dialog-intro">Every topic using this subject moves to the new name.</p><form id="subjectRenameForm" class="entry-form" data-subject="${escapeHTML(subject)}"><div class="form-field"><label for="subjectRenameInput">Subject name <span>· required</span></label><input class="form-input" id="subjectRenameInput" name="subject" type="text" maxlength="35" required value="${escapeHTML(subject)}" autocomplete="off"></div><div class="dialog-actions"><button type="button" class="secondary-button" data-action="close-dialog">Cancel</button><button type="submit" class="primary-button">Rename ${svg('arrow-right')}</button></div></form></div>`, '#subjectRenameInput');
  }
  function openSubjectMergeDialog(source) {
    const targets = subjectOptions().filter(name => name.toLowerCase() !== String(source).trim().toLowerCase());
    if (!targets.length) { toast('No other subjects to merge into yet.'); return; }
    const buttons = targets.map(name => `<button type="button" class="secondary-button merge-target" data-action="confirm-merge" data-source="${escapeHTML(source)}" data-target="${escapeHTML(name)}">${escapeHTML(name)}</button>`).join('');
    showDialog(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="mergeTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('layers')} MERGE SUBJECT</div><h2 id="mergeTitle">Merge <em>“${escapeHTML(source)}”</em></h2><p class="dialog-intro">Pick the subject to merge every “${escapeHTML(source)}” topic into. This can’t be undone, but you can rename afterwards.</p><div class="merge-targets">${buttons}</div><div class="dialog-actions"><button type="button" class="secondary-button" data-action="close-dialog">Cancel</button></div></div>`);
  }
  function openSubjectDetail(subject) {
    const entries = entriesWithSubject(subject).sort((a, b) => b.studyDate.localeCompare(a.studyDate));
    const rows = entries.map(entry => {
      const done = Object.entries(data.completed).filter(([key, value]) => key.startsWith(`${entry.id}::`) && value).length;
      const due = dayEvents(today).filter(event => event.entry.id === entry.id && !isDone(event)).length;
      const overdue = missedOffsets(entry).length;
      const chips = [
        `<span class="count-chip is-done">${done} done</span>`,
        `<span class="count-chip">${due} due</span>`,
        overdue ? `<span class="count-chip is-overdue">${overdue} overdue</span>` : ''
      ].join('');
      return `<div class="subject-topic-row"><button type="button" data-action="details" data-id="${escapeHTML(entry.id)}">${escapeHTML(entry.topic)}</button><div class="count-chips">${chips}</div></div>`;
    }).join('');
    const content = rows || `<div class="list-empty"><h3>No topics yet</h3><p>Log a study entry with this subject to see it here.</p></div>`;
    showDialog(`<div class="dialog subject-dialog" role="dialog" aria-modal="true" aria-labelledby="subjectDetailTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('book')} SUBJECT VIEW</div><h2 id="subjectDetailTitle">${escapeHTML(subject)}</h2><p class="dialog-intro">${plural(entries.length, 'topic', 'topics')} with this subject.</p>${content}<div class="dialog-actions"><button type="button" class="secondary-button" data-action="subjects">${svg('chevron-left')} All subjects</button><button type="button" class="primary-button" data-action="close-dialog">Done</button></div></div>`);
  }
  function startImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => handleBackupText(String(reader.result || ''));
      reader.onerror = () => toast('Couldn’t read that file. Please try another one.');
      reader.readAsText(file);
    });
    input.click();
  }
  function handleBackupText(text) {
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (_) { parsed = null; }
    if (!parsed || typeof parsed !== 'object') { toast('That file doesn’t look like a Remina backup.'); return; }
    let payload = parsed;
    if (typeof parsed.raw === 'string') {
      try { payload = JSON.parse(parsed.raw); } catch (_) { payload = null; }
    } else if (parsed.data && typeof parsed.data === 'object') {
      payload = parsed.data;
    }
    const migrated = migrate(payload);
    if (!migrated) { toast('That file doesn’t look like a Remina backup.'); return; }
    pendingImport = {
      migrated,
      meta: {
        name: typeof parsed.name === 'string' ? parsed.name.slice(0, 32) : '',
        theme: typeof parsed.theme === 'string' ? parsed.theme : '',
        lastSubject: typeof parsed.lastSubject === 'string' ? parsed.lastSubject : ''
      }
    };
    openImportSummary(migrated);
  }
  function openImportSummary(imported) {
    const entries = imported.entries.length;
    const completed = Object.values(imported.completed).filter(Boolean).length;
    pendingImport.counts = { entries, completed };
    showDialog(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="importTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('upload')} IMPORT BACKUP</div><h2 id="importTitle">Bring your data <em>back.</em></h2><p class="dialog-intro">${escapeHTML(`${plural(entries, 'entry', 'entries')}, ${plural(completed, 'completed review')}. Replace or merge?`)}</p><div class="dialog-actions"><button type="button" class="secondary-button" data-action="close-dialog">Cancel</button><button type="button" class="secondary-button" data-action="import-merge">Merge</button><button type="button" class="primary-button" data-action="import-replace">Replace</button></div></div>`);
  }
  function entryTime(entry) {
    const parsed = Date.parse(String(entry.updatedAt || ''));
    if (Number.isFinite(parsed)) return parsed;
    const studied = parseKey(entry.studyDate);
    return studied ? studied.getTime() : 0;
  }
  function newerCompletion(a, b) {
    const ta = Date.parse(String(a));
    const tb = Date.parse(String(b));
    if (Number.isFinite(ta) && Number.isFinite(tb)) return ta >= tb ? a : b;
    if (Number.isFinite(ta)) return a;
    if (Number.isFinite(tb)) return b;
    return a;
  }
  function mergeData(current, incoming) {
    const entries = [...current.entries];
    const indexById = new Map(entries.map((entry, index) => [entry.id, index]));
    for (const entry of incoming.entries) {
      const index = indexById.get(entry.id);
      if (index === undefined) {
        entries.push(entry);
        indexById.set(entry.id, entries.length - 1);
      } else if (entryTime(entry) > entryTime(entries[index])) {
        entries[index] = entry; // Same id: keep the newer version.
      }
    }
    const completed = { ...current.completed };
    for (const [key, value] of Object.entries(incoming.completed)) {
      if (!value) continue;
      completed[key] = completed[key] ? newerCompletion(completed[key], value) : value;
    }
    const result = { version: SCHEMA_VERSION, entries, completed };
    const deferred = { ...(current.deferred || {}), ...(incoming.deferred || {}) };
    if (Object.keys(deferred).length) result.deferred = deferred;
    return result;
  }
  function applyImport(mode) {
    if (!pendingImport) return;
    const { migrated, meta } = pendingImport;
    if (mode === 'replace') {
      data = migrated;
      if (meta.name) {
        userName = meta.name;
        try { localStorage.setItem(NAME_KEY, userName); } catch (_) { /* Session-only storage. */ }
      }
      if (meta.theme && themeOptions.some(theme => theme.id === meta.theme)) applyTheme(meta.theme);
      if (meta.lastSubject) {
        try { localStorage.setItem(LAST_SUBJECT_KEY, meta.lastSubject); } catch (_) { /* Session-only storage. */ }
      }
    } else {
      data = mergeData(data, migrated);
    }
    pendingImport = null;
    saveData();
    closeDialog();
    renderAll();
    toast(mode === 'replace' ? 'Backup restored — everything is back.' : 'Backup merged into your current data.');
  }
  const state = {
    view: 'calendar',
    selectedDate: startOfDay(today),
    displayMonth: new Date(today.getFullYear(), today.getMonth(), 1),
    studySearch: '',
    queueFilter: 'todo'
  };
  const views = { calendar: $('#calendarView'), study: $('#studyView'), queue: $('#queueView') };
  let lastFocused = null;
  let toastTimer;

  function isDone(event) { return Boolean(data.completed[eventKey(event)]); }
  function stageNumber(offset) {
    if (offset === 3) return 1;
    if (offset === 7) return 2;
    if (offset === 15) return 3;
    return Math.floor(offset / SCHEDULE.repeatEvery) + 3;
  }
  function ordinal(number) {
    const mod100 = number % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${number}th`;
    return `${number}${({1:'st',2:'nd',3:'rd'})[number % 10] || 'th'}`;
  }
  function reviewsForEntry(entry, start, end) {
    if (entry.retired) return [];
    const anchor = anchorOf(entry);
    if (!anchor) return [];
    const events = [];
    const seen = new Set();
    // Deferrals move a review's display date; completion keys stay tied to the offset.
    // 1) Scheduled inside the window — drop any that were deferred out of it.
    for (const offset of offsetsBetween(dayDifference(start, anchor), dayDifference(end, anchor))) {
      const key = reviewKey(entry.id, offset);
      const date = deferralFor(key) || addDays(anchor, offset);
      if (dayDifference(date, start) >= 0 && dayDifference(date, end) <= 0) {
        events.push({ entry, offset, date });
        seen.add(key);
      }
    }
    // 2) Scheduled outside the window but deferred into it (rolled forward).
    if (data.deferred) {
      const prefix = `${entry.id}::`;
      for (const [key, value] of Object.entries(data.deferred)) {
        if (!key.startsWith(prefix) || seen.has(key)) continue;
        const deferred = parseKey(value);
        if (!deferred || dayDifference(deferred, start) < 0 || dayDifference(deferred, end) > 0) continue;
        const offset = Number(key.slice(prefix.length));
        if (!isReviewOffset(offset)) continue;
        const scheduled = addDays(anchor, offset);
        if (dayDifference(scheduled, start) < 0 || dayDifference(scheduled, end) > 0) {
          events.push({ entry, offset, date: deferred });
          seen.add(key);
        }
      }
    }
    // 3) Extra reviews, again filtered by their effective (possibly deferred) date.
    for (const dateKey of entry.extraReviews || []) {
      const key = extraReviewKey(entry.id, dateKey);
      if (seen.has(key)) continue;
      const date = parseKey(dateKey);
      if (!date) continue;
      const effective = deferralFor(key) || date;
      if (dayDifference(effective, start) >= 0 && dayDifference(effective, end) <= 0) {
        events.push({ entry, offset: null, extra: true, scheduled: date, date: effective });
      }
    }
    return events;
  }
  function reviewsBetween(start, end) {
    return data.entries.flatMap(entry => reviewsForEntry(entry, start, end))
      .sort((a,b) => dayDifference(a.date, b.date) || data.entries.indexOf(a.entry) - data.entries.indexOf(b.entry) || (a.offset ?? 999) - (b.offset ?? 999));
  }
  function nextReview(entry, from = today) {
    if (entry.retired) return null;
    const anchor = anchorOf(entry);
    if (!anchor) return null;
    const fromOffset = Math.max(0, dayDifference(from, anchor));
    let result = null;
    for (const offset of SCHEDULE.fixed.filter(n => n < SCHEDULE.repeatEvery)) {
      if (offset >= fromOffset && !data.completed[reviewKey(entry.id, offset)]) {
        result = { entry, offset, date: addDays(anchor, offset) };
        break;
      }
    }
    if (!result) {
      let multiple = Math.max(1, Math.ceil(fromOffset / SCHEDULE.repeatEvery));
      while (data.completed[reviewKey(entry.id, multiple * SCHEDULE.repeatEvery)]) multiple++;
      const offset = multiple * SCHEDULE.repeatEvery;
      result = { entry, offset, date: addDays(anchor, offset) };
    }
    const deferred = deferralFor(reviewKey(entry.id, result.offset));
    if (deferred) result.date = deferred;
    return result;
  }
  function dayEvents(date) {
    return reviewsBetween(date, date);
  }
  // Missed reviews: scheduled strictly before today, not checked off, not deferred forward.
  function missedOffsets(entry) {
    if (!entry || entry.retired) return [];
    const anchor = anchorOf(entry);
    if (!anchor) return [];
    const lastPastOffset = dayDifference(today, anchor) - 1;
    if (lastPastOffset < SCHEDULE.fixed[0]) return [];
    return offsetsBetween(0, lastPastOffset).filter(offset => {
      const key = reviewKey(entry.id, offset);
      if (data.completed[key]) return false;
      const deferred = deferralFor(key);
      if (deferred && dayDifference(deferred, today) >= 0) return false; // rolled forward — not overdue here
      return true;
    });
  }
  // One catch-up item per topic — missed reviews no longer pile up individually.
  function catchUpItem(entry) {
    const missed = missedOffsets(entry);
    if (!missed.length) return null;
    return { entry, missed, date: addDays(anchorOf(entry), Math.min(...missed)) };
  }
  function overdueCount() {
    let count = 0;
    for (const entry of data.entries) if (missedOffsets(entry).length) count++;
    return count;
  }
  function updateStorageLabel() {
    const label = $('#storageLabel');
    if (label) label.innerHTML = `${svg('check')} Saved`;
  }
  function renderOverview() {
    const reviews = dayEvents(today);
    const done = reviews.filter(isDone).length;
    const remaining = reviews.length - done;
    const overdue = overdueCount();
    const upcoming = reviewsBetween(addDays(today,1), addDays(today,7)).filter(event => !isDone(event));
    $('#statToday').textContent = reviews.length;
    $('#statTodayUnit').textContent = reviews.length === 1 ? 'review' : 'reviews';
    $('#statTodayCaption').textContent = overdue ? `${remaining} left today · ${plural(overdue, 'topic')} to catch up` : reviews.length === 0 ? 'Nothing due today' : remaining === 0 ? 'All caught up today' : `${remaining} left to review`;
    $('#statWeek').textContent = upcoming.length;
    $('#statWeekUnit').textContent = upcoming.length === 1 ? 'review' : 'reviews';
    $('#statEntries').textContent = data.entries.length;
    $('#statEntriesUnit').textContent = data.entries.length === 1 ? 'entry' : 'entries';
    $('#navStudyCount').textContent = data.entries.length > 99 ? '99+' : data.entries.length;
    const outstanding = remaining + overdue;
    state.dueCount = outstanding;
    $('#navDueCount').textContent = outstanding > 99 ? '99+' : outstanding;
    $('#navDueCount').setAttribute('aria-label', `${plural(outstanding,'outstanding review')}`);
    updateStorageLabel();
  }
  function renderNavigation() {
    document.querySelectorAll('.nav-item').forEach(button => {
      const active = button.dataset.view === state.view;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current','page'); else button.removeAttribute('aria-current');
    });
    for (const [name, element] of Object.entries(views)) element.hidden = name !== state.view;
    const heading = {
      calendar: ['Calendar', 'Your revision <em>calendar.</em>', 'Log in a second. Review in the morning. That’s the whole routine.'],
      study: ['Study log', 'Your study <em>log.</em>', 'Everything you’ve learned, in one thoughtful little place.'],
      queue: ['Review queue', 'Time to <em>remember.</em>', 'Take it one review at a time. You’re building a lasting memory.']
    }[state.view];
    $('#breadcrumbCurrent').textContent = heading[0];
    $('#dailyChoice').hidden = state.view !== 'calendar';
    if (state.view !== 'calendar') {
      $('#pageTitle').innerHTML = heading[1];
      $('#pageSubtitle').textContent = heading[2];
    }
    // updateGreeting always refreshes avatar + profile, and overwrites the
    // calendar title/subtitle with the warm, time-aware greeting.
    updateGreeting();
    // Due-review nudge in the tab title: "(4) Calendar — Remina".
    const due = state.dueCount || 0;
    document.title = due > 0 ? `(${due}) ${heading[0]} — Remina` : `${heading[0]} — Remina`;
  }
  function renderCalendar() {
    $('#monthLabel').textContent = monthFormat.format(state.displayMonth);
    const year = state.displayMonth.getFullYear();
    const month = state.displayMonth.getMonth();
    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);
    const start = addDays(first, -first.getDay());
    const cellCount = Math.ceil((first.getDay() + last.getDate()) / 7) * 7;
    const end = addDays(start, cellCount - 1);
    const buckets = {};
    for (const event of reviewsBetween(start, end)) {
      const key = keyOf(event.date);
      (buckets[key] ||= []).push({ type:'review', ...event });
    }
    for (const entry of data.entries) {
      const studied = parseKey(entry.studyDate);
      if (studied && dayDifference(studied, start) >= 0 && dayDifference(studied, end) <= 0) {
        (buckets[entry.studyDate] ||= []).push({ type:'study', entry, date:studied });
      }
    }
    const selectedKey = keyOf(state.selectedDate);
    const todayKey = keyOf(today);
    const cells = [];
    for (let index = 0; index < cellCount; index++) {
      const date = addDays(start, index);
      const dateKey = keyOf(date);
      const events = buckets[dateKey] || [];
      const reviewCount = events.filter(event => event.type === 'review').length;
      const studyCount = events.length - reviewCount;
      const other = date.getMonth() !== month;
      const isToday = dateKey === todayKey;
      const selected = dateKey === selectedKey;
      const descriptions = [fullFormat.format(date) + `, ${date.getFullYear()}`];
      if (isToday) descriptions.push('today');
      if (reviewCount) descriptions.push(plural(reviewCount,'review'));
      if (studyCount) descriptions.push(plural(studyCount,'study entry','study entries'));
      const labels = events.slice(0,2).map(event => {
        const study = event.type === 'study';
        const done = !study && isDone(event);
        const extra = !study && event.extra;
        return `<span class="cal-event ${study ? 'is-study' : ''} ${extra ? 'is-extra' : ''} ${done ? 'is-complete' : ''}" style="${tone(event.entry.subject)}"><span class="${study ? 'event-plus' : 'event-dot'}">${study ? '+' : ''}</span><span class="cal-event-text">${escapeHTML(event.entry.topic)}</span></span>`;
      }).join('');
      const extra = events.length > 2 ? `<span class="day-more">+${events.length - 2} more</span>` : '';
      cells.push(`<button type="button" class="calendar-day ${other ? 'is-other-month' : ''} ${isToday ? 'is-today' : ''} ${selected ? 'is-selected' : ''}" data-action="select-date" data-date="${dateKey}" aria-label="${escapeHTML(descriptions.join(', '))}" aria-pressed="${selected}"><span class="day-number-row"><span class="day-number">${date.getDate()}</span>${isToday ? '<span class="day-today-label">Today</span>' : ''}</span><span class="day-events">${labels}</span>${extra}</button>`);
    }
    $('#calendarGrid').innerHTML = cells.join('');
    renderDayPanel();
  }
  function reviewRow(event) {
    const completed = isDone(event);
    const key = eventKey(event);
    const extra = Boolean(event.extra);
    const stageLabel = extra ? 'Extra review' : `${ordinal(stageNumber(event.offset))} review`;
    const stageTag = extra ? 'EXTRA' : `DAY ${event.offset}`;
    const checkLabel = `${completed ? 'Mark as not reviewed' : 'Mark as reviewed'}: ${event.entry.topic}, ${extra ? formatShort(event.date) : `day ${event.offset}`}`;
    return `<div class="review-row ${completed ? 'is-complete' : ''} ${extra ? 'is-extra' : ''}" data-review-key="${escapeHTML(key)}">
      <button class="check-button ${completed ? 'is-checked' : ''}" data-action="toggle-review" data-key="${escapeHTML(key)}" aria-label="${escapeHTML(checkLabel)}" aria-pressed="${completed}">${completed ? svg('check') : ''}</button>
      <div class="review-row-copy"><button class="review-title" data-action="details" data-id="${escapeHTML(event.entry.id)}" data-offset="${extra ? 'extra' : event.offset}" data-date="${extra ? keyOf(event.date) : ''}" title="View study entry">${escapeHTML(event.entry.topic)}</button>
      <div class="review-meta" style="${tone(event.entry.subject)}"><span class="subject-dot"></span><span class="subject-name">${escapeHTML(event.entry.subject || 'General')}</span><span class="meta-divider">·</span><span>${stageLabel}</span></div></div>
      <span class="stage-tag">${stageTag}</span>
    </div>`;
  }
  function renderDayPanel() {
    const date = state.selectedDate;
    const dateKey = keyOf(date);
    const isToday = dateKey === keyOf(today);
    const reviews = dayEvents(date);
    const studied = data.entries.filter(entry => entry.studyDate === dateKey);
    const completed = reviews.filter(isDone).length;
    const remaining = reviews.length - completed;
    const overdue = isToday ? overdueCount() : 0;
    const sorted = [...reviews].sort((a,b) => Number(isDone(a)) - Number(isDone(b)));
    const title = isToday ? 'Today’s plan' : 'Your reviews';
    let subtitle;
    if (reviews.length === 0) subtitle = `${fullFormat.format(date)} · ${overdue ? 'Earlier reviews are waiting.' : 'A little room to breathe.'}`;
    else if (remaining === 0) subtitle = `${fullFormat.format(date)} · ${overdue ? 'All done for today.' : 'All caught up!'}`;
    else subtitle = `${fullFormat.format(date)} · You’ve got this.`;
    const progress = reviews.length ? `<div class="progress-area"><div class="progress-label"><span>YOUR PROGRESS</span><span>${completed} OF ${reviews.length} DONE</span></div><div class="progress-track" role="progressbar" aria-label="Reviews completed" aria-valuemin="0" aria-valuemax="${reviews.length}" aria-valuenow="${completed}"><div class="progress-fill" style="width:${Math.round((completed/reviews.length)*100)}%"></div></div></div>` : '';
    const rows = reviews.length
      ? `<div class="review-list">${sorted.map(reviewRow).join('')}</div>`
      : `<div class="empty-day"><div class="empty-day-icon">${svg('sparkle')}</div><strong>No reviews scheduled</strong><p>${studied.length ? 'Your study entries for this day are just below.' : overdue ? 'You have earlier reviews waiting in your queue.' : 'A little space to breathe, or learn something new.'}</p>${!studied.length && !overdue ? '<button data-action="add-entry">+ Log a study entry</button>' : ''}</div>`;
    const celebrate = reviews.length && remaining === 0 ? `<div class="celebrate"><div class="celebrate-icon">${svg('check')}</div><div><strong>All caught up!</strong><p>Every review on ${escapeHTML(fullFormat.format(date))} is done. Beautiful work.</p></div></div>` : '';
    const studiedHtml = studied.length ? `<div class="studied-block"><div class="tiny-label">STUDIED ON THIS DAY</div>${studied.map(entry => `<div class="studied-entry" style="${tone(entry.subject)}"><div class="studied-entry-icon">${svg('book')}</div><div><button data-action="details" data-id="${escapeHTML(entry.id)}">${escapeHTML(entry.topic)}</button><small>${escapeHTML(entry.subject || 'General')}</small></div></div>`).join('')}</div>` : '';
    const overdueHtml = overdue ? `<div class="overdue-alert"><span>${plural(overdue,'topic')} to catch up</span><button data-action="view" data-view="queue">Catch up →</button></div>` : '';
    const panel = $('#dayPanel');
    panel.className = `review-card card${isToday ? ' is-today' : ''}`;
    panel.innerHTML = `<div class="panel-topline"><div><div class="tiny-label">${isToday ? 'YOUR DAILY PLAN' : 'SELECTED DAY'}</div><h2>${title} <span class="count-bubble">${reviews.length}</span></h2></div><div class="date-tile"><strong>${date.getDate()}</strong><span>${monthShortFormat.format(date).toUpperCase()}</span></div></div>
      <p class="panel-description">${escapeHTML(subtitle)}</p>${progress}${rows}${celebrate}${studiedHtml}${overdueHtml}
      <div class="review-footer"><button data-action="view" data-view="queue">See your review queue ${svg('arrow-right')}</button><span>${reviews.length ? `${remaining} left` : 'One day at a time'}</span></div>`;
  }
  function entryNextText(entry) {
    const next = nextReview(entry);
    return next ? relativeDate(next.date) : '—';
  }
  function renderStudyView() {
    const count = data.entries.length;
    $('#studyView').innerHTML = `<div class="list-card card"><div class="list-card-header"><div><h2>All study entries</h2><p>${count ? `${plural(count,'entry','entries')} in your learning library.` : 'Your learning library starts here.'}</p></div><label class="search-wrap"><span class="sr-only">Search your study log</span>${svg('search')}<input id="studySearch" class="search-input" type="search" placeholder="Search your study log..." value="${escapeHTML(state.studySearch)}" autocomplete="off"></label></div>
      <div class="table-head" aria-hidden="true"><span>TOPIC</span><span>STUDIED ON</span><span>NEXT REVIEW</span><span></span></div><div id="studyRows"></div>
      <div class="list-subfooter">Saved. Everything stays right here.</div></div>`;
    renderStudyRows();
  }
  function renderStudyRows() {
    const root = $('#studyRows');
    if (!root) return;
    const query = state.studySearch.trim().toLowerCase();
    const entries = [...data.entries].filter(entry => [entry.topic, entry.subject, entry.notes].join(' ').toLowerCase().includes(query))
      .sort((a,b) => b.studyDate.localeCompare(a.studyDate));
    if (!entries.length) {
      root.innerHTML = `<div class="list-empty"><div class="empty-day-icon">${svg(query ? 'search' : 'book')}</div><h3>${query ? 'No matching entries' : 'A fresh page awaits'}</h3><p>${query ? 'Try a different topic or subject.' : 'Log something you studied and we’ll make a revision plan for you.'}</p>${query ? '' : `<button class="primary-button" data-action="add-entry">${svg('plus')} Log your first entry</button>`}</div>`;
      return;
    }
    root.innerHTML = entries.map(entry => {
      const studyDate = parseKey(entry.studyDate);
      return `<div class="study-row"><div class="study-topic-cell"><div class="topic-icon" style="${tone(entry.subject)}">${svg('book')}</div><div class="study-topic-copy"><button class="study-topic-name" data-action="details" data-id="${escapeHTML(entry.id)}">${escapeHTML(entry.topic)}</button><div class="study-topic-meta">${escapeHTML(entry.subject || 'General')} ${entry.retired ? '<span class="retired-tag">MASTERED</span>' : ''} ${entry.sample ? '<span class="sample-tag">SAMPLE</span>' : ''}</div><div class="study-mobile-meta">Studied ${escapeHTML(formatShort(studyDate, studyDate.getFullYear() !== today.getFullYear()))} · Next ${escapeHTML(entryNextText(entry))}</div></div></div>
        <div class="table-date">${escapeHTML(formatShort(studyDate, studyDate.getFullYear() !== today.getFullYear()))}</div><div class="table-date"><strong>${escapeHTML(entryNextText(entry))}</strong></div>
        <div class="table-actions"><button class="table-icon-button" data-action="edit-entry" data-id="${escapeHTML(entry.id)}" aria-label="Edit ${escapeHTML(entry.topic)}" title="Edit entry">${svg('edit')}</button><button class="table-icon-button is-destructive" data-action="delete-entry" data-id="${escapeHTML(entry.id)}" aria-label="Delete ${escapeHTML(entry.topic)}" title="Delete entry">${svg('trash')}</button></div></div>`;
    }).join('');
  }
  function allQueueEvents() {
    if (!data.entries.length) return [];
    const starts = data.entries.map(anchorOf).filter(Boolean);
    const earliest = starts.reduce((a,b) => dayDifference(a,b) < 0 ? a : b, today);
    const cutoff = addDays(today,-30);
    return reviewsBetween(earliest, addDays(today,30)).filter(event => {
      const delta = dayDifference(event.date, today);
      // Past-undone regular reviews appear as one catch-up row per topic instead.
      if (delta < 0 && !isDone(event) && !event.extra) return false;
      return !isDone(event) || dayDifference(event.date, cutoff) >= 0;
    });
  }
  function catchUpRow(item) {
    const { entry, missed, date } = item;
    const key = `${entry.id}::catchup`;
    const label = `Catch up · ${missed.length} missed`;
    const checkLabel = `Catch up ${plural(missed.length, 'missed review')}: ${entry.topic}`;
    return `<div class="queue-row is-catchup" data-review-key="${escapeHTML(key)}"><button class="check-button" data-action="catch-up" data-id="${escapeHTML(entry.id)}" aria-label="${escapeHTML(checkLabel)}" aria-pressed="false"></button><div class="queue-row-copy"><button class="review-title" data-action="details" data-id="${escapeHTML(entry.id)}">${escapeHTML(entry.topic)}</button><div class="review-meta" style="${tone(entry.subject)}"><span class="subject-dot"></span><span class="subject-name">${escapeHTML(entry.subject || 'General')}</span><span class="meta-divider">·</span><span class="catchup-label">${escapeHTML(label)}</span></div></div><span class="queue-date">${escapeHTML(formatShort(date, date.getFullYear() !== today.getFullYear()))}</span><span class="queue-status is-late">Overdue</span></div>`;
  }
  function queueRow(event) {
    const done = isDone(event);
    const key = eventKey(event);
    const extra = Boolean(event.extra);
    const dayDelta = dayDifference(event.date,today);
    const status = done ? 'Done' : dayDelta < 0 ? 'Overdue' : dayDelta === 0 ? 'Today' : dayDelta === 1 ? 'Tomorrow' : `In ${dayDelta} days`;
    const metaLabel = extra ? 'Extra review' : `${ordinal(stageNumber(event.offset))} review · day ${event.offset}`;
    const checkLabel = `${done ? 'Mark as not reviewed' : 'Mark as reviewed'}: ${event.entry.topic}, ${extra ? formatShort(event.date) : `day ${event.offset}`}`;
    return `<div class="queue-row ${done ? 'is-complete' : ''} ${extra ? 'is-extra' : ''}" data-review-key="${escapeHTML(key)}"><button class="check-button ${done ? 'is-checked' : ''}" data-action="toggle-review" data-key="${escapeHTML(key)}" aria-label="${escapeHTML(checkLabel)}" aria-pressed="${done}">${done ? svg('check') : ''}</button><div class="queue-row-copy"><button class="review-title" data-action="details" data-id="${escapeHTML(event.entry.id)}" data-offset="${extra ? 'extra' : event.offset}" data-date="${extra ? keyOf(event.date) : ''}">${escapeHTML(event.entry.topic)}</button><div class="review-meta" style="${tone(event.entry.subject)}"><span class="subject-dot"></span><span class="subject-name">${escapeHTML(event.entry.subject)}</span><span class="meta-divider">·</span><span>${metaLabel}</span></div></div><button class="queue-date" data-action="jump-date" data-date="${keyOf(event.date)}" title="Show in calendar">${escapeHTML(formatShort(event.date, event.date.getFullYear() !== today.getFullYear()))} ↗</button><span class="queue-status ${done ? 'is-done' : dayDelta < 0 ? 'is-late' : ''}">${status}</span></div>`;
  }
  function completionDayCounts() {
    const counts = new Map();
    for (const value of Object.values(data.completed)) {
      const date = completionDate(value);
      if (date) counts.set(date, (counts.get(date) || 0) + 1);
    }
    return counts;
  }
  // Days with ≥1 review done, walked back from today. A day with nothing due
  // is neutral — it neither adds to nor breaks the streak.
  function currentStreak() {
    if (!data.entries.length) return 0;
    const counts = completionDayCounts();
    const anchors = data.entries.map(anchorOf).filter(Boolean);
    if (!anchors.length) return 0;
    const earliest = anchors.reduce((a, b) => (dayDifference(a, b) < 0 ? a : b));
    let cursor = counts.has(keyOf(today)) ? today : addDays(today, -1);
    let streak = 0;
    while (dayDifference(cursor, earliest) >= 0) {
      const key = keyOf(cursor);
      if (counts.has(key)) streak++;
      else if (dayEvents(cursor).length > 0) break;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }
  function heatmapWeeks() {
    const counts = completionDayCounts();
    const thisWeekStart = addDays(today, -today.getDay());
    const start = addDays(thisWeekStart, -15 * 7);
    const weeks = [];
    for (let week = 0; week < 16; week++) {
      const column = [];
      for (let day = 0; day < 7; day++) {
        const date = addDays(start, week * 7 + day);
        const count = counts.get(keyOf(date)) || 0;
        column.push({ date, count, future: dayDifference(date, today) > 0 });
      }
      weeks.push(column);
    }
    return weeks;
  }
  function renderQueueStats() {
    const streak = currentStreak();
    const counts = completionDayCounts();
    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const weeks = heatmapWeeks();
    const cells = weeks.map(column => `<div class="heatmap-col">${column.map(cell => {
      if (cell.future) return '<i class="heat-cell is-future" aria-hidden="true"></i>';
      const level = cell.count === 0 ? 0 : cell.count === 1 ? 1 : cell.count === 2 ? 2 : cell.count === 3 ? 3 : 4;
      const title = `${fullFormat.format(cell.date)}, ${cell.date.getFullYear()} · ${plural(cell.count, 'review')}`;
      return `<i class="heat-cell level-${level}" title="${escapeHTML(title)}" aria-hidden="true"></i>`;
    }).join('')}</div>`).join('');
    const streakCaption = streak > 0
      ? plural(streak, 'day') + ' with at least one review done.'
      : 'Check off a review to start a streak.';
    return `<section class="queue-stats card" aria-label="Your review stats"><div class="streak-block"><div class="tiny-label">CURRENT STREAK</div><div class="streak-content"><strong class="streak-number">${streak}</strong><span>day${streak === 1 ? '' : 's'}</span></div><p>${escapeHTML(streakCaption)}</p></div><div class="heatmap-block"><div class="tiny-label">LAST 16 WEEKS <span>· ${plural(total, 'review done')}</span></div><div class="heatmap" role="img" aria-label="${escapeHTML(`Review activity: ${plural(total, 'review')} in the last 16 weeks`)}">${cells}</div><div class="heatmap-legend"><span>Less</span><i class="heat-cell level-0"></i><i class="heat-cell level-1"></i><i class="heat-cell level-2"></i><i class="heat-cell level-3"></i><i class="heat-cell level-4"></i><span>More</span></div></div></section>`;
  }
  function renderQueueView() {
    const showCatchUps = state.queueFilter !== 'done';
    const catchUps = showCatchUps ? data.entries.map(catchUpItem).filter(Boolean).sort((a, b) => dayDifference(a.date, b.date)) : [];
    const all = allQueueEvents();
    const filtered = all.filter(event => state.queueFilter === 'all' || (state.queueFilter === 'todo' ? !isDone(event) : isDone(event)));
    const groups = [
      ['Today', filtered.filter(event => dayDifference(event.date,today) === 0)],
      ['Upcoming', filtered.filter(event => dayDifference(event.date,today) > 0)],
      ['Recently completed', filtered.filter(event => dayDifference(event.date,today) < 0 && isDone(event)).reverse()]
    ].filter(([,items]) => items.length);
    let content = catchUps.length ? `<div class="queue-group-heading">Overdue <span>${catchUps.length}</span></div>${catchUps.slice(0,200).map(catchUpRow).join('')}` : '';
    content += groups.length ? groups.map(([label, items]) => `<div class="queue-group-heading">${label} <span>${items.length}</span></div>${items.slice(0,200).map(queueRow).join('')}${items.length > 200 ? '<div class="list-subfooter">Showing the first 200 reviews in this group. Use the calendar to explore more.</div>' : ''}`).join('')
      : (!catchUps.length ? `<div class="list-empty"><div class="empty-day-icon">${svg('sparkle')}</div><h3>${state.queueFilter === 'done' ? 'No completed reviews yet' : 'All clear for now'}</h3><p>${data.entries.length ? 'Your reviews will appear here as they come up.' : 'Add a study entry and we’ll schedule your first review.'}</p>${!data.entries.length ? `<button class="primary-button" data-action="add-entry">${svg('plus')} Log your first entry</button>` : ''}</div>` : '');
    $('#queueView').innerHTML = `${renderQueueStats()}<div class="list-card card"><div class="list-card-header"><div><h2>Your review queue</h2><p>Outstanding reviews and the next 30 days, all in one place.</p></div><div class="queue-tools" aria-label="Filter reviews"><button class="queue-filter ${state.queueFilter === 'todo' ? 'is-active' : ''}" data-action="queue-filter" data-filter="todo" aria-pressed="${state.queueFilter === 'todo'}">To review</button><button class="queue-filter ${state.queueFilter === 'all' ? 'is-active' : ''}" data-action="queue-filter" data-filter="all" aria-pressed="${state.queueFilter === 'all'}">All</button><button class="queue-filter ${state.queueFilter === 'done' ? 'is-active' : ''}" data-action="queue-filter" data-filter="done" aria-pressed="${state.queueFilter === 'done'}">Done</button></div></div>${content}<div class="list-subfooter">Showing upcoming reviews for 30 days, one catch-up row per overdue topic, and completed reviews from the last 30 days.</div></div>`;
  }
  // ---- Light day: daily cap + per-review deferrals (Patch 1.3.0) ----
  function dailyCap() {
    try {
      const raw = localStorage.getItem(CAP_KEY) || '';
      const value = Number(raw);
      return raw && Number.isFinite(value) && value >= 1 ? Math.floor(value) : Infinity;
    } catch (_) { return Infinity; }
  }
  function deferralFor(key) {
    const value = data.deferred && data.deferred[key];
    return (value && parseKey(value)) || null;
  }
  // Reviews beyond the cap roll to the next day (persisted as data.deferred).
  function applyDailyCap() {
    const cap = dailyCap();
    if (!Number.isFinite(cap)) return;
    const plan = dayEvents(today).filter(event => !isDone(event));
    if (plan.length <= cap) return;
    const tomorrow = keyOf(addDays(today, 1));
    data.deferred = data.deferred || {};
    for (const event of plan.slice(cap)) data.deferred[eventKey(event)] = tomorrow;
    saveData();
  }
  function deferTodayReviews() {
    const plan = dayEvents(today).filter(event => !isDone(event));
    if (!plan.length) { toast('Nothing due today — enjoy the calm.'); return; }
    const tomorrow = keyOf(addDays(today, 1));
    data.deferred = data.deferred || {};
    for (const event of plan) data.deferred[eventKey(event)] = tomorrow;
    saveData();
    renderAll();
    toast(`${plural(plan.length, 'review')} moved to tomorrow.`);
  }
  // ---- Due-review nudges + installability (Patch 1.4.0) ----
  function updateDueBanner() {
    const banner = $('#dueBanner');
    if (!banner) return;
    const due = state.dueCount || 0;
    const visible = !banner.hidden;
    let shownOn = '';
    try { shownOn = localStorage.getItem(BANNER_KEY) || ''; } catch (_) { /* Session-only storage. */ }
    // First open of the day (and while it stays on screen): nudge, then mark the day.
    const shouldShow = due > 0 && (visible || shownOn !== keyOf(today));
    if (!shouldShow) { banner.hidden = true; return; }
    const rendered = `${keyOf(today)}:${due}`;
    if (banner.dataset.rendered !== rendered) {
      banner.innerHTML = `<div class="due-banner-icon">${svg('clock')}</div><div class="due-banner-copy"><strong>${escapeHTML(plural(due, 'review'))} due today.</strong><span>A quick session now keeps your streak alive.</span></div><button type="button" class="due-banner-open" data-action="banner-open">Open queue ${svg('arrow-right')}</button><button type="button" class="due-banner-close" data-action="banner-dismiss" aria-label="Dismiss daily banner">${svg('close')}</button>`;
      banner.dataset.rendered = rendered;
    }
    banner.hidden = false;
    try { localStorage.setItem(BANNER_KEY, keyOf(today)); } catch (_) { /* Session-only storage. */ }
  }
  function remindersSupported() {
    const nav = window.navigator || {};
    return typeof Notification !== 'undefined' && 'serviceWorker' in nav;
  }
  function remindersOn() {
    try { return localStorage.getItem(REMINDERS_KEY) === 'on'; } catch (_) { return false; }
  }
  function toggleReminders() {
    if (!remindersSupported()) { toast('Reminders aren’t supported in this browser.'); return; }
    if (remindersOn()) {
      try { localStorage.setItem(REMINDERS_KEY, 'off'); } catch (_) { /* Session-only storage. */ }
      openSettings();
      toast('Daily reminder turned off.');
      return;
    }
    const grant = permission => {
      if (permission === 'granted') {
        try { localStorage.setItem(REMINDERS_KEY, 'on'); } catch (_) { /* Session-only storage. */ }
        openSettings();
        toast('Daily reminder on — Remina will nudge you while it’s open.');
      } else if (permission === 'denied') {
        toast('Notifications are blocked in your browser settings.');
      } else {
        toast('Reminder not enabled.');
      }
    };
    try {
      if (Notification.permission === 'granted') grant('granted');
      else if (Notification.permission === 'denied') grant('denied');
      else {
        const result = Notification.requestPermission();
        if (result && typeof result.then === 'function') result.then(grant).catch(() => grant('denied'));
        else grant(Notification.permission);
      }
    } catch (_) { toast('Couldn’t reach the browser’s notification settings.'); }
  }
  // Best-effort daily nudge while Remina is open (true scheduled alerts belong to the APK).
  function maybeNotifyDue() {
    if (!remindersOn() || !remindersSupported()) return;
    const due = state.dueCount || 0;
    if (!due) return;
    let notified = '';
    try { notified = localStorage.getItem(NOTIFIED_KEY) || ''; } catch (_) { /* Session-only storage. */ }
    if (notified === keyOf(today)) return;
    try { localStorage.setItem(NOTIFIED_KEY, keyOf(today)); } catch (_) { /* Session-only storage. */ }
    const body = `${plural(due, 'review')} due today — a quick session keeps your streak alive.`;
    const nav = window.navigator;
    try {
      if (nav.serviceWorker && nav.serviceWorker.ready && typeof nav.serviceWorker.ready.then === 'function') {
        nav.serviceWorker.ready.then(registration => {
          if (registration && typeof registration.showNotification === 'function') {
            registration.showNotification('Remina', { body, tag: 'remina-daily', icon: 'icons/icon-192.png' });
          } else if (typeof Notification === 'function') {
            new Notification('Remina', { body });
          }
        }).catch(() => {});
      } else if (typeof Notification === 'function') {
        new Notification('Remina', { body });
      }
    } catch (_) { /* Best effort only. */ }
  }
  // Manifest + service worker, http(s) only — never on file:// (APK wrapper).
  function setupPWA() {
    const location = window.location;
    if (!location || !/^https?:$/.test(location.protocol)) return;
    try {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = 'manifest.webmanifest';
      document.head.appendChild(link);
    } catch (_) { /* Non-fatal. */ }
    const nav = window.navigator;
    if (!nav || !('serviceWorker' in nav)) return;
    let hadController = Boolean(nav.serviceWorker && nav.serviceWorker.controller);
    let refreshing = false;
    try {
      nav.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) { hadController = true; return; } // first install — the page is already fresh
        if (refreshing) return;
        refreshing = true;
        window.location.reload(); // one reload onto the new version
      });
    } catch (_) { /* Ignore. */ }
    const register = () => {
      try {
        const registration = nav.serviceWorker.register('sw.js');
        if (registration && typeof registration.catch === 'function') registration.catch(() => {});
      } catch (_) { /* Never break the app (unsupported browsers, APK wrapper). */ }
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register);
  }
  function renderAll() {
    applyDailyCap();
    refreshQuickSubjects();
    renderOverview();
    renderNavigation();
    if (state.view === 'calendar') renderCalendar();
    else if (state.view === 'study') renderStudyView();
    else renderQueueView();
    updateDueBanner();
    maybeNotifyDue();
  }
  let pendingToastAction = null;
  function hideToast() {
    const element = $('#toast');
    if (element) element.classList.remove('is-visible');
    pendingToastAction = null;
  }
  // Plain toast, or a toast with one action button (e.g. Undo) shown for ~5 seconds.
  function toast(message, action) {
    const element = $('#toast');
    if (!element) return;
    clearTimeout(toastTimer);
    pendingToastAction = action || null;
    if (action) {
      element.innerHTML = `<span>${escapeHTML(message)}</span><button type="button" class="toast-action" data-action="toast-action">${escapeHTML(action.label)}</button>`;
      element.classList.add('has-action');
      element.classList.add('is-visible');
      toastTimer = setTimeout(hideToast, 5000);
    } else {
      element.textContent = message;
      element.classList.remove('has-action');
      element.classList.add('is-visible');
      toastTimer = setTimeout(hideToast, 3400);
    }
  }
  function showDialog(markup, focusSelector) {
    lastFocused = document.activeElement;
    const layer = $('#dialogLayer');
    layer.innerHTML = markup;
    layer.hidden = false;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      const focusTarget = focusSelector ? $(focusSelector, layer) : $('.dialog-close', layer);
      if (focusTarget) focusTarget.focus();
    });
  }
  function closeDialog() {
    const layer = $('#dialogLayer');
    layer.hidden = true;
    layer.innerHTML = '';
    document.body.style.overflow = '';
    if (lastFocused && document.contains(lastFocused)) lastFocused.focus();
  }
  function dialogCloseButton() { return `<button class="dialog-close" type="button" data-action="close-dialog" aria-label="Close">${svg('close')}</button>`; }
  function scheduleDates(date) {
    if (!date) return 'Choose a study date to see your first review dates.';
    return `${SCHEDULE.fixed.map(offset => formatShort(addDays(date,offset), addDays(date,offset).getFullYear() !== date.getFullYear())).join('  ·  ')} — then every ${SCHEDULE.repeatEvery} days.`;
  }
  function openEntryDialog(entryId) {
    const entry = entryId ? data.entries.find(item => item.id === entryId) : null;
    if (entryId && !entry) return;
    const selected = state.view === 'calendar' && dayDifference(state.selectedDate,today) <= 0 ? state.selectedDate : today;
    const dateValue = entry ? entry.studyDate : keyOf(selected);
    const title = entry ? 'Edit your <em>entry.</em>' : 'What did you <em>study?</em>';
    showDialog(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="entryDialogTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('sparkle')} A LITTLE EACH DAY</div><h2 id="entryDialogTitle">${title}</h2><p class="dialog-intro">${entry ? 'Update the details of this study session.' : 'Log a topic and we’ll make a revision plan for you.'}</p>
      <form id="entryForm" class="entry-form" data-entry-id="${entry ? escapeHTML(entry.id) : ''}">
        <div class="form-field"><label for="topicInput">Topic <span>· required</span></label><input class="form-input" id="topicInput" name="topic" type="text" placeholder="e.g. Cell structure" maxlength="65" required value="${entry ? escapeHTML(entry.topic) : ''}" autocomplete="off"></div>
        <div class="form-row"><div class="form-field"><label for="subjectInput">Subject <span>· optional</span></label><input class="form-input" id="subjectInput" name="subject" type="text" list="subjectSuggestions" placeholder="e.g. Biology" maxlength="35" value="${entry ? escapeHTML(entry.subject === 'General' ? '' : entry.subject) : ''}" autocomplete="off"><datalist id="subjectSuggestions">${[...new Set(['Biology','Mathematics','History','Chemistry','Physics','Languages','Economics','Geography','Literature','Computer science', ...subjectOptions()])].map(subject => `<option value="${escapeHTML(subject)}">`).join('')}</datalist></div><div class="form-field"><label for="studyDateInput">Date studied <span>· required</span></label><input class="form-input" id="studyDateInput" name="studyDate" type="date" min="1900-01-01" max="${keyOf(today)}" required value="${dateValue}"></div></div>
        <div class="form-field"><label for="notesInput">Notes <span>· optional</span></label><textarea class="form-textarea" id="notesInput" name="notes" maxlength="1000" placeholder="A few words about what you learned...">${entry ? escapeHTML(entry.notes) : ''}</textarea></div>
        <div class="form-field"><label for="linkInput">Link <span>· optional · http/https only</span></label><input class="form-input" id="linkInput" name="link" type="url" inputmode="url" maxlength="200" placeholder="https://…" value="${entry && entry.link ? escapeHTML(entry.link) : ''}" autocomplete="off"></div>
        <div class="schedule-preview"><div class="schedule-preview-top">${svg('calendar')} Your review dates</div><p id="schedulePreviewDates">${escapeHTML(scheduleDates(parseKey(dateValue)))}</p></div>
        ${entry ? '<div class="form-hint">Changing the study date resets completed reviews for this entry.</div>' : ''}
        <div class="dialog-actions"><button type="button" class="secondary-button" data-action="close-dialog">Cancel</button><button type="submit" class="primary-button">${entry ? 'Save changes' : 'Save & schedule'} ${svg('arrow-right')}</button></div>
      </form></div>`, '#topicInput');
  }
  function openGuide() {
    showDialog(`<div class="dialog guide-dialog" role="dialog" aria-modal="true" aria-labelledby="guideTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('sparkle')} THE REMINA WAY</div><h2 id="guideTitle">A little review, <em>a lot remembered.</em></h2><p class="dialog-intro">Spaced revision brings information back to mind over time, instead of cramming it all at once.</p><div class="guide-hero"><strong>Your study rhythm, made simple.</strong><p>For every topic you log, Remina adds reviews to your calendar on these days after you studied it:</p><div class="guide-timeline"><div class="guide-step"><strong>3</strong><span>days</span></div><div class="guide-step"><strong>7</strong><span>days</span></div><div class="guide-step"><strong>15</strong><span>days</span></div><div class="guide-step"><strong>30</strong><span>days</span></div><div class="guide-step"><strong>+30</strong><span>days again</span></div></div><p class="guide-note">After day 30, reviews repeat every 30 days: day 60, day 90, day 120, and so on. These are fixed 30-day intervals, not calendar-month dates.</p></div><ul class="guide-list"><li>${svg('book')} <span><strong>Log it.</strong> Add what you studied and when.</span></li><li>${svg('calendar')} <span><strong>Revisit it.</strong> Select any day in your calendar to see what’s scheduled.</span></li><li>${svg('check')} <span><strong>Check it off.</strong> Mark a review complete when you’re done.</span></li><li>${svg('list')} <span><strong>Shortcuts.</strong> <kbd>n</kbd> or <kbd>/</kbd> focuses the quick-add bar, <kbd>t</kbd> jumps to today, <kbd>Esc</kbd> closes a dialog.</span></li><li>${svg('lock')} <span><strong>Kept private.</strong> Everything is saved on this device. Remina doesn’t send notifications, so check your calendar for what’s due.</span></li></ul><div class="dialog-actions"><button class="primary-button" data-action="close-dialog">Got it ${svg('check')}</button></div></div>`);
  }
  function openDetails(entryId, offsetValue, dateValue) {
    const entry = data.entries.find(item => item.id === entryId);
    if (!entry) return;
    const studied = parseKey(entry.studyDate);
    const anchor = anchorOf(entry) || studied;
    const offset = Number(offsetValue);
    const next = nextReview(entry);
    const extraDate = parseKey(dateValue);
    const detail = offsetValue === 'extra' && extraDate
      ? `Extra review · ${formatShort(extraDate, true)}`
      : Number.isFinite(offset) && offset > 0
        ? `${ordinal(stageNumber(offset))} review · day ${offset} · ${formatShort(addDays(anchor,offset), true)}`
        : `Studied ${formatShort(studied,true)}`;
    const nextLine = entry.retired ? 'None — marked as mastered' : next ? formatShort(next.date,true) : '—';
    const safeLink = entry.link && /^https?:\/\/\S+$/i.test(entry.link) ? entry.link : '';
    const linkBlock = safeLink ? `<div class="detail-link"><a href="${escapeHTML(safeLink)}" target="_blank" rel="noopener noreferrer">${svg('arrow-up-right')} <span>${escapeHTML(safeLink)}</span></a></div>` : '';
    showDialog(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="detailTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('book')} STUDY ENTRY</div><h2 id="detailTitle">${escapeHTML(entry.topic)}</h2><p class="dialog-intro">${escapeHTML(detail)}</p><div class="detail-topic"><div class="topic-icon" style="${tone(entry.subject)}">${svg('book')}</div><div><strong>${escapeHTML(entry.subject || 'General')} ${entry.retired ? '<span class="retired-tag">MASTERED</span>' : ''}</strong><span>Studied on ${escapeHTML(formatShort(studied,true))}</span></div></div><div class="detail-notes"><span class="form-label">Your notes</span><p>${entry.notes ? escapeHTML(entry.notes) : 'No notes added for this entry yet.'}</p></div>${linkBlock}<div class="detail-next">${svg('calendar')} Next upcoming review: ${escapeHTML(nextLine)}</div><div class="dialog-actions"><button class="secondary-button" data-action="close-dialog">Close</button><button class="secondary-button" data-action="edit-entry" data-id="${escapeHTML(entry.id)}">${svg('edit')} Edit</button>${entry.retired
        ? `<button class="primary-button" data-action="unretire" data-id="${escapeHTML(entry.id)}">${svg('refresh')} Restore reviews</button>`
        : `<button class="primary-button" data-action="retire" data-id="${escapeHTML(entry.id)}">${svg('check')} Mark as mastered</button>`}</div></div>`);
  }
  function openDeleteConfirmation(entryId) {
    const entry = data.entries.find(item => item.id === entryId);
    if (!entry) return;
    showDialog(`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="deleteTitle">${dialogCloseButton()}<div class="dialog-kicker">${svg('info')} ONE QUICK CHECK</div><h2 id="deleteTitle">Delete this <em>entry?</em></h2><p class="dialog-intro">“${escapeHTML(entry.topic)}” and all of its scheduled reviews will be removed. This can’t be undone.</p><div class="dialog-actions"><button class="secondary-button" data-action="close-dialog">Keep entry</button><button class="primary-button danger-button" data-action="confirm-delete" data-id="${escapeHTML(entry.id)}">Delete entry</button></div></div>`);
  }
  function removeEntries(ids) {
    const idSet = new Set(ids);
    data.entries = data.entries.filter(entry => !idSet.has(entry.id));
    for (const key of Object.keys(data.completed)) {
      const id = key.split('::')[0];
      if (idSet.has(id)) delete data.completed[key];
    }
    if (data.deferred) {
      for (const key of Object.keys(data.deferred)) {
        const id = key.split('::')[0];
        if (idSet.has(id)) delete data.deferred[key];
      }
    }
  }
  // Delete keeps the entry + its completions in memory so the toast's Undo can restore them.
  function deleteEntryWithUndo(id) {
    const index = data.entries.findIndex(entry => entry.id === id);
    if (index < 0) return;
    const entry = { ...data.entries[index] };
    const completions = {};
    for (const [key, value] of Object.entries(data.completed)) {
      if (key.startsWith(`${id}::`)) completions[key] = value;
    }
    const deferrals = {};
    for (const [key, value] of Object.entries(data.deferred || {})) {
      if (key.startsWith(`${id}::`)) deferrals[key] = value;
    }
    removeEntries([id]);
    saveData();
    closeDialog();
    renderAll();
    toast('Study entry and its reviews deleted.', {
      label: 'Undo',
      run: () => {
        data.entries.splice(Math.min(index, data.entries.length), 0, entry);
        Object.assign(data.completed, completions);
        if (Object.keys(deferrals).length) {
          data.deferred = { ...(data.deferred || {}), ...deferrals };
        }
        saveData();
        renderAll();
        toast('Entry restored.');
      }
    });
  }
  function parseReviewKey(key) {
    const text = String(key || '');
    const sep = text.lastIndexOf('::');
    if (sep < 1) return null;
    const entry = data.entries.find(item => item.id === text.slice(0, sep));
    if (!entry) return null;
    const part = text.slice(sep + 2);
    if (part.startsWith('extra:')) {
      const dateKey = part.slice(6);
      if (!parseKey(dateKey) || !(entry.extraReviews || []).includes(dateKey)) return null;
      return { entry, key: text, extra: true, dateKey };
    }
    const offset = Number(part);
    if (!isReviewOffset(offset) || !anchorOf(entry)) return null;
    return { entry, key: text, offset };
  }
  function toggleReview(key) {
    const parsed = parseReviewKey(key);
    if (!parsed) return;
    const nowDone = !data.completed[key];
    if (nowDone) data.completed[key] = { date: keyOf(today), rating: 'ok' };
    else delete data.completed[key];
    saveData();
    renderAll();
    if (nowDone) flashAndOfferRating(key);
    if (nowDone) {
      toast('Review checked off. Nice work!', {
        label: 'Undo',
        run: () => {
          delete data.completed[key];
          saveData();
          renderAll();
          toast('Check-off undone.');
        }
      });
    } else {
      toast('Review marked as not done.');
    }
  }
  // Flash the row, then offer an inline recall rating (optional — defaults to OK).
  function flashAndOfferRating(key) {
    const selector = `[data-review-key="${String(key).replace(/["\\]/g, '\\$&')}"]`;
    requestAnimationFrame(() => {
      // Scope to the visible view — hidden views keep stale markup.
      const scope = state.view === 'calendar' ? $('#calendarView') : state.view === 'study' ? $('#studyView') : $('#queueView');
      const row = scope ? scope.querySelector(selector) : null;
      if (!row) return;
      row.classList.add('is-flashing');
      setTimeout(() => row.classList.remove('is-flashing'), 700);
      const bar = document.createElement('div');
      bar.className = 'rating-bar';
      bar.innerHTML = `<span>How was it?</span><button type="button" data-action="rate" data-key="${escapeHTML(key)}" data-rating="easy">Easy</button><button type="button" data-action="rate" data-key="${escapeHTML(key)}" data-rating="ok">OK</button><button type="button" data-action="rate" data-key="${escapeHTML(key)}" data-rating="hard">Hard</button>`;
      row.appendChild(bar);
    });
  }
  function rateReview(key, rating) {
    if (!['easy', 'ok', 'hard'].includes(rating)) return;
    const value = data.completed[key];
    if (!value) return;
    data.completed[key] = { date: completionDate(value) || keyOf(today), rating };
    if (rating === 'hard') {
      const parsed = parseReviewKey(key);
      if (parsed) {
        const extraDate = keyOf(addDays(today, 2));
        const extras = parsed.entry.extraReviews || [];
        if (!extras.includes(extraDate)) {
          parsed.entry.extraReviews = [...extras, extraDate].sort();
          saveData();
          renderAll();
          toast(`Hard one — extra review set for ${formatShort(addDays(today, 2))}.`);
          return;
        }
      }
    }
    saveData();
    renderAll();
    toast(rating === 'easy' ? 'Noted — marked as easy.' : rating === 'hard' ? 'Noted — marked as hard.' : 'Noted — marked as OK.');
  }
  // One catch-up: mark every missed review done and re-anchor future reviews to today.
  function catchUpEntry(id) {
    const entry = data.entries.find(item => item.id === id);
    if (!entry) return;
    const missed = missedOffsets(entry);
    if (!missed.length) return;
    for (const offset of missed) data.completed[reviewKey(id, offset)] = { date: keyOf(today), rating: 'ok' };
    entry.anchorDate = keyOf(today); // studyDate itself never changes.
    saveData();
    renderAll();
    const next = nextReview(entry);
    toast(next
      ? `Caught up on “${entry.topic}” — next review ${relativeDate(next.date).toLowerCase()}.`
      : `Caught up on “${entry.topic}”.`);
  }
  function setRetired(id, retired) {
    const entry = data.entries.find(item => item.id === id);
    if (!entry) return;
    if (retired) entry.retired = keyOf(today);
    else delete entry.retired;
    saveData();
    closeDialog();
    renderAll();
    toast(retired ? `“${entry.topic}” marked as mastered — future reviews paused.` : `Reviews restored for “${entry.topic}”.`);
  }
  function setView(view) {
    if (!views[view]) return;
    state.view = view;
    renderAll();
    window.scrollTo({top:0, behavior:'smooth'});
  }
  function selectDate(date, switchView = false) {
    if (!date) return;
    state.selectedDate = startOfDay(date);
    state.displayMonth = new Date(date.getFullYear(),date.getMonth(),1);
    if (switchView) state.view = 'calendar';
    renderAll();
  }
  document.addEventListener('click', event => {
    const layer = $('#dialogLayer');
    if (!layer.hidden && event.target === layer) { closeDialog(); return; }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'view') setView(button.dataset.view);
    else if (action === 'today') selectDate(today);
    else if (action === 'previous-month' || action === 'next-month') {
      const change = action === 'next-month' ? 1 : -1;
      const newMonth = new Date(state.displayMonth.getFullYear(),state.displayMonth.getMonth() + change,1);
      const lastDay = new Date(newMonth.getFullYear(),newMonth.getMonth()+1,0).getDate();
      selectDate(new Date(newMonth.getFullYear(),newMonth.getMonth(),Math.min(state.selectedDate.getDate(),lastDay)));
    }
    else if (action === 'select-date') {
      selectDate(parseKey(button.dataset.date));
      if (window.matchMedia('(max-width: 650px)').matches) $('#dayPanel').scrollIntoView({behavior:'smooth',block:'nearest'});
    }
    else if (action === 'jump-date') { selectDate(parseKey(button.dataset.date),true); window.scrollTo({top:0,behavior:'smooth'}); }
    else if (action === 'add-entry') openEntryDialog();
    else if (action === 'edit-entry') openEntryDialog(button.dataset.id);
    else if (action === 'details') openDetails(button.dataset.id, button.dataset.offset, button.dataset.date);
    else if (action === 'guide') openGuide();
    else if (action === 'close-dialog') closeDialog();
    else if (action === 'delete-entry') openDeleteConfirmation(button.dataset.id);
    else if (action === 'confirm-delete') deleteEntryWithUndo(button.dataset.id);
    else if (action === 'toast-action') {
      const run = pendingToastAction;
      pendingToastAction = null;
      clearTimeout(toastTimer);
      hideToast();
      if (run && typeof run.run === 'function') run.run();
    }
    else if (action === 'toggle-review') toggleReview(button.dataset.key);
    else if (action === 'rate') rateReview(button.dataset.key, button.dataset.rating);
    else if (action === 'catch-up') catchUpEntry(button.dataset.id);
    else if (action === 'retire') setRetired(button.dataset.id, true);
    else if (action === 'unretire') setRetired(button.dataset.id, false);
    else if (action === 'queue-filter') {
      if (['todo','all','done'].includes(button.dataset.filter)) { state.queueFilter = button.dataset.filter; renderQueueView(); }
    }
    else if (action === 'edit-name') openNameDialog();
    else if (action === 'daily-yes' || action === 'daily-no') {
      dailyPace = `${keyOf(today)}:${action === 'daily-yes' ? 'yes' : 'no'}`;
      try { localStorage.setItem(PACE_KEY, dailyPace); } catch (_) { /* Session-only storage. */ }
      updateGreeting();
      if (action === 'daily-yes') {
        $('#quickTopic').focus();
        const h = new Date().getHours();
        toast(h < 12 ? 'Love that morning energy — what did you study?' : h < 19 ? 'Let’s go — what did you study today?' : 'Night-owl grind, I love it. What did you study?');
      }
      else {
        const plan = dayEvents(today).filter(event => !isDone(event));
        if (plan.length) {
          toast('Rest is part of the rhythm. I’ll be here whenever you’re ready.', {
            label: 'Move to tomorrow',
            run: deferTodayReviews
          });
        } else {
          toast('Rest is part of the rhythm. I’ll be here whenever you’re ready.');
        }
      }
    }
    else if (action === 'theme') openThemePicker(false);
    else if (action === 'banner-open') {
      const banner = $('#dueBanner');
      if (banner) banner.hidden = true;
      setView('queue');
    }
    else if (action === 'banner-dismiss') {
      const banner = $('#dueBanner');
      if (banner) banner.hidden = true;
    }
    else if (action === 'toggle-reminders') toggleReminders();
    else if (action === 'settings') openSettings();
    else if (action === 'subjects') openSubjectsDialog();
    else if (action === 'subject-rename') openSubjectRenameDialog(button.dataset.subject);
    else if (action === 'subject-merge') openSubjectMergeDialog(button.dataset.subject);
    else if (action === 'subject-detail') openSubjectDetail(button.dataset.subject);
    else if (action === 'confirm-merge') {
      const { source, target } = button.dataset;
      if (source && target) {
        retargetSubject(source, target);
        closeDialog();
        toast(`Merged “${source}” into “${target}”.`);
      }
    }
    else if (action === 'export-backup') exportBackup();
    else if (action === 'import-backup') startImport();
    else if (action === 'download-recovery') downloadRecovery();
    else if (action === 'import-replace') applyImport('replace');
    else if (action === 'import-merge') applyImport('merge');
    else if (action === 'choose-theme') {
      applyTheme(button.dataset.theme);
      closeDialog();
      renderAll();
      toast('Theme set — enjoy your space.');
      maybeAskName();
    }
  });
  document.addEventListener('input', event => {
    if (event.target.id === 'studySearch') { state.studySearch = event.target.value; renderStudyRows(); }
    if (event.target.id === 'studyDateInput') {
      const preview = $('#schedulePreviewDates');
      if (preview) preview.textContent = scheduleDates(parseKey(event.target.value));
    }
    if (event.target.id === 'topicInput') event.target.setCustomValidity('');
    if (event.target.id === 'linkInput') event.target.setCustomValidity('');
    if (event.target.id === 'dailyCapInput') {
      const raw = event.target.value.trim();
      const value = Number(raw);
      const stored = raw && Number.isFinite(value) && value >= 1 ? String(Math.min(99, Math.floor(value))) : '';
      try { localStorage.setItem(CAP_KEY, stored); } catch (_) { /* Session-only storage. */ }
      applyDailyCap();
      renderAll();
    }
  });
  document.addEventListener('submit', event => {
    if (event.target.id === 'quickAddForm') {
      event.preventDefault();
      const input = $('#quickTopic');
      const topic = input.value.trim();
      if (!topic) { input.focus(); return; }
      const subject = $('#quickSubject').value || 'General';
      data.entries.unshift({ id: makeId(), topic, subject, studyDate: keyOf(today), notes: '', sample: false, updatedAt: new Date().toISOString() });
      state.view = 'calendar';
      state.selectedDate = today;
      state.displayMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      try { localStorage.setItem(LAST_SUBJECT_KEY, subject); } catch (_) { /* Session-only storage. */ }
      saveData();
      input.value = '';
      const first = formatShort(addDays(today, 3), addDays(today, 3).getFullYear() !== today.getFullYear());
      toast(`“${topic}” logged — first review on ${first}.`);
      renderAll();
      input.focus();
      const bar = $('#quickAddForm');
      bar.classList.remove('is-flash');
      void bar.offsetWidth;
      bar.classList.add('is-flash');
      return;
    }
    if (event.target.id === 'nameForm') {
      event.preventDefault();
      const name = $('#nameInput', event.target).value.trim().replace(/\s+/g,' ').slice(0,32);
      if (!name) { $('#nameInput', event.target).focus(); return; }
      userName = name;
      try { localStorage.setItem(NAME_KEY, name); } catch (_) { /* Session-only storage. */ }
      closeDialog(); renderAll();
      const hour = new Date().getHours();
      const welcomeToast = hour < 12 ? `Good morning, ${name} — so glad you’re here.` : hour < 19 ? `Hey ${name}, welcome in. Let’s get to it.` : `Good evening, ${name} — welcome.`;
      toast(welcomeToast);
      return;
    }
    if (event.target.id === 'subjectRenameForm') {
      event.preventDefault();
      const form = event.target;
      const input = $('#subjectRenameInput', form);
      const source = form.dataset.subject;
      const target = input.value.trim().replace(/\s+/g, ' ').slice(0, 35);
      if (!target) { input.focus(); return; }
      if (target.toLowerCase() !== String(source).trim().toLowerCase()) {
        retargetSubject(source, target);
        closeDialog();
        toast(`Renamed “${source}” to “${target}”.`);
      } else {
        closeDialog();
      }
      return;
    }
    if (event.target.id !== 'entryForm') return;
    event.preventDefault();
    const form = event.target;
    const topicInput = $('#topicInput',form);
    const topic = topicInput.value.trim();
    if (!topic) { topicInput.setCustomValidity('Please enter what you studied.'); topicInput.reportValidity(); topicInput.focus(); return; }
    const subject = $('#subjectInput',form).value.trim() || 'General';
    const studyDate = $('#studyDateInput',form).value;
    const notes = $('#notesInput',form).value.trim();
    const linkInput = $('#linkInput',form);
    const link = linkInput ? linkInput.value.trim() : '';
    if (link && !/^https?:\/\/\S+$/i.test(link)) {
      linkInput.setCustomValidity('Links must start with http:// or https://.');
      linkInput.reportValidity();
      linkInput.focus();
      return;
    }
    const studied = parseKey(studyDate);
    if (!studied || dayDifference(studied,today) > 0 || studied.getFullYear() < 1900) { $('#studyDateInput',form).reportValidity(); return; }
    const entryId = form.dataset.entryId;
    const entry = entryId ? data.entries.find(item => item.id === entryId) : null;
    if (entryId && !entry) return;
    if (entry) {
      if (entry.studyDate !== studyDate) {
        for (const key of Object.keys(data.completed)) if (key.startsWith(`${entry.id}::`)) delete data.completed[key];
        delete entry.anchorDate; // Re-anchor from the corrected study date.
      }
      Object.assign(entry,{topic,subject,studyDate,notes,link,sample:false,updatedAt:new Date().toISOString()});
      if (!link) delete entry.link;
    } else {
      const created = {id:makeId(),topic,subject,studyDate,notes,sample:false,updatedAt:new Date().toISOString()};
      if (link) created.link = link;
      data.entries.unshift(created);
      state.view = 'calendar';
      state.selectedDate = studied;
      state.displayMonth = new Date(studied.getFullYear(),studied.getMonth(),1);
    }
    saveData(); closeDialog(); renderAll();
    toast(entry ? 'Your study entry was updated.' : `Entry saved! First review: ${formatShort(addDays(studied,3),addDays(studied,3).getFullYear() !== today.getFullYear())}.`);
  });
  document.addEventListener('keydown', event => {
    const layer = $('#dialogLayer');
    if (!layer.hidden && event.key === 'Escape') { event.preventDefault(); closeDialog(); return; }
    if (!layer.hidden && event.key === 'Tab') {
      const focusables = [...layer.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length-1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    if ((event.key === 'n' || event.key === '/' || event.key === 't') && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const active = document.activeElement;
      const tag = active && active.tagName;
      if (['INPUT','TEXTAREA','SELECT','BUTTON'].includes(tag)) return;
      if (event.key === 't') {
        // `t` jumps to today — calendar view only, never while typing.
        if (layer.hidden && state.view === 'calendar') {
          event.preventDefault();
          selectDate(today);
        }
        return;
      }
      if (state.view === 'calendar' && $('#quickAddForm')) {
        event.preventDefault();
        $('#quickTopic').focus();
      }
    }
  });
  window.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const updated = migrate(JSON.parse(event.newValue));
      if (updated) { data = updated; renderAll(); }
    } catch (_) { /* Ignore malformed changes from another tab. */ }
  });
  // Day rollover: recompute `today` and re-render when the date changes.
  function refreshToday() {
    const now = startOfDay(new Date());
    if (keyOf(now) !== keyOf(today)) {
      const wasToday = keyOf(state.selectedDate) === keyOf(today);
      today = now;
      if (wasToday) { state.selectedDate = now; state.displayMonth = new Date(now.getFullYear(), now.getMonth(), 1); }
      renderAll();
    } else if (state.view === 'calendar') {
      updateGreeting();
    }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
  window.addEventListener('focus', refreshToday);
  setInterval(refreshToday, 60000);
  // Restore the chosen theme, then persist the starter workspace.
  const initialTheme = storedThemeChoice();
  if (initialTheme) applyTheme(initialTheme);
  saveData();
  renderAll();
  if (!storedThemeChoice() && !themeAsked) {
    themeAsked = true;
    openThemePicker(true);
  } else if (!initialTheme || storedThemeChoice()) {
    maybeAskName();
  }
  if (pendingRecoveryToast) {
    setTimeout(() => toast('Your saved data couldn’t be read — a recovery copy was kept in Settings.'), 400);
  }
  setupPWA();
})();
