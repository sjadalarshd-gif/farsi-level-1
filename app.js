/* =========================================================
   فارسيتك — محرك التعلّم التفاعلي لمنهج «فارسی سطح اول»
   ========================================================= */

(() => {
  'use strict';

  const STORAGE_KEY = 'farsitak_v1_state';

  const defaultState = {
    xp: 0,
    mastered: {},       // { "1::سلام": true }
    favorites: {},      // { "1::سلام": true }
    quizScores: {},     // { "1": 90, "exam": 85 }
    lastLessonId: 1,
    theme: 'light',
    soundFx: true,
    showPron: true,
    ttsTipShown: false
  };

  let state = loadState();
  let course = null;

  // Navigation & transient UI state
  let currentView = 'home'; // home | lesson | alphabet | dictionary | flashcards | exam
  let currentLessonId = 1;
  let currentTab = 'overview'; // overview | vocab | dialogues | grammar | reading | games | quiz
  let vocabMode = 'grid'; // grid | cards
  let vocabCat = 'all';
  let vocabQuery = '';
  let selectedAlphaIdx = 0;
  let dictQuery = '';
  let dictLesson = 'all';
  let dictFilter = 'all'; // all | fav | todo | done
  let examTab = 'quiz'; // quiz | match_qa | reading | builder
  let gameMode = 'match'; // match | builder

  // Active widgets state
  let fcDeck = [];
  let fcIndex = 0;
  let fcFlipped = false;
  let fcKnownCount = 0;
  let fcDeckSource = 'all_todo';

  let matchState = null;
  let builderState = null;
  let quizState = null;
  let qaMatchState = null;
  let dialogueStates = {}; // { key: { hideTr, roleplay } }
  let activeSpeechCancel = null;

  // ---------- Persistence ----------
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaultState };
      const parsed = JSON.parse(raw);
      return {
        ...defaultState,
        ...parsed,
        mastered: parsed.mastered || {},
        favorites: parsed.favorites || {},
        quizScores: parsed.quizScores || {}
      };
    } catch {
      return { ...defaultState };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch { /* ignore quota errors */ }
    updateHeaderUI();
  }

  function addXP(amount, reason) {
    state.xp = (state.xp || 0) + amount;
    saveState();
    if (reason) showToast(`+${amount} XP — ${reason}`);
  }

  // ---------- Audio & Sound FX ----------
  let audioCtx = null;
  function playTone(type) {
    if (!state.soundFx) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      const now = audioCtx.currentTime;
      const playNote = (freq, start, dur, gainVal = 0.08, wave = 'sine') => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(gainVal, now + start);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur);
      };
      if (type === 'ok') {
        playNote(587.33, 0, 0.12, 0.08);
        playNote(880, 0.09, 0.18, 0.08);
      } else if (type === 'bad') {
        playNote(240, 0, 0.16, 0.07, 'triangle');
        playNote(190, 0.1, 0.18, 0.06, 'triangle');
      } else if (type === 'win') {
        playNote(523.25, 0, 0.12, 0.08);
        playNote(659.25, 0.11, 0.12, 0.08);
        playNote(783.99, 0.22, 0.15, 0.08);
        playNote(1046.5, 0.34, 0.28, 0.09);
      } else if (type === 'tap') {
        playNote(440, 0, 0.05, 0.03);
      }
    } catch { /* ignore */ }
  }

  let cachedFaVoice = null;
  let voicesChecked = false;
  function findPersianVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length) voicesChecked = true;
    cachedFaVoice =
      voices.find(v => /^fa[-_]?IR$/i.test(v.lang)) ||
      voices.find(v => /^fa/i.test(v.lang)) ||
      voices.find(v => /persian|farsi/i.test(v.name)) ||
      null;
    return cachedFaVoice;
  }

  if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = () => findPersianVoice();
    findPersianVoice();
  }

  function stopSpeaking() {
    if (activeSpeechCancel) {
      activeSpeechCancel();
      activeSpeechCancel = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    document.querySelectorAll('.speaking, .active-speaking').forEach(el => {
      el.classList.remove('speaking', 'active-speaking');
    });
  }

  function speakFarsi(text, rate = 0.92, triggerEl = null, onEnd = null) {
    if (!text) return;
    stopSpeaking();
    if (!('speechSynthesis' in window)) {
      if (!state.ttsTipShown) openTtsModal();
      else showToast('المتصفح لا يدعم النطق الصوتي؛ استعن بالنطق العربي المشكّل.');
      return;
    }
    const voice = findPersianVoice();
    if (voicesChecked && !voice && !state.ttsTipShown) {
      openTtsModal();
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fa-IR';
    if (voice) utter.voice = voice;
    utter.rate = rate;
    utter.pitch = 1;
    if (triggerEl) triggerEl.classList.add('speaking');
    utter.onend = () => {
      if (triggerEl) triggerEl.classList.remove('speaking');
      if (onEnd) onEnd();
    };
    utter.onerror = () => {
      if (triggerEl) triggerEl.classList.remove('speaking');
      if (onEnd) onEnd();
    };
    window.speechSynthesis.speak(utter);
  }

  function openTtsModal() {
    state.ttsTipShown = true;
    saveState();
    const modal = document.getElementById('tts-modal');
    if (modal) modal.classList.remove('hidden');
  }

  // ---------- Toast & Confetti ----------
  function showToast(msg) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  function launchConfetti() {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#0d7a73', '#22b8ad', '#d98a1c', '#fcd34d', '#1e4b8f', '#c93b5a'];
    const parts = Array.from({ length: 80 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 140,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      vx: (Math.random() - 0.5) * 4,
      vy: 3 + Math.random() * 4.5,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));
    let frame = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of parts) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.08;
        p.rot += p.vr;
        if (p.y < canvas.height + 30) alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      frame++;
      if (alive && frame < 150) requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    requestAnimationFrame(tick);
  }

  // ---------- Helpers ----------
  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function wordKey(lessonId, fa) {
    return `${lessonId}::${fa}`;
  }

  function getAllVocab() {
    const list = [];
    for (const l of course.lessons) {
      for (const w of l.vocab || []) {
        list.push({ ...w, lessonId: l.id, lessonTitleAr: l.title_ar, lessonTitleFa: l.title_fa });
      }
    }
    return list;
  }

  function getLessonMastery(lesson) {
    const total = (lesson.vocab || []).length;
    if (!total) return { done: 0, total: 0, pct: 0 };
    let done = 0;
    for (const w of lesson.vocab) {
      if (state.mastered[wordKey(lesson.id, w.fa)]) done++;
    }
    const quizBest = state.quizScores[String(lesson.id)] || 0;
    const pct = Math.min(100, Math.round((done / total) * 70 + (quizBest / 100) * 30));
    return { done, total, pct, quizBest };
  }

  function getOverallStats() {
    const all = getAllVocab();
    const masteredCount = all.filter(w => state.mastered[wordKey(w.lessonId, w.fa)]).length;
    const favCount = all.filter(w => state.favorites[wordKey(w.lessonId, w.fa)]).length;
    const completedLessons = course.lessons.filter(l => {
      const m = getLessonMastery(l);
      return m.pct >= 70 || m.quizBest >= 80;
    }).length;
    const totalPct = all.length
      ? Math.round((masteredCount / all.length) * 65 + (completedLessons / course.lessons.length) * 35)
      : 0;
    return { totalWords: all.length, masteredCount, favCount, completedLessons, totalPct };
  }

  function toggleMastered(lessonId, fa) {
    const k = wordKey(lessonId, fa);
    if (state.mastered[k]) {
      delete state.mastered[k];
      saveState();
      return false;
    } else {
      state.mastered[k] = true;
      playTone('ok');
      addXP(5, `حفظت كلمة «${fa}»`);
      return true;
    }
  }

  function toggleFavorite(lessonId, fa) {
    const k = wordKey(lessonId, fa);
    if (state.favorites[k]) {
      delete state.favorites[k];
      saveState();
      showToast('أُزيلت من المفضلة');
      return false;
    } else {
      state.favorites[k] = true;
      playTone('tap');
      saveState();
      showToast('أُضيفت للمفضلة ⭐');
      return true;
    }
  }

  function updateHeaderUI() {
    const xpEl = document.getElementById('header-xp');
    if (xpEl) xpEl.textContent = state.xp || 0;

    document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
    document.body.classList.toggle('hide-pron', !state.showPron);

    const themeIcon = document.getElementById('theme-icon');
    if (themeIcon) themeIcon.textContent = state.theme === 'dark' ? '☀️' : '🌙';
    const soundIcon = document.getElementById('sound-icon');
    if (soundIcon) soundIcon.textContent = state.soundFx ? '🔊' : '🔇';
    const pronBtn = document.getElementById('toggle-pron-btn');
    if (pronBtn) pronBtn.classList.toggle('active-state', state.showPron);

    document.querySelectorAll('.nav-pill, .bnav-item').forEach(btn => {
      const target = btn.getAttribute('data-view');
      const active = target === currentView || (currentView === 'lesson' && target === 'home');
      btn.classList.toggle('active', active);
    });
  }

  // ---------- Navigation ----------
  function navigate(view, opts = {}) {
    stopSpeaking();
    currentView = view;
    if (opts.lessonId) {
      currentLessonId = opts.lessonId;
      state.lastLessonId = opts.lessonId;
      saveState();
    }
    if (opts.tab) currentTab = opts.tab;
    if (view === 'lesson') {
      vocabCat = 'all';
      vocabQuery = '';
      vocabMode = 'grid';
      matchState = null;
      builderState = null;
      quizState = null;
    }
    if (view === 'flashcards') {
      initFlashcardDeck(opts.deck || fcDeckSource || 'all_todo');
    }
    if (view === 'exam') {
      if (opts.examTab) examTab = opts.examTab;
      quizState = null;
      builderState = null;
      qaMatchState = null;
    }
    updateHeaderUI();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Render Dispatcher ----------
  function render() {
    const root = document.getElementById('app');
    if (!root || !course) return;
    if (currentView === 'home') renderHome(root);
    else if (currentView === 'lesson') renderLesson(root);
    else if (currentView === 'alphabet') renderAlphabet(root);
    else if (currentView === 'dictionary') renderDictionary(root);
    else if (currentView === 'flashcards') renderFlashcardsHub(root);
    else if (currentView === 'exam') renderExam(root);
  }

  // =========================================================
  // 1. HOME / LEARNING PATH
  // =========================================================
  function renderHome(root) {
    const stats = getOverallStats();
    const resumeLesson = course.lessons.find(l => l.id === state.lastLessonId) || course.lessons[0];
    const examScore = state.quizScores.exam || 0;

    root.innerHTML = `
      <section class="hero">
        <div class="hero-grid">
          <div>
            <div class="hero-badge">📚 منهج «فارسی سطح اول» التفاعلي للعرب</div>
            <h1>تعلّم الفارسية بسلاسة ومتعة خطوة بخطوة</h1>
            <p>كل دروس الكتاب العشرة بين يديك مع النطق العربي المشكّل، البطاقات التفاعلية، المحادثات، القواعد المبسطة للعرب، والألعاب الذكية.</p>
            <div class="hero-cta-row">
              <button class="btn btn-white" id="hero-resume-btn">
                ▶️ ${stats.masteredCount > 0 ? `أكمل الدرس ${resumeLesson.id}: ${esc(resumeLesson.title_ar)}` : 'ابدأ من الدرس الأول: التعارف'}
              </button>
              <button class="btn btn-outline-white" id="hero-alpha-btn">🔤 تعلّم الحروف أولاً</button>
            </div>
          </div>

          <div class="hero-stats-card">
            <div class="hero-progress-head">
              <strong>تقدّمك في الكتاب</strong>
              <strong>${stats.totalPct}%</strong>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${stats.totalPct}%"></div>
            </div>
            <div class="mini-stats-grid">
              <div class="mini-stat">
                <strong>${stats.masteredCount}<small style="font-size:0.75rem;opacity:0.8">/${stats.totalWords}</small></strong>
                <span>كلمة محفوظة</span>
              </div>
              <div class="mini-stat">
                <strong>${stats.completedLessons}/10</strong>
                <span>دروس مكتملة</span>
              </div>
              <div class="mini-stat">
                <strong>${state.xp}</strong>
                <span>نقاط XP</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="quick-strip">
        <button class="quick-card" data-nav="alphabet">
          <div class="quick-icon">🔤</div>
          <div>
            <strong>استوديو الحروف</strong>
            <span>٣٢ حرفاً + پ چ ژ گ</span>
          </div>
        </button>
        <button class="quick-card" data-nav="flashcards">
          <div class="quick-icon">🃏</div>
          <div>
            <strong>البطاقات السريعة</strong>
            <span>مراجعة ذكية وممتعة</span>
          </div>
        </button>
        <button class="quick-card" data-nav="dictionary">
          <div class="quick-icon">📖</div>
          <div>
            <strong>المعجم الشامل</strong>
            <span>${stats.totalWords} كلمة بالكتاب</span>
          </div>
        </button>
        <button class="quick-card" data-nav="exam">
          <div class="quick-icon">🏆</div>
          <div>
            <strong>الامتحان الشامل</strong>
            <span>${examScore ? `أفضل نتيجة: ${examScore}%` : 'خودآزمایی و نمونه امتحان'}</span>
          </div>
        </button>
      </section>

      <div class="section-head">
        <div>
          <h2>🗺️ خريطة دروس «فارسی سطح اول»</h2>
          <p>اضغط على أي درس لفتح المفردات والمحادثات والقواعد والألعاب والاختبار</p>
        </div>
      </div>

      <section class="lessons-grid">
        ${course.lessons.map(l => {
          const m = getLessonMastery(l);
          const isDone = m.pct >= 70 || m.quizBest >= 80;
          return `
            <button class="lesson-card" data-open-lesson="${l.id}" style="--lesson-color:${esc(l.color || '#0d7a73')}">
              <div class="lesson-card-top">
                <div class="lesson-emoji">${esc(l.icon || '📘')}</div>
                <span class="lesson-num ${isDone ? 'done' : ''}">
                  ${isDone ? '✅ مكتمل' : `الدرس ${l.id}`}
                </span>
              </div>
              <div class="lesson-titles">
                <h3>${esc(l.title_ar)}</h3>
                <span class="lesson-fa-title">${esc(l.title_fa)}</span>
              </div>
              <p class="lesson-desc">${esc(l.subtitle_ar || (l.goals_ar && l.goals_ar[0]) || '')}</p>
              <div class="lesson-meta-row">
                <span>📝 ${(l.vocab || []).length} كلمة</span>
                <span>💬 ${(l.dialogues || []).length} محادثات</span>
                ${m.quizBest ? `<span>🎯 اختبار: ${m.quizBest}%</span>` : `<span>🎯 ${(l.quiz || []).length} سؤال</span>`}
              </div>
              <div class="lesson-footer">
                <div class="lesson-progress-label">
                  <span>المحفوظ: ${m.done}/${m.total}</span>
                  <strong>${m.pct}%</strong>
                </div>
                <div class="progress-track light-track">
                  <div class="progress-fill" style="width:${m.pct}%"></div>
                </div>
              </div>
            </button>
          `;
        }).join('')}

        <button class="lesson-card" data-nav="exam" style="--lesson-color:#d98a1c">
          <div class="lesson-card-top">
            <div class="lesson-emoji">🏆</div>
            <span class="lesson-num ${examScore >= 80 ? 'done' : ''}">
              ${examScore >= 80 ? `🏅 ${examScore}%` : 'المراجعة النهائية'}
            </span>
          </div>
          <div class="lesson-titles">
            <h3>المراجعة والامتحان الشامل</h3>
            <span class="lesson-fa-title">خودآزمایی و نمونه امتحان</span>
          </div>
          <p class="lesson-desc">مراجعة جميع دروس الكتاب العشرة مع ربط الأسئلة ونصوص القراءة وامتحان تجريبي شامل.</p>
          <div class="lesson-meta-row">
            <span>📄 ص ١٢١ – ١٣١</span>
            <span>📝 ${(course.exam?.quiz || []).length} سؤالاً</span>
            <span>📖 ${(course.exam?.reading || []).length} نصوص</span>
          </div>
          <div class="lesson-footer">
            <div class="lesson-progress-label">
              <span>أفضل درجة في الامتحان</span>
              <strong>${examScore}%</strong>
            </div>
            <div class="progress-track light-track">
              <div class="progress-fill" style="width:${examScore}%"></div>
            </div>
          </div>
        </button>
      </section>

      <div style="margin-top:28px;text-align:center;color:var(--text-muted);font-size:0.84rem">
        <p style="margin-bottom:8px">يُحفظ تقدّمك تلقائياً على هذا الجهاز.</p>
        <button class="btn btn-ghost btn-sm" id="reset-progress-btn">🔄 إعادة ضبط التقدّم</button>
      </div>
    `;

    root.querySelector('#hero-resume-btn').onclick = () =>
      navigate('lesson', { lessonId: resumeLesson.id, tab: 'overview' });
    root.querySelector('#hero-alpha-btn').onclick = () => navigate('alphabet');
    root.querySelectorAll('[data-nav]').forEach(el => {
      el.onclick = () => navigate(el.getAttribute('data-nav'));
    });
    root.querySelectorAll('[data-open-lesson]').forEach(el => {
      el.onclick = () => navigate('lesson', { lessonId: Number(el.getAttribute('data-open-lesson')), tab: 'overview' });
    });
    root.querySelector('#reset-progress-btn').onclick = () => {
      if (confirm('هل أنت متأكد من تصفير جميع النقاط والكلمات المحفوظة؟')) {
        state = { ...defaultState, theme: state.theme };
        saveState();
        showToast('تم تصفير التقدّم بنجاح');
        render();
      }
    };
  }

  // =========================================================
  // 2. LESSON STUDIO
  // =========================================================
  function renderLesson(root) {
    const lesson = course.lessons.find(l => l.id === currentLessonId) || course.lessons[0];
    const m = getLessonMastery(lesson);

    const tabs = [
      { id: 'overview', label: 'الخلاصة والأهداف', icon: '✨' },
      { id: 'vocab', label: `المفردات (${(lesson.vocab || []).length})`, icon: '🃏' },
      { id: 'dialogues', label: `المحادثات (${(lesson.dialogues || []).length})`, icon: '💬' },
      { id: 'grammar', label: 'القواعد ببساطة', icon: '📐' },
      { id: 'reading', label: 'القراءة', icon: '📖' },
      { id: 'games', label: 'ألعاب وتدريب', icon: '🎮' },
      { id: 'quiz', label: 'الاختبار', icon: '🎯' }
    ];

    root.innerHTML = `
      <div class="lesson-hero">
        <div class="lesson-hero-top">
          <button class="btn btn-secondary btn-sm" id="back-home-btn">→ العودة للمسار</button>
          <div style="display:flex;gap:6px;align-items:center">
            ${lesson.id > 1 ? `<button class="btn btn-ghost btn-sm" id="prev-lesson-btn">الدرس ${lesson.id - 1}</button>` : ''}
            ${lesson.id < 10 ? `<button class="btn btn-secondary btn-sm" id="next-lesson-btn">الدرس ${lesson.id + 1} ←</button>` : `<button class="btn btn-accent btn-sm" id="go-exam-btn">🏆 الامتحان</button>`}
          </div>
        </div>
        <div class="lesson-hero-main">
          <div class="lesson-hero-emoji">${esc(lesson.icon || '📘')}</div>
          <div style="flex:1">
            <h1>الدرس ${lesson.id}: ${esc(lesson.title_ar)} <span style="color:var(--primary)">— ${esc(lesson.title_fa)}</span></h1>
            <p class="lesson-hero-sub">${esc(lesson.subtitle_ar || '')} • صفحات الكتاب ${lesson.pages ? `${lesson.pages[0]}–${lesson.pages[1]}` : ''}</p>
            <div class="badge-row">
              <span class="status-pill ${m.done === m.total && m.total ? 'ok' : ''}">✅ حفظت ${m.done}/${m.total} كلمة</span>
              ${m.quizBest ? `<span class="status-pill ok">🎯 أفضل اختبار: ${m.quizBest}%</span>` : ''}
            </div>
          </div>
        </div>
      </div>

      <div class="tabs-scroll" role="tablist">
        ${tabs.map(t => `
          <button class="tab-btn ${currentTab === t.id ? 'active' : ''}" data-tab="${t.id}" role="tab">
            <span>${t.icon}</span>
            <span>${t.label}</span>
          </button>
        `).join('')}
      </div>

      <div id="lesson-tab-content"></div>
    `;

    root.querySelector('#back-home-btn').onclick = () => navigate('home');
    const prevBtn = root.querySelector('#prev-lesson-btn');
    if (prevBtn) prevBtn.onclick = () => navigate('lesson', { lessonId: lesson.id - 1, tab: 'overview' });
    const nextBtn = root.querySelector('#next-lesson-btn');
    if (nextBtn) nextBtn.onclick = () => navigate('lesson', { lessonId: lesson.id + 1, tab: 'overview' });
    const examBtn = root.querySelector('#go-exam-btn');
    if (examBtn) examBtn.onclick = () => navigate('exam');

    root.querySelectorAll('[data-tab]').forEach(btn => {
      btn.onclick = () => {
        stopSpeaking();
        currentTab = btn.getAttribute('data-tab');
        matchState = null;
        builderState = null;
        quizState = null;
        renderLesson(root);
      };
    });

    const contentEl = root.querySelector('#lesson-tab-content');
    if (currentTab === 'overview') renderLessonOverview(contentEl, lesson);
    else if (currentTab === 'vocab') renderLessonVocab(contentEl, lesson);
    else if (currentTab === 'dialogues') renderLessonDialogues(contentEl, lesson);
    else if (currentTab === 'grammar') renderLessonGrammar(contentEl, lesson);
    else if (currentTab === 'reading') renderLessonReading(contentEl, lesson);
    else if (currentTab === 'games') renderLessonGames(contentEl, lesson);
    else if (currentTab === 'quiz') renderLessonQuiz(contentEl, lesson);
  }

  // ---- Tab 1: Overview ----
  function renderLessonOverview(el, lesson) {
    el.innerHTML = `
      <div class="panel">
        <h3>🎯 ماذا ستتعلّم في هذا الدرس؟</h3>
        <ul class="goals-list">
          ${(lesson.goals_ar || []).map((g, i) => `<li><strong>${i + 1}.</strong><span>${esc(g)}</span></li>`).join('')}
        </ul>
      </div>

      ${(lesson.tips_ar && lesson.tips_ar.length) ? `
        <div class="panel">
          <h3>💡 مفاتيح ذكية للمتحدث بالعربية</h3>
          <ul class="tips-list">
            ${lesson.tips_ar.map(t => `<li><span>✨</span><span>${esc(t)}</span></li>`).join('')}
          </ul>
        </div>
      ` : ''}

      ${lesson.id === 1 ? `
        <div class="panel" style="border-color:var(--accent);background:linear-gradient(135deg,var(--surface),var(--accent-light))">
          <h3>🔤 استوديو الأبجدية والحركات (الدرس الأول)</h3>
          <p style="margin:0 0 12px">يتضمن الدرس الأول الأبجدية الفارسية الكاملة (٣٢ حرفاً) مع الحروف الأربعة المميزة <strong>(پ، چ، ژ، گ)</strong> والأصوات والحركات.</p>
          <button class="btn btn-accent" id="open-alpha-from-l1">افتح استوديو الحروف والأصوات ←</button>
        </div>
      ` : ''}

      <div class="panel">
        <h3>🚀 ابدأ التعلّم الآن بالترتيب المقترح</h3>
        <div class="quick-strip" style="margin-bottom:0">
          <button class="quick-card" data-jump="vocab">
            <div class="quick-icon">🃏</div>
            <div><strong>١. احفظ المفردات</strong><span>شبكة + بطاقات</span></div>
          </button>
          <button class="quick-card" data-jump="dialogues">
            <div class="quick-icon">💬</div>
            <div><strong>٢. استمع وتحدّث</strong><span>محادثات تفاعلية</span></div>
          </button>
          <button class="quick-card" data-jump="games">
            <div class="quick-icon">🎮</div>
            <div><strong>٣. العب ورتّب</strong><span>مطابقة + جمل</span></div>
          </button>
          <button class="quick-card" data-jump="quiz">
            <div class="quick-icon">🎯</div>
            <div><strong>٤. اختبر نفسك</strong><span>أسئلة الكتاب</span></div>
          </button>
        </div>
      </div>
    `;

    const alphaBtn = el.querySelector('#open-alpha-from-l1');
    if (alphaBtn) alphaBtn.onclick = () => navigate('alphabet');
    el.querySelectorAll('[data-jump]').forEach(b => {
      b.onclick = () => {
        currentTab = b.getAttribute('data-jump');
        render();
      };
    });
  }

  // ---- Tab 2: Vocabulary & Flashcards ----
  function renderLessonVocab(el, lesson) {
    const words = lesson.vocab || [];
    const cats = ['all', ...Array.from(new Set(words.map(w => w.cat).filter(Boolean)))];

    const filtered = words.filter(w => {
      if (vocabCat !== 'all' && w.cat !== vocabCat) return false;
      if (vocabQuery.trim()) {
        const q = vocabQuery.trim().toLowerCase();
        return (
          (w.fa || '').includes(q) ||
          (w.ar || '').includes(q) ||
          (w.ar_pron || '').includes(q) ||
          (w.tr || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    el.innerHTML = `
      <div class="toolbar-row">
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm ${vocabMode === 'grid' ? 'btn-primary' : 'btn-secondary'}" id="vmode-grid">📋 عرض البطاقات</button>
          <button class="btn btn-sm ${vocabMode === 'cards' ? 'btn-primary' : 'btn-secondary'}" id="vmode-cards">🃏 وضع الحفظ التفاعلي</button>
        </div>
        ${vocabMode === 'grid' ? `<input class="search-input" style="max-width:280px;padding:8px 13px" id="lesson-vocab-search" placeholder="ابحث داخل الدرس…" value="${esc(vocabQuery)}" />` : ''}
      </div>

      ${vocabMode === 'grid' ? `
        <div class="filter-pills" style="margin-bottom:16px">
          ${cats.map(c => `
            <button class="pill ${vocabCat === c ? 'active' : ''}" data-cat="${esc(c)}">
              ${c === 'all' ? `الكل (${words.length})` : esc(c)}
            </button>
          `).join('')}
        </div>

        <div class="vocab-grid">
          ${filtered.map(w => renderVocabCardHTML(w, lesson.id)).join('')}
        </div>
        ${!filtered.length ? `<div class="empty-state"><div class="big-ico">🔎</div>لا توجد كلمات مطابقة لبحثك.</div>` : ''}
      ` : `<div id="inline-flashcards"></div>`}
    `;

    el.querySelector('#vmode-grid').onclick = () => { vocabMode = 'grid'; renderLessonVocab(el, lesson); };
    el.querySelector('#vmode-cards').onclick = () => {
      vocabMode = 'cards';
      fcDeck = shuffle(words.map(w => ({ ...w, lessonId: lesson.id })));
      fcIndex = 0;
      fcFlipped = false;
      fcKnownCount = 0;
      renderLessonVocab(el, lesson);
    };

    const searchInput = el.querySelector('#lesson-vocab-search');
    if (searchInput) {
      searchInput.oninput = (e) => {
        vocabQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderLessonVocab(el, lesson);
        const again = el.querySelector('#lesson-vocab-search');
        if (again) { again.focus(); again.setSelectionRange(pos, pos); }
      };
    }

    el.querySelectorAll('[data-cat]').forEach(btn => {
      btn.onclick = () => {
        vocabCat = btn.getAttribute('data-cat');
        renderLessonVocab(el, lesson);
      };
    });

    if (vocabMode === 'grid') {
      bindVocabCardEvents(el, () => renderLessonVocab(el, lesson));
    } else {
      renderFlashcardWidget(el.querySelector('#inline-flashcards'), () => {
        fcDeck = shuffle(words.map(w => ({ ...w, lessonId: lesson.id })));
        fcIndex = 0;
        fcFlipped = false;
        fcKnownCount = 0;
        renderLessonVocab(el, lesson);
      });
    }
  }

  function renderVocabCardHTML(w, lessonId, showLessonBadge = false) {
    const k = wordKey(lessonId, w.fa);
    const isMastered = !!state.mastered[k];
    const isFav = !!state.favorites[k];
    return `
      <article class="vocab-card ${isMastered ? 'mastered' : ''}">
        <div class="vocab-top">
          <span class="vocab-emoji">${esc(w.emoji || '✨')}</span>
          <span class="vocab-cat">${showLessonBadge ? `د${lessonId} • ` : ''}${esc(w.cat || 'مفردات')}</span>
        </div>
        <div class="vocab-fa">${esc(w.fa)}</div>
        <div class="pron-line">
          ${w.ar_pron ? `<span class="ar-pron">${esc(w.ar_pron)}</span>` : ''}
          ${w.tr ? `<span class="latin-pron">${esc(w.tr)}</span>` : ''}
        </div>
        <div class="vocab-ar">${esc(w.ar)}</div>
        <div class="vocab-actions">
          <button class="mini-btn" data-speak="${esc(w.fa)}" title="نطق عادي">🔊 نطق</button>
          <button class="mini-btn" data-speak-slow="${esc(w.fa)}" title="نطق بطيء">🐢</button>
          <button class="mini-btn ${isFav ? 'active-fav' : ''}" data-fav-lid="${lessonId}" data-fav-fa="${esc(w.fa)}" title="المفضلة">${isFav ? '⭐' : '☆'}</button>
          <button class="mini-btn ${isMastered ? 'active-ok' : ''}" data-master-lid="${lessonId}" data-master-fa="${esc(w.fa)}" style="margin-right:auto">
            ${isMastered ? '✅ محفوظة' : 'أحفظها'}
          </button>
        </div>
      </article>
    `;
  }

  function bindVocabCardEvents(container, onUpdate) {
    container.querySelectorAll('[data-speak]').forEach(btn => {
      btn.onclick = () => speakFarsi(btn.getAttribute('data-speak'), 0.92, btn);
    });
    container.querySelectorAll('[data-speak-slow]').forEach(btn => {
      btn.onclick = () => speakFarsi(btn.getAttribute('data-speak-slow'), 0.62, btn);
    });
    container.querySelectorAll('[data-fav-fa]').forEach(btn => {
      btn.onclick = () => {
        toggleFavorite(Number(btn.getAttribute('data-fav-lid')), btn.getAttribute('data-fav-fa'));
        if (onUpdate) onUpdate();
      };
    });
    container.querySelectorAll('[data-master-fa]').forEach(btn => {
      btn.onclick = () => {
        toggleMastered(Number(btn.getAttribute('data-master-lid')), btn.getAttribute('data-master-fa'));
        if (onUpdate) onUpdate();
      };
    });
  }

  // ---- Reusable 3D Flashcard Widget ----
  function renderFlashcardWidget(container, onRestart) {
    if (!fcDeck.length) {
      container.innerHTML = `<div class="empty-state"><div class="big-ico">🎉</div><h3>لا توجد بطاقات في هذه المجموعة!</h3><p>جرّب اختيار مجموعة أخرى أو درس آخر.</p></div>`;
      return;
    }

    if (fcIndex >= fcDeck.length) {
      playTone('win');
      launchConfetti();
      container.innerHTML = `
        <div class="panel result-card">
          <div style="font-size:3rem">🎉</div>
          <h2>أحسنت! أنهيت جولة البطاقات</h2>
          <p>أجبت «أعرفها» على <strong>${fcKnownCount}</strong> من أصل <strong>${fcDeck.length}</strong> بطاقة.</p>
          <button class="btn btn-primary" id="fc-restart-btn">🔄 ابدأ جولة جديدة</button>
        </div>
      `;
      container.querySelector('#fc-restart-btn').onclick = onRestart;
      return;
    }

    const card = fcDeck[fcIndex];
    const pct = Math.round(((fcIndex) / fcDeck.length) * 100);

    container.innerHTML = `
      <div class="flashcard-stage">
        <div class="fc-progress-row">
          <span>البطاقة <strong>${fcIndex + 1}</strong> من <strong>${fcDeck.length}</strong></span>
          <span>أعرفها: <strong>${fcKnownCount}</strong> ✅</span>
        </div>
        <div class="progress-track light-track">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>

        <div class="fc-scene">
          <div class="fc-card ${fcFlipped ? 'flipped' : ''}" id="fc-card-el">
            <div class="fc-face fc-front">
              <div class="fc-emoji">${esc(card.emoji || '✨')}</div>
              <div class="fc-word">${esc(card.fa)}</div>
              <div class="pron-line" style="justify-content:center">
                ${card.ar_pron ? `<span class="ar-pron">${esc(card.ar_pron)}</span>` : ''}
                ${card.tr ? `<span class="latin-pron">${esc(card.tr)}</span>` : ''}
              </div>
              <div style="display:flex;gap:8px;margin-top:8px">
                <button class="mini-btn" id="fc-speak-btn" type="button">🔊 استمع</button>
                <button class="mini-btn" id="fc-slow-btn" type="button">🐢 بطيء</button>
              </div>
              <div class="fc-hint">اضغط على البطاقة لرؤية المعنى بالعربية</div>
            </div>
            <div class="fc-face fc-back">
              <div class="fc-emoji">${esc(card.emoji || '✨')}</div>
              <div style="font-size:1.15rem;color:var(--primary);font-weight:800">${esc(card.fa)}</div>
              <div class="fc-word" style="font-size:2rem">${esc(card.ar)}</div>
              <div class="pron-line" style="justify-content:center">
                ${card.ar_pron ? `<span class="ar-pron">${esc(card.ar_pron)}</span>` : ''}
                ${card.tr ? `<span class="latin-pron">${esc(card.tr)}</span>` : ''}
              </div>
              <span class="vocab-cat">${esc(card.cat || 'مفردات')}</span>
            </div>
          </div>
        </div>

        <div class="fc-controls">
          <button class="btn fc-btn-again" id="fc-again-btn">🔁 أعدها لاحقاً</button>
          <button class="btn fc-btn-know" id="fc-know-btn">✅ أعرفها (+5 XP)</button>
        </div>
      </div>
    `;

    const cardEl = container.querySelector('#fc-card-el');
    cardEl.onclick = (e) => {
      if (e.target.closest('button')) return;
      fcFlipped = !fcFlipped;
      cardEl.classList.toggle('flipped', fcFlipped);
      playTone('tap');
    };
    container.querySelector('#fc-speak-btn').onclick = (e) => {
      e.stopPropagation();
      speakFarsi(card.fa, 0.92, e.currentTarget);
    };
    container.querySelector('#fc-slow-btn').onclick = (e) => {
      e.stopPropagation();
      speakFarsi(card.fa, 0.62, e.currentTarget);
    };
    container.querySelector('#fc-again-btn').onclick = () => {
      playTone('tap');
      // push a copy near the end if deck small
      if (fcDeck.length < 40) fcDeck.push(card);
      fcIndex++;
      fcFlipped = false;
      renderFlashcardWidget(container, onRestart);
    };
    container.querySelector('#fc-know-btn').onclick = () => {
      fcKnownCount++;
      const k = wordKey(card.lessonId, card.fa);
      if (!state.mastered[k]) {
        state.mastered[k] = true;
        addXP(5);
      } else {
        addXP(2);
      }
      playTone('ok');
      fcIndex++;
      fcFlipped = false;
      renderFlashcardWidget(container, onRestart);
    };
  }

  // ---- Tab 3: Phrases & Dialogues ----
  function renderLessonDialogues(el, lesson) {
    const phrases = lesson.phrases || [];
    const dialogues = lesson.dialogues || [];

    el.innerHTML = `
      ${dialogues.length ? `
        <div class="section-head">
          <div>
            <h2>💬 المحادثات التفاعلية</h2>
            <p>اضغط على أي فقاعة للاستماع • جرّب «تمثيل الأدوار» لتتدرّب على التحدث بنفسك!</p>
          </div>
        </div>
        ${dialogues.map((d, idx) => {
          const dKey = `${lesson.id}_${idx}`;
          const ds = dialogueStates[dKey] || { hideTr: false, roleplay: false };
          const speakers = [];
          return `
            <div class="dialogue-card" data-dkey="${dKey}">
              <div class="dialogue-head">
                <div>
                  <h4>${esc(d.title_ar || `محادثة ${idx + 1}`)}</h4>
                  <small>${esc(d.title_fa || '')}</small>
                </div>
                <div class="dialogue-controls">
                  <button class="mini-btn" data-play-dialogue="${idx}">▶️ تشغيل الكل</button>
                  <button class="mini-btn ${ds.hideTr ? 'active-ok' : ''}" data-toggle-tr="${dKey}">🙈 إخفاء الترجمة</button>
                  <button class="mini-btn ${ds.roleplay ? 'active-ok' : ''}" data-toggle-rp="${dKey}">🎭 تمثيل الأدوار</button>
                </div>
              </div>
              <div class="chat-stream ${ds.hideTr ? 'hide-tr' : ''} ${ds.roleplay ? 'roleplay' : ''}" id="chat-${idx}">
                ${(d.lines || []).map((line, lIdx) => {
                  const sp = line.sp || (lIdx % 2 === 0 ? 'المتحدث ١' : 'المتحدث ٢');
                  if (!speakers.includes(sp)) speakers.push(sp);
                  const side = speakers.indexOf(sp) % 2 === 0 ? 'side-a' : 'side-b';
                  return `
                    <div class="chat-bubble ${side}" data-line-fa="${esc(line.fa)}" data-chat-line="${idx}-${lIdx}">
                      <div class="chat-sp">
                        <span>${esc(sp)}</span>
                        <span>🔊</span>
                      </div>
                      <div class="chat-fa">${esc(line.fa)}</div>
                      <div class="pron-line">
                        ${line.ar_pron ? `<span class="ar-pron">${esc(line.ar_pron)}</span>` : ''}
                        ${line.tr ? `<span class="latin-pron">${esc(line.tr)}</span>` : ''}
                      </div>
                      <div class="chat-ar">${esc(line.ar)}</div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      ` : ''}

      ${phrases.length ? `
        <div class="panel">
          <h3>🗣️ أهم الجمل والأنماط في الدرس</h3>
          <div class="phrases-list">
            ${phrases.map(p => `
              <div class="phrase-row">
                <div class="phrase-text">
                  <div class="phrase-fa">${esc(p.fa)}</div>
                  <div class="pron-line">
                    ${p.ar_pron ? `<span class="ar-pron">${esc(p.ar_pron)}</span>` : ''}
                    ${p.tr ? `<span class="latin-pron">${esc(p.tr)}</span>` : ''}
                  </div>
                  <div class="phrase-ar">${esc(p.ar)}</div>
                </div>
                <div style="display:flex;gap:6px;flex-shrink:0">
                  <button class="mini-btn" data-speak="${esc(p.fa)}">🔊</button>
                  <button class="mini-btn" data-speak-slow="${esc(p.fa)}">🐢</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;

    el.querySelectorAll('.chat-bubble').forEach(b => {
      b.onclick = () => {
        b.classList.toggle('revealed');
        speakFarsi(b.getAttribute('data-line-fa'), 0.9, b);
      };
    });

    el.querySelectorAll('[data-toggle-tr]').forEach(btn => {
      btn.onclick = () => {
        const k = btn.getAttribute('data-toggle-tr');
        dialogueStates[k] = { ...(dialogueStates[k] || {}), hideTr: !(dialogueStates[k]?.hideTr) };
        renderLessonDialogues(el, lesson);
      };
    });

    el.querySelectorAll('[data-toggle-rp]').forEach(btn => {
      btn.onclick = () => {
        const k = btn.getAttribute('data-toggle-rp');
        dialogueStates[k] = { ...(dialogueStates[k] || {}), roleplay: !(dialogueStates[k]?.roleplay) };
        if (dialogueStates[k].roleplay) showToast('وضع تمثيل الأدوار: اقرأ الدور المموّه ثم اضغط عليه للتحقق!');
        renderLessonDialogues(el, lesson);
      };
    });

    el.querySelectorAll('[data-play-dialogue]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.getAttribute('data-play-dialogue'));
        const lines = dialogues[idx]?.lines || [];
        stopSpeaking();
        let cancelled = false;
        activeSpeechCancel = () => { cancelled = true; };
        let i = 0;
        function playNext() {
          if (cancelled || i >= lines.length) return;
          const bubble = el.querySelector(`[data-chat-line="${idx}-${i}"]`);
          document.querySelectorAll('.active-speaking').forEach(x => x.classList.remove('active-speaking'));
          if (bubble) bubble.classList.add('active-speaking');
          const text = lines[i].fa;
          i++;
          speakFarsi(text, 0.88, null, () => {
            if (!cancelled) setTimeout(playNext, 350);
          });
        }
        playNext();
      };
    });

    bindVocabCardEvents(el);
  }

  // ---- Tab 4: Grammar ----
  function renderLessonGrammar(el, lesson) {
    const items = lesson.grammar || [];
    if (!items.length) {
      el.innerHTML = `<div class="empty-state"><div class="big-ico">📐</div>لا توجد قواعد إضافية في هذا الدرس.</div>`;
      return;
    }
    el.innerHTML = items.map(g => `
      <article class="grammar-card">
        <h3>📐 ${esc(g.title_ar)}</h3>
        <p class="grammar-explain">${esc(g.explain_ar)}</p>
        ${(g.table && g.table.length) ? `
          <div class="table-wrap">
            <table class="grammar-table">
              <thead>
                <tr>${g.table[0].map(h => `<th>${esc(h)}</th>`).join('')}</tr>
              </thead>
              <tbody>
                ${g.table.slice(1).map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
        ${(g.examples && g.examples.length) ? `
          <div class="grammar-examples">
            ${g.examples.map(ex => `
              <div class="phrase-row">
                <div class="phrase-text">
                  <div class="phrase-fa">${esc(ex.fa)}</div>
                  <div class="pron-line">
                    ${ex.ar_pron ? `<span class="ar-pron">${esc(ex.ar_pron)}</span>` : ''}
                    ${ex.tr ? `<span class="latin-pron">${esc(ex.tr)}</span>` : ''}
                  </div>
                  <div class="phrase-ar">${esc(ex.ar)}</div>
                </div>
                <button class="mini-btn" data-speak="${esc(ex.fa)}">🔊</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </article>
    `).join('');

    bindVocabCardEvents(el);
  }

  // ---- Tab 5: Reading ----
  function renderLessonReading(el, lesson) {
    renderReadingList(el, lesson.reading || []);
  }

  function renderReadingList(el, readings) {
    if (!readings.length) {
      el.innerHTML = `<div class="empty-state"><div class="big-ico">📖</div>لا يوجد نص قراءة مستقل في هذا الدرس.</div>`;
      return;
    }
    el.innerHTML = readings.map((r, idx) => `
      <article class="reading-box">
        <div class="dialogue-head">
          <div>
            <h4>📖 ${esc(r.title_ar || 'نص القراءة')}</h4>
            <small>${esc(r.title_fa || '')}</small>
          </div>
          <div class="dialogue-controls">
            <button class="mini-btn" data-speak="${esc(r.fa)}">🔊 استماع للنص</button>
            <button class="mini-btn" data-speak-slow="${esc(r.fa)}">🐢 بطيء</button>
            <button class="mini-btn" data-toggle-read-tr="${idx}">👁️ الترجمة العربية</button>
          </div>
        </div>
        <div class="reading-fa">${esc(r.fa)}</div>
        <div class="reading-ar" id="read-tr-${idx}" style="display:none">${esc(r.ar)}</div>

        ${(r.questions && r.questions.length) ? `
          <h4 style="margin:16px 0 10px">❓ أسئلة الفهم والاستيعاب (اضغط لإظهار الإجابة)</h4>
          ${r.questions.map((q, qIdx) => `
            <div class="reading-q">
              <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
                <div>
                  <div style="font-weight:800;font-size:1.02rem">${qIdx + 1}. ${esc(q.fa)}</div>
                  <div style="font-size:0.86rem;color:var(--text-muted)">${esc(q.ar)}</div>
                </div>
                <button class="mini-btn" data-reveal-q="${idx}-${qIdx}">إظهار الجواب</button>
              </div>
              <div class="reading-ans" id="q-ans-${idx}-${qIdx}" style="display:none">
                ✅ ${esc(q.answer_fa)} ${q.answer_ar ? `— <span style="color:var(--text-muted);font-weight:500">${esc(q.answer_ar)}</span>` : ''}
              </div>
            </div>
          `).join('')}
        ` : ''}
      </article>
    `).join('');

    bindVocabCardEvents(el);
    el.querySelectorAll('[data-toggle-read-tr]').forEach(btn => {
      btn.onclick = () => {
        const box = el.querySelector(`#read-tr-${btn.getAttribute('data-toggle-read-tr')}`);
        if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
      };
    });
    el.querySelectorAll('[data-reveal-q]').forEach(btn => {
      btn.onclick = () => {
        const box = el.querySelector(`#q-ans-${btn.getAttribute('data-reveal-q')}`);
        if (box) {
          const showing = box.style.display !== 'none';
          box.style.display = showing ? 'none' : 'block';
          btn.textContent = showing ? 'إظهار الجواب' : 'إخفاء';
        }
      };
    });
  }

  // ---- Tab 6: Games (Match + Sentence Builder) ----
  function renderLessonGames(el, lesson) {
    const hasBuilder = (lesson.sentence_builder || []).length > 0;
    if (!hasBuilder && gameMode === 'builder') gameMode = 'match';

    el.innerHTML = `
      <div class="game-switcher">
        <button class="btn btn-sm ${gameMode === 'match' ? 'btn-primary' : 'btn-secondary'}" id="gmode-match">⚡ لعبة المطابقة السريعة</button>
        ${hasBuilder ? `<button class="btn btn-sm ${gameMode === 'builder' ? 'btn-primary' : 'btn-secondary'}" id="gmode-builder">🧩 رتّب الجملة (مرتب کنید)</button>` : ''}
      </div>
      <div id="game-stage"></div>
    `;

    el.querySelector('#gmode-match').onclick = () => {
      gameMode = 'match';
      matchState = null;
      renderLessonGames(el, lesson);
    };
    const bBtn = el.querySelector('#gmode-builder');
    if (bBtn) {
      bBtn.onclick = () => {
        gameMode = 'builder';
        builderState = null;
        renderLessonGames(el, lesson);
      };
    }

    const stage = el.querySelector('#game-stage');
    if (gameMode === 'match') renderMatchGame(stage, lesson.vocab || []);
    else renderSentenceBuilder(stage, lesson.sentence_builder || []);
  }

  function renderMatchGame(container, vocab) {
    if (vocab.length < 4) {
      container.innerHTML = `<div class="empty-state">لا توجد كلمات كافية للعبة المطابقة.</div>`;
      return;
    }
    if (!matchState) {
      const sample = shuffle(vocab).slice(0, Math.min(6, vocab.length));
      const tiles = shuffle([
        ...sample.map((w, i) => ({ id: `fa_${i}`, pair: i, side: 'fa', text: w.fa, sub: w.ar_pron || '' })),
        ...sample.map((w, i) => ({ id: `ar_${i}`, pair: i, side: 'ar', text: w.ar, sub: w.emoji || '' }))
      ]);
      matchState = { tiles, selected: null, matched: new Set(), mistakes: 0, startTime: Date.now() };
    }

    const totalPairs = matchState.tiles.length / 2;
    const isWin = matchState.matched.size === totalPairs;

    if (isWin) {
      const secs = Math.max(1, Math.round((Date.now() - matchState.startTime) / 1000));
      playTone('win');
      launchConfetti();
      addXP(20, 'إتمام لعبة المطابقة!');
      container.innerHTML = `
        <div class="panel result-card">
          <div style="font-size:3rem">🏆</div>
          <h2>رائع! طابقت جميع الكلمات!</h2>
          <p>الوقت: <strong>${secs} ثانية</strong> • الأخطاء: <strong>${matchState.mistakes}</strong></p>
          <button class="btn btn-primary" id="match-replay">🔄 جولة جديدة بكلمات أخرى</button>
        </div>
      `;
      container.querySelector('#match-replay').onclick = () => {
        matchState = null;
        renderMatchGame(container, vocab);
      };
      return;
    }

    container.innerHTML = `
      <div class="panel">
        <div class="toolbar-row" style="margin-bottom:12px">
          <div>
            <strong>⚡ طابق كل كلمة فارسية بمعناها العربي</strong>
            <div style="font-size:0.82rem;color:var(--text-muted)">المطابق: ${matchState.matched.size}/${totalPairs} • أخطاء: ${matchState.mistakes}</div>
          </div>
          <button class="btn btn-secondary btn-sm" id="match-new">🔄 تبديل الكلمات</button>
        </div>
        <div class="match-grid">
          ${matchState.tiles.map(t => {
            const isMatched = matchState.matched.has(t.pair);
            const isSel = matchState.selected && matchState.selected.id === t.id;
            return `
              <button class="match-tile ${isMatched ? 'matched' : ''} ${isSel ? 'selected' : ''}" data-tile-id="${t.id}" ${isMatched ? 'disabled' : ''}>
                <span>${esc(t.text)}</span>
                ${t.side === 'fa' && t.sub ? `<small class="pron-line" style="font-size:0.74rem;color:var(--primary)">${esc(t.sub)}</small>` : ''}
                ${t.side === 'ar' && t.sub ? `<small style="font-size:1.1rem">${esc(t.sub)}</small>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    container.querySelector('#match-new').onclick = () => {
      matchState = null;
      renderMatchGame(container, vocab);
    };

    container.querySelectorAll('[data-tile-id]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-tile-id');
        const tile = matchState.tiles.find(x => x.id === id);
        if (!tile || matchState.matched.has(tile.pair)) return;
        if (tile.side === 'fa') speakFarsi(tile.text, 0.95);

        if (!matchState.selected) {
          matchState.selected = tile;
          renderMatchGame(container, vocab);
          return;
        }
        if (matchState.selected.id === tile.id) {
          matchState.selected = null;
          renderMatchGame(container, vocab);
          return;
        }
        if (matchState.selected.pair === tile.pair && matchState.selected.side !== tile.side) {
          matchState.matched.add(tile.pair);
          matchState.selected = null;
          playTone('ok');
          renderMatchGame(container, vocab);
        } else {
          matchState.mistakes++;
          playTone('bad');
          btn.classList.add('wrong');
          const firstBtn = container.querySelector(`[data-tile-id="${matchState.selected.id}"]`);
          if (firstBtn) firstBtn.classList.add('wrong');
          matchState.selected = null;
          setTimeout(() => renderMatchGame(container, vocab), 380);
        }
      };
    });
  }

  function renderSentenceBuilder(container, items) {
    if (!items.length) {
      container.innerHTML = `<div class="empty-state">لا توجد تمارين ترتيب جمل هنا.</div>`;
      return;
    }
    if (!builderState) {
      builderState = { idx: 0, chosen: [], bank: shuffle(items[0].words_fa.map((w, i) => ({ w, i }))), status: null, score: 0 };
    }

    if (builderState.idx >= items.length) {
      playTone('win');
      launchConfetti();
      addXP(25, 'إتقان ترتيب الجمل الفارسية!');
      container.innerHTML = `
        <div class="panel result-card">
          <div style="font-size:3rem">🧩</div>
          <h2>ممتاز! أكملت جميع الجمل</h2>
          <p>أجبت بشكل صحيح على <strong>${builderState.score}</strong> من <strong>${items.length}</strong> جملة.</p>
          <button class="btn btn-primary" id="b-restart">🔄 أعد التدريب</button>
        </div>
      `;
      container.querySelector('#b-restart').onclick = () => {
        builderState = null;
        renderSentenceBuilder(container, items);
      };
      return;
    }

    const cur = items[builderState.idx];
    const usedIds = new Set(builderState.chosen.map(x => x.i));

    container.innerHTML = `
      <div class="builder-box">
        <div class="fc-progress-row">
          <span>الجملة <strong>${builderState.idx + 1}</strong> من <strong>${items.length}</strong></span>
          <span>رتّب الكلمات لتكوين الجملة الفارسية الصحيحة</span>
        </div>
        <div class="progress-track light-track" style="margin-bottom:16px">
          <div class="progress-fill" style="width:${Math.round((builderState.idx / items.length) * 100)}%"></div>
        </div>

        <div class="builder-target">🎯 المعنى المطلوب: ${esc(cur.ar)}</div>

        <div class="builder-slots" id="b-slots">
          ${builderState.chosen.length
            ? builderState.chosen.map((c, pos) => `<button class="word-chip in-slot" data-remove-pos="${pos}">${esc(c.w)}</button>`).join('')
            : `<span style="color:var(--text-muted);font-size:0.9rem">اضغط على الكلمات أدناه بالترتيب الصحيح…</span>`
          }
        </div>

        <div class="builder-bank">
          ${builderState.bank.map(item => `
            <button class="word-chip ${usedIds.has(item.i) ? 'used' : ''}" data-pick-id="${item.i}">${esc(item.w)}</button>
          `).join('')}
        </div>

        ${builderState.status === 'ok' ? `
          <div class="quiz-feedback ok" style="margin-bottom:14px">
            ✅ أحسنت! الجملة الصحيحة: <strong>${esc(cur.words_fa.join(' '))}</strong>
            <button class="mini-btn" style="margin-right:8px" data-speak="${esc(cur.words_fa.join(' '))}">🔊 استمع</button>
          </div>
        ` : ''}
        ${builderState.status === 'bad' ? `
          <div class="quiz-feedback no" style="margin-bottom:14px">
            ❌ الترتيب يحتاج تعديلاً! الجملة الصحيحة: <strong>${esc(cur.words_fa.join(' '))}</strong>
          </div>
        ` : ''}

        <div style="display:flex;gap:10px;flex-wrap:wrap">
          ${!builderState.status ? `
            <button class="btn btn-primary" id="b-check" ${builderState.chosen.length !== cur.words_fa.length ? 'disabled style="opacity:0.5"' : ''}>تحقّق من الإجابة</button>
            <button class="btn btn-secondary" id="b-clear">مسح</button>
          ` : `
            <button class="btn btn-primary" id="b-next">${builderState.idx + 1 < items.length ? 'الجملة التالية ←' : 'إنهاء وعرض النتيجة'}</button>
          `}
        </div>
      </div>
    `;

    bindVocabCardEvents(container);

    container.querySelectorAll('[data-pick-id]').forEach(btn => {
      btn.onclick = () => {
        if (builderState.status) return;
        const id = Number(btn.getAttribute('data-pick-id'));
        const item = builderState.bank.find(x => x.i === id);
        if (item) {
          builderState.chosen.push(item);
          playTone('tap');
          renderSentenceBuilder(container, items);
        }
      };
    });

    container.querySelectorAll('[data-remove-pos]').forEach(btn => {
      btn.onclick = () => {
        if (builderState.status) return;
        const pos = Number(btn.getAttribute('data-remove-pos'));
        builderState.chosen.splice(pos, 1);
        renderSentenceBuilder(container, items);
      };
    });

    const clearBtn = container.querySelector('#b-clear');
    if (clearBtn) clearBtn.onclick = () => { builderState.chosen = []; renderSentenceBuilder(container, items); };

    const checkBtn = container.querySelector('#b-check');
    if (checkBtn) {
      checkBtn.onclick = () => {
        const userSent = builderState.chosen.map(x => x.w).join(' ').trim();
        const correctSent = cur.words_fa.join(' ').trim();
        if (userSent === correctSent) {
          builderState.status = 'ok';
          builderState.score++;
          playTone('ok');
          speakFarsi(correctSent, 0.9);
        } else {
          builderState.status = 'bad';
          playTone('bad');
        }
        renderSentenceBuilder(container, items);
      };
    }

    const nextBtn = container.querySelector('#b-next');
    if (nextBtn) {
      nextBtn.onclick = () => {
        builderState.idx++;
        if (builderState.idx < items.length) {
          builderState.chosen = [];
          builderState.status = null;
          builderState.bank = shuffle(items[builderState.idx].words_fa.map((w, i) => ({ w, i })));
        }
        renderSentenceBuilder(container, items);
      };
    }
  }

  // ---- Tab 7: Quiz (Reusable for Lessons & Final Exam) ----
  function renderLessonQuiz(el, lesson) {
    renderQuizEngine(el, lesson.quiz || [], String(lesson.id), `اختبار الدرس ${lesson.id}: ${lesson.title_ar}`);
  }

  function renderQuizEngine(container, questions, scoreKey, title) {
    if (!questions.length) {
      container.innerHTML = `<div class="empty-state">لا توجد أسئلة اختبار متاحة حالياً.</div>`;
      return;
    }
    if (!quizState || quizState.key !== scoreKey) {
      quizState = { key: scoreKey, list: shuffle(questions), idx: 0, score: 0, picked: null };
    }

    if (quizState.idx >= quizState.list.length) {
      const pct = Math.round((quizState.score / quizState.list.length) * 100);
      const prevBest = state.quizScores[scoreKey] || 0;
      if (pct > prevBest) {
        state.quizScores[scoreKey] = pct;
        saveState();
      }
      if (pct >= 80) {
        playTone('win');
        launchConfetti();
        addXP(scoreKey === 'exam' ? 80 : 35, `تفوّقت في ${title}!`);
      } else {
        addXP(15, `أكملت ${title}`);
      }

      container.innerHTML = `
        <div class="quiz-box result-card">
          <div style="font-size:3.2rem">${pct >= 80 ? '🏆' : pct >= 60 ? '🌟' : '💪'}</div>
          <h2>${pct >= 80 ? 'ممتاز جداً! أتقنت هذا الجزء!' : pct >= 60 ? 'عمل رائع! استمر في التقدّم' : 'بداية جيدة! راجع البطاقات وحاول مجدداً'}</h2>
          <div class="result-score">${pct}%</div>
          <p>أجبت بشكل صحيح على <strong>${quizState.score}</strong> من <strong>${quizState.list.length}</strong> سؤالاً.</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px">
            <button class="btn btn-primary" id="q-retry">🔄 أعد الاختبار</button>
            ${scoreKey !== 'exam' && Number(scoreKey) < 10 ? `<button class="btn btn-accent" id="q-next-lesson">انتقل للدرس ${Number(scoreKey) + 1} ←</button>` : ''}
          </div>
        </div>
      `;
      container.querySelector('#q-retry').onclick = () => {
        quizState = null;
        renderQuizEngine(container, questions, scoreKey, title);
      };
      const nl = container.querySelector('#q-next-lesson');
      if (nl) nl.onclick = () => navigate('lesson', { lessonId: Number(scoreKey) + 1, tab: 'overview' });
      return;
    }

    const q = quizState.list[quizState.idx];
    const pct = Math.round((quizState.idx / quizState.list.length) * 100);
    const letters = ['أ', 'ب', 'ج', 'د'];

    container.innerHTML = `
      <div class="quiz-box">
        <div class="fc-progress-row">
          <span>السؤال <strong>${quizState.idx + 1}</strong> من <strong>${quizState.list.length}</strong></span>
          <span>النقاط الصحيحة: <strong>${quizState.score}</strong></span>
        </div>
        <div class="progress-track light-track" style="margin-bottom:18px">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>

        ${q.q_fa ? `
          <div class="quiz-q-fa">
            <span>${esc(q.q_fa)}</span>
            <button class="mini-btn" data-speak="${esc(q.q_fa)}">🔊</button>
          </div>
        ` : ''}
        <p class="quiz-q-ar">${esc(q.q_ar)}</p>

        <div class="quiz-options">
          ${(q.options || []).map((opt, idx) => {
            let cls = '';
            if (quizState.picked !== null) {
              if (idx === q.answer) cls = 'correct';
              else if (idx === quizState.picked) cls = 'wrong';
            }
            return `
              <button class="quiz-opt ${cls}" data-opt="${idx}" ${quizState.picked !== null ? 'disabled' : ''}>
                <span style="width:28px;height:28px;border-radius:9px;background:var(--bg-subtle);display:grid;place-items:center;font-size:0.84rem;flex-shrink:0">${letters[idx] || idx + 1}</span>
                <span>${esc(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${quizState.picked !== null ? `
          <div class="quiz-feedback ${quizState.picked === q.answer ? 'ok' : 'no'}">
            ${quizState.picked === q.answer ? '✅ إجابة صحيحة!' : `❌ الإجابة الصحيحة هي: ${esc(q.options[q.answer])}`}
            ${q.explain_ar ? `<div style="margin-top:4px;font-weight:500">${esc(q.explain_ar)}</div>` : ''}
          </div>
          <button class="btn btn-primary btn-block" style="margin-top:14px" id="q-next-btn">
            ${quizState.idx + 1 < quizState.list.length ? 'السؤال التالي ←' : 'عرض النتيجة النهائية 🏆'}
          </button>
        ` : ''}
      </div>
    `;

    bindVocabCardEvents(container);

    container.querySelectorAll('[data-opt]').forEach(btn => {
      btn.onclick = () => {
        if (quizState.picked !== null) return;
        const idx = Number(btn.getAttribute('data-opt'));
        quizState.picked = idx;
        if (idx === q.answer) {
          quizState.score++;
          playTone('ok');
        } else {
          playTone('bad');
        }
        renderQuizEngine(container, questions, scoreKey, title);
      };
    });

    const nextBtn = container.querySelector('#q-next-btn');
    if (nextBtn) {
      nextBtn.onclick = () => {
        quizState.idx++;
        quizState.picked = null;
        renderQuizEngine(container, questions, scoreKey, title);
      };
    }
  }

  // =========================================================
  // 3. ALPHABET & VOWELS STUDIO
  // =========================================================
  function renderAlphabet(root) {
    const l1 = course.lessons[0] || {};
    const letters = l1.alphabet || [];
    const vowels = l1.vowels || [];
    const cur = letters[selectedAlphaIdx] || letters[0];

    root.innerHTML = `
      <div class="section-head">
        <div>
          <h2>🔤 استوديو الأبجدية والأصوات الفارسية</h2>
          <p>تتشارك الفارسية مع العربية ٢٨ حرفاً، وتزيد عليها ٤ حروف فقط: <strong style="color:var(--accent)">پ • چ • ژ • گ</strong></p>
        </div>
      </div>

      ${cur ? `
        <div class="alpha-detail">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
            <div style="display:flex;align-items:center;gap:14px">
              <div style="width:68px;height:68px;border-radius:20px;background:var(--primary-light);color:var(--primary);display:grid;place-items:center;font-size:2.6rem;font-weight:900">${esc(cur.letter)}</div>
              <div>
                <h3 style="margin:0;font-size:1.3rem">${esc(cur.name_ar)} <span style="color:var(--primary)">(${esc(cur.name_fa)})</span> ${cur.is_unique ? '<span class="lesson-num" style="background:var(--accent-light);color:var(--accent)">حرف فارسي خاص</span>' : ''}</h3>
                <div class="pron-line" style="margin-top:4px">
                  <span class="ar-pron">النطق: ${esc(cur.ar_pron || cur.sound)}</span>
                  <span class="latin-pron">/${esc(cur.sound)}/</span>
                </div>
              </div>
            </div>
            <div style="display:flex;gap:8px">
              <button class="btn btn-primary btn-sm" data-speak="${esc(cur.example_fa || cur.letter)}">🔊 اسمع المثال: ${esc(cur.example_fa)}</button>
            </div>
          </div>

          <div class="forms-strip">
            ${['منفصل', 'أول الكلمة', 'وسط الكلمة', 'آخر الكلمة'].map((lbl, idx) => `
              <div class="form-box">
                <strong>${esc((cur.forms && cur.forms[idx]) || cur.letter)}</strong>
                <span>${lbl}</span>
              </div>
            `).join('')}
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:var(--surface-2);padding:12px 14px;border-radius:14px;border:1px solid var(--border)">
            <div>
              <strong>مثال:</strong> <span style="font-size:1.18rem;font-weight:800;color:var(--primary)">${esc(cur.example_fa)}</span> — ${esc(cur.example_ar)}
            </div>
            <div style="font-size:0.88rem;color:var(--text-muted)">${esc(cur.note_ar || '')}</div>
          </div>
        </div>
      ` : ''}

      <div class="alpha-grid" style="margin-bottom:28px">
        ${letters.map((lt, idx) => `
          <button class="alpha-tile ${lt.is_unique ? 'unique-fa' : ''} ${idx === selectedAlphaIdx ? 'selected' : ''}" data-alpha-idx="${idx}">
            ${lt.is_unique ? '<span class="alpha-badge">فارسي</span>' : ''}
            <div class="alpha-char">${esc(lt.letter)}</div>
            <div class="alpha-name">${esc(lt.name_fa)} • ${esc(lt.sound)}</div>
          </button>
        `).join('')}
      </div>

      ${vowels.length ? `
        <div class="panel">
          <h3>🎵 الأصوات والحركات الستة في الفارسية (آواها)</h3>
          <p style="margin-top:0;color:var(--text-muted);font-size:0.9rem">أهم سر لإتقان النطق الفارسي للعرب هو التمييز بين «الفتحة/الكسرة/الضمة» الفارسية والمدود الطويلة (آ، او، ای).</p>
          <div class="vocab-grid">
            ${vowels.map(v => `
              <div class="vocab-card">
                <div class="vocab-top">
                  <span style="font-size:1.7rem;font-weight:900;color:var(--primary)">${esc(v.sign)}</span>
                  <span class="vocab-cat">${esc(v.name_ar)}</span>
                </div>
                <div class="pron-line">
                  <span class="ar-pron">${esc(v.ar_pron || v.sound)}</span>
                  <span class="latin-pron">/${esc(v.sound)}/</span>
                </div>
                <div style="font-size:0.86rem;color:var(--text-muted)">${esc(v.note_ar)}</div>
                <div class="vocab-ar" style="display:flex;justify-content:space-between;align-items:center">
                  <span>${esc(v.example_fa)} (${esc(v.example_ar)})</span>
                  <button class="mini-btn" data-speak="${esc(v.example_fa)}">🔊</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;

    root.querySelectorAll('[data-alpha-idx]').forEach(btn => {
      btn.onclick = () => {
        selectedAlphaIdx = Number(btn.getAttribute('data-alpha-idx'));
        const lt = letters[selectedAlphaIdx];
        if (lt) speakFarsi(lt.example_fa || lt.letter, 0.85);
        renderAlphabet(root);
      };
    });
    bindVocabCardEvents(root);
  }

  // =========================================================
  // 4. GLOBAL SEARCHABLE DICTIONARY
  // =========================================================
  function renderDictionary(root) {
    const all = getAllVocab();
    const q = dictQuery.trim().toLowerCase();

    const filtered = all.filter(w => {
      if (dictLesson !== 'all' && String(w.lessonId) !== dictLesson) return false;
      const k = wordKey(w.lessonId, w.fa);
      if (dictFilter === 'fav' && !state.favorites[k]) return false;
      if (dictFilter === 'todo' && state.mastered[k]) return false;
      if (dictFilter === 'done' && !state.mastered[k]) return false;
      if (q) {
        return (
          (w.fa || '').includes(q) ||
          (w.ar || '').includes(q) ||
          (w.ar_pron || '').includes(q) ||
          (w.tr || '').toLowerCase().includes(q) ||
          (w.cat || '').includes(q)
        );
      }
      return true;
    });

    root.innerHTML = `
      <div class="section-head">
        <div>
          <h2>📖 المعجم الشامل لكتاب «فارسی سطح اول»</h2>
          <p>ابحث بالعربية أو الفارسية أو النطق في جميع كلمات الدروس العشرة (${all.length} كلمة)</p>
        </div>
      </div>

      <div class="search-bar">
        <input class="search-input" id="dict-search" placeholder="ابحث عن كلمة بالعربية أو الفارسية (مثال: كتاب، ماء، سلام، آب)…" value="${esc(dictQuery)}" />
        <select class="select-input" id="dict-lesson-sel">
          <option value="all" ${dictLesson === 'all' ? 'selected' : ''}>كل الدروس (1–10)</option>
          ${course.lessons.map(l => `<option value="${l.id}" ${dictLesson === String(l.id) ? 'selected' : ''}>الدرس ${l.id}: ${esc(l.title_ar)}</option>`).join('')}
        </select>
      </div>

      <div class="filter-pills" style="margin-bottom:16px">
        <button class="pill ${dictFilter === 'all' ? 'active' : ''}" data-df="all">الكل (${filtered.length})</button>
        <button class="pill ${dictFilter === 'fav' ? 'active' : ''}" data-df="fav">⭐ المفضلة</button>
        <button class="pill ${dictFilter === 'todo' ? 'active' : ''}" data-df="todo">📌 قيد الحفظ</button>
        <button class="pill ${dictFilter === 'done' ? 'active' : ''}" data-df="done">✅ المحفوظة</button>
      </div>

      <div class="vocab-grid">
        ${filtered.slice(0, 120).map(w => renderVocabCardHTML(w, w.lessonId, true)).join('')}
      </div>
      ${filtered.length > 120 ? `<p style="text-align:center;color:var(--text-muted);margin-top:14px">يُعرض أول ١٢٠ نتيجة — ضيّق البحث أو اختر درساً محدداً لعرض الباقي.</p>` : ''}
      ${!filtered.length ? `<div class="empty-state"><div class="big-ico">📭</div>لا توجد نتائج مطابقة.</div>` : ''}
    `;

    const sInput = root.querySelector('#dict-search');
    sInput.oninput = (e) => {
      dictQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderDictionary(root);
      const again = root.querySelector('#dict-search');
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    };
    root.querySelector('#dict-lesson-sel').onchange = (e) => {
      dictLesson = e.target.value;
      renderDictionary(root);
    };
    root.querySelectorAll('[data-df]').forEach(btn => {
      btn.onclick = () => {
        dictFilter = btn.getAttribute('data-df');
        renderDictionary(root);
      };
    });
    bindVocabCardEvents(root, () => renderDictionary(root));
  }

  // =========================================================
  // 5. FLASHCARDS HUB
  // =========================================================
  function initFlashcardDeck(source) {
    fcDeckSource = source;
    const all = getAllVocab();
    let pool = [];
    if (source === 'fav') {
      pool = all.filter(w => state.favorites[wordKey(w.lessonId, w.fa)]);
    } else if (source === 'all_todo') {
      pool = all.filter(w => !state.mastered[wordKey(w.lessonId, w.fa)]);
      if (!pool.length) pool = all;
    } else if (source === 'all') {
      pool = all;
    } else {
      const lid = Number(source);
      pool = all.filter(w => w.lessonId === lid);
    }
    fcDeck = shuffle(pool).slice(0, 25);
    fcIndex = 0;
    fcFlipped = false;
    fcKnownCount = 0;
  }

  function renderFlashcardsHub(root) {
    root.innerHTML = `
      <div class="section-head">
        <div>
          <h2>🃏 مركز البطاقات التفاعلية</h2>
          <p>اختر المجموعة ودرّب ذاكرتك بسرعة — اضغط البطاقة لقلبها!</p>
        </div>
        <select class="select-input" id="fc-source-sel">
          <option value="all_todo" ${fcDeckSource === 'all_todo' ? 'selected' : ''}>📌 كلمات لم أحفظها بعد (٢٥ بطاقة)</option>
          <option value="fav" ${fcDeckSource === 'fav' ? 'selected' : ''}>⭐ كلماتي المفضلة</option>
          <option value="all" ${fcDeckSource === 'all' ? 'selected' : ''}>🎲 عشوائي من كل الكتاب (٢٥ بطاقة)</option>
          ${course.lessons.map(l => `<option value="${l.id}" ${fcDeckSource === String(l.id) ? 'selected' : ''}>الدرس ${l.id}: ${esc(l.title_ar)}</option>`).join('')}
        </select>
      </div>
      <div id="hub-fc-stage"></div>
    `;

    root.querySelector('#fc-source-sel').onchange = (e) => {
      initFlashcardDeck(e.target.value);
      renderFlashcardsHub(root);
    };

    renderFlashcardWidget(root.querySelector('#hub-fc-stage'), () => {
      initFlashcardDeck(fcDeckSource);
      renderFlashcardsHub(root);
    });
  }

  // =========================================================
  // 6. FINAL REVIEW & SAMPLE EXAM (خودآزمایی و نمونه امتحان)
  // =========================================================
  function renderExam(root) {
    const exam = course.exam || {};
    const best = state.quizScores.exam || 0;

    const tabs = [
      { id: 'quiz', label: `الامتحان التجريبي (${(exam.quiz || []).length})`, icon: '🏆' },
      { id: 'match_qa', label: 'ربط السؤال بالجواب', icon: '🔗' },
      { id: 'reading', label: `نصوص القراءة (${(exam.reading || []).length})`, icon: '📖' },
      { id: 'builder', label: 'رتّب الجمل', icon: '🧩' }
    ];

    root.innerHTML = `
      <div class="lesson-hero" style="border-color:var(--accent)">
        <div class="lesson-hero-main">
          <div class="lesson-hero-emoji" style="background:var(--accent-light)">🏆</div>
          <div>
            <h1>${esc(exam.title_ar || 'المراجعة الشاملة والامتحان النهائي')}</h1>
            <p class="lesson-hero-sub">${esc(exam.title_fa || 'خودآزمایی و نمونه امتحان')} • صفحات ١٢١ – ١٣١ من الكتاب</p>
            ${best ? `<div class="badge-row"><span class="status-pill ok">🏅 أفضل درجة مسجّلة: ${best}%</span></div>` : ''}
          </div>
        </div>
      </div>

      <div class="tabs-scroll">
        ${tabs.map(t => `
          <button class="tab-btn ${examTab === t.id ? 'active' : ''}" data-etab="${t.id}">
            <span>${t.icon}</span><span>${t.label}</span>
          </button>
        `).join('')}
      </div>

      <div id="exam-stage"></div>
    `;

    root.querySelectorAll('[data-etab]').forEach(btn => {
      btn.onclick = () => {
        examTab = btn.getAttribute('data-etab');
        quizState = null;
        builderState = null;
        qaMatchState = null;
        renderExam(root);
      };
    });

    const stage = root.querySelector('#exam-stage');
    if (examTab === 'quiz') {
      renderQuizEngine(stage, exam.quiz || [], 'exam', 'الامتحان النهائي الشامل');
    } else if (examTab === 'reading') {
      renderReadingList(stage, exam.reading || []);
    } else if (examTab === 'builder') {
      renderSentenceBuilder(stage, exam.sentence_builder || []);
    } else if (examTab === 'match_qa') {
      renderQAMatcher(stage, exam.matching_pairs || []);
    }
  }

  function renderQAMatcher(container, pairs) {
    if (!pairs.length) {
      container.innerHTML = `<div class="empty-state">لا توجد أزواج سؤال وجواب.</div>`;
      return;
    }
    if (!qaMatchState) {
      const sample = shuffle(pairs).slice(0, Math.min(6, pairs.length));
      qaMatchState = {
        questions: sample.map((p, i) => ({ id: i, text: p.q_fa, pron: p.q_ar_pron || '', ar: p.ar || '' })),
        answers: shuffle(sample.map((p, i) => ({ id: i, text: p.a_fa, pron: p.a_ar_pron || '' }))),
        selQ: null,
        matched: new Set()
      };
    }

    if (qaMatchState.matched.size === qaMatchState.questions.length) {
      playTone('win');
      launchConfetti();
      addXP(25, 'إتقان ربط المحادثات!');
      container.innerHTML = `
        <div class="panel result-card">
          <div style="font-size:3rem">🔗</div>
          <h2>ممتاز! ربطت جميع الأسئلة بأجوبتها الصحيحة</h2>
          <button class="btn btn-primary" id="qa-again">🔄 جولة جديدة</button>
        </div>
      `;
      container.querySelector('#qa-again').onclick = () => {
        qaMatchState = null;
        renderQAMatcher(container, pairs);
      };
      return;
    }

    container.innerHTML = `
      <div class="panel">
        <div class="toolbar-row">
          <strong>🔗 اختر السؤال من اليمين ثم اختر جوابه المناسب من اليسار</strong>
          <button class="btn btn-secondary btn-sm" id="qa-shuffle">🔄 جولة أخرى</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <div style="display:grid;gap:8px">
            <div style="font-size:0.8rem;color:var(--text-muted);font-weight:800">الأسئلة (پرسش)</div>
            ${qaMatchState.questions.map(q => `
              <button class="match-tile ${qaMatchState.matched.has(q.id) ? 'matched' : ''} ${qaMatchState.selQ === q.id ? 'selected' : ''}" data-qa-q="${q.id}" ${qaMatchState.matched.has(q.id) ? 'disabled' : ''}>
                <span style="font-size:0.95rem">${esc(q.text)}</span>
                ${q.pron ? `<small class="pron-line" style="font-size:0.74rem;color:var(--primary);font-weight:600">${esc(q.pron)}</small>` : ''}
              </button>
            `).join('')}
          </div>
          <div style="display:grid;gap:8px">
            <div style="font-size:0.8rem;color:var(--text-muted);font-weight:800">الأجوبة (پاسخ)</div>
            ${qaMatchState.answers.map(a => `
              <button class="match-tile ${qaMatchState.matched.has(a.id) ? 'matched' : ''}" data-qa-a="${a.id}" ${qaMatchState.matched.has(a.id) ? 'disabled' : ''}>
                <span style="font-size:0.95rem">${esc(a.text)}</span>
                ${a.pron ? `<small class="pron-line" style="font-size:0.74rem;color:var(--primary);font-weight:600">${esc(a.pron)}</small>` : ''}
              </button>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    container.querySelector('#qa-shuffle').onclick = () => {
      qaMatchState = null;
      renderQAMatcher(container, pairs);
    };

    container.querySelectorAll('[data-qa-q]').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.getAttribute('data-qa-q'));
        qaMatchState.selQ = id;
        const q = qaMatchState.questions.find(x => x.id === id);
        if (q) speakFarsi(q.text, 0.92);
        renderQAMatcher(container, pairs);
      };
    });

    container.querySelectorAll('[data-qa-a]').forEach(btn => {
      btn.onclick = () => {
        if (qaMatchState.selQ === null) {
          showToast('اختر سؤالاً أولاً من العمود الأيمن!');
          return;
        }
        const id = Number(btn.getAttribute('data-qa-a'));
        if (id === qaMatchState.selQ) {
          qaMatchState.matched.add(id);
          qaMatchState.selQ = null;
          playTone('ok');
          const matchedQ = qaMatchState.questions.find(x => x.id === id);
          if (matchedQ?.ar) showToast(`✅ ${matchedQ.ar}`);
          const a = qaMatchState.answers.find(x => x.id === id);
          if (a) speakFarsi(a.text, 0.92);
          renderQAMatcher(container, pairs);
        } else {
          playTone('bad');
          btn.classList.add('wrong');
          setTimeout(() => btn.classList.remove('wrong'), 400);
        }
      };
    });
  }

  // ---------- Global Chrome Listeners ----------
  function initChrome() {
    document.getElementById('brand-home').onclick = () => navigate('home');
    document.querySelectorAll('.nav-pill, .bnav-item').forEach(btn => {
      btn.onclick = () => navigate(btn.getAttribute('data-view'));
    });

    document.getElementById('toggle-theme-btn').onclick = () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveState();
    };

    document.getElementById('toggle-sound-btn').onclick = () => {
      state.soundFx = !state.soundFx;
      saveState();
      showToast(state.soundFx ? 'تم تفعيل المؤثرات الصوتية 🔊' : 'تم كتم المؤثرات الصوتية 🔇');
    };

    document.getElementById('toggle-pron-btn').onclick = () => {
      state.showPron = !state.showPron;
      saveState();
      showToast(state.showPron ? 'تم إظهار النطق المكتوب' : 'تم إخفاء النطق المكتوب لاختبار قراءتك!');
    };

    const closeModal = () => document.getElementById('tts-modal')?.classList.add('hidden');
    document.getElementById('close-tts-modal').onclick = closeModal;
    document.getElementById('tts-modal-ok').onclick = closeModal;
    document.getElementById('tts-modal').onclick = (e) => {
      if (e.target.id === 'tts-modal') closeModal();
    };
  }

  // ---------- Boot ----------
  function boot() {
    initChrome();
    if (window.COURSE_DATA && Array.isArray(window.COURSE_DATA.lessons)) {
      course = window.COURSE_DATA;
      updateHeaderUI();
      render();
    } else {
      document.getElementById('app').innerHTML = `
        <div class="empty-state">
          <div class="big-ico">⚠️</div>
          <h2>تعذّر تحميل بيانات المنهج</h2>
          <p>يرجى إعادة تحميل الصفحة.</p>
        </div>
      `;
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
