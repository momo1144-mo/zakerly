/* ذاكرلي — منطق التطبيق */
(function () {
  const D = window.ZK_DATA;
  const $ = (sel, el) => (el || document).querySelector(sel);
  const app = $('#app');

  /* ---------- التخزين المحلي (وضع تجريبي — يُستبدل بفايربيز عند توفر الإعدادات) ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem('zk_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { localStorage.setItem('zk_' + k, JSON.stringify(v)); },
  };

  /* علم بناء للتجربة المحلية فقط — يبقى false في نسخة الإنتاج المنشورة */
  const SHOW_DEMO_HINT = false;
  const DEV_LOCAL = ['localhost', '127.0.0.1', ''].includes(location.hostname) || location.protocol === 'file:';
  const FB_READY = !!(window.ZK_FIREBASE_CONFIG && window.ZK_FIREBASE_CONFIG.apiKey);

  /* ---------- تهيئة البيانات ---------- */
  function seed() {
    if (!store.get('codes')) {
      const codes = [];
      for (let i = 1; i <= 10; i++) codes.push({ code: 'ZAK-2026-' + String(1000 + i), used: false, email: null, usedAt: null });
      store.set('codes', codes);
    }
    if (!store.get('settings')) {
      store.set('settings', {
        provider: 'auto', // auto | gemini | groq | offline
        geminiKey: '', geminiModel: 'gemini-3.5-flash-lite',
        groqKey: '', groqModel: 'openai/gpt-oss-120b',
        // حدود الباقة المجانية (طلب/دقيقة، طلب/يوم) — تتأكد من صفحة المزود بعد إنشاء المفاتيح
        geminiRpm: 15, geminiRpd: 500,
        groqRpm: 30, groqRpd: 1000,
        adminPin: '1234',
        voiceEnabled: true,
      });
    }
    const _st0 = store.get('settings');
    if (_st0) {
      let _dirty = false;
      if (_st0.geminiModel === 'gemini-2.5-flash') { _st0.geminiModel = 'gemini-3.5-flash-lite'; if (!_st0.geminiRpm) { _st0.geminiRpm = 15; _st0.geminiRpd = 500; } _dirty = true; }
      if (_st0.groqModel === 'llama-3.1-8b-instant') { _st0.groqModel = 'openai/gpt-oss-120b'; if (!_st0.groqRpm) { _st0.groqRpm = 30; _st0.groqRpd = 1000; } _dirty = true; }
      if (_dirty) store.set('settings', _st0);
    }
    if (!store.get('questions')) store.set('questions', []);
    if (!store.get('quota')) store.set('quota', { day: '', gemini: { calls: 0, fails: 0, lastErr: '' }, groq: { calls: 0, fails: 0, lastErr: '' } });
    if (!store.get('users')) store.set('users', []);
    if (!store.get('progress')) store.set('progress', {});
  }
  seed();

  const session = () => store.get('session', null);
  const saveSession = (s) => store.set('session', s);

  /* ---------- الفترة التجريبية: أسبوعين من تفعيل الكود ---------- */
  const TRIAL_DAYS = 14;
  function trialStart(email) {
    const u = store.get('users', []).find(x => x.email === email);
    return u && u.trialStart ? u.trialStart : null;
  }
  function trialDaysLeft(email) {
    const t0 = trialStart(email);
    if (!t0) return 0;
    return Math.max(0, TRIAL_DAYS - Math.floor((Date.now() - t0) / 86400000));
  }
  function trialActive(email) { return trialDaysLeft(email) > 0; }
  function isPaid() { const u = session(); return u && u.plan !== 'free'; }
  function hasAccess() { const u = session(); return !!u && (isPaid() || trialActive(u.email)); }

  function toast(msg, kind) {
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    const m = String(msg).match(/<svg[\s\S]*?<\/svg>/);
    const text = m ? String(msg).replace(m[0], '').trim() : String(msg);
    t.innerHTML = (m ? m[0] : '') + '<span>' + text + '</span>';
    $('#toast-root').appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- الصوت ---------- */
  let speaking = false;
  function speak(text, btn) {
    const st = store.get('settings');
    if (!st.voiceEnabled) return toast('الصوت متوقف من لوحة الإدارة', 'err');
    const u = session();
    if (u && u.plan === 'free' && !trialActive(u.email)) return toast('الشرح بالصوت محتاج اشتراك <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a8 8 0 0 1 16 0"/><rect x="2.5" y="13.5" width="4.5" height="7" rx="2"/><rect x="17" y="13.5" width="4.5" height="7" rx="2"/></svg>', 'err');
    if (!('speechSynthesis' in window)) return toast('متصفحك مش بيدعم الصوت', 'err');
    if (speaking) { speechSynthesis.cancel(); speaking = false; if (btn) btn.classList.remove('playing'); if (btn) btn.innerHTML = '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19V5z"/><path d="M15 9.5a4 4 0 0 1 0 5"/><path d="M17.5 7a8 8 0 0 1 0 10"/></svg> اسمع الشرح'; return; }
    const ut = new SpeechSynthesisUtterance(text.replace(/<[^>]*>/g, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ''));
    ut.lang = 'ar-EG'; ut.rate = 0.95;
    const voices = speechSynthesis.getVoices();
    const ar = voices.find(v => v.lang.startsWith('ar'));
    if (ar) ut.voice = ar;
    ut.onend = ut.onerror = () => { speaking = false; if (btn) { btn.classList.remove('playing'); btn.innerHTML = '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19V5z"/><path d="M15 9.5a4 4 0 0 1 0 5"/><path d="M17.5 7a8 8 0 0 1 0 10"/></svg> اسمع الشرح'; } };
    speechSynthesis.speak(ut);
    speaking = true;
    if (btn) { btn.classList.add('playing'); btn.innerHTML = 'إيقاف'; }
  }

  function listen(onResult) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return toast('الميكروفون مش مدعوم في متصفحك', 'err');
    const r = new SR();
    r.lang = 'ar-EG'; r.interimResults = false;
    r.onresult = (e) => onResult(e.results[0][0].transcript);
    r.onerror = () => toast('مش قادر أسمعك، جرب تاني', 'err');
    r.start();
    toast('<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M8.5 21h7"/></svg> اتكلم دلوقتي...', 'ok');
  }

  /* ---------- الذكاء الاصطناعي: سلسلة المزودين ---------- */
  function tutorContext() {
    const u = session();
    const g = u ? D.GRADES.find(x => x.id === u.grade) : null;
    return { grade: g ? g.label : 'غير محدد', subject: u && u.subject ? D.SUBJECTS[u.subject].name : '' };
  }

  function systemPrompt() {
    const c = tutorContext();
    const u = session();
    let p = 'أنت "ذاكرلي"، مدرس خاص مصري ودود لطالب في ' + c.grade + (c.subject ? ' مادة ' + c.subject : '') +
      '. اشرح باللهجة المصرية البسيطة وبأمثلة من الحياة اليومية، والتزم بمنهج وزارة التربية والتعليم للعام الدراسي 2026/2027.' +
      ' خليك مشجع وإجاباتك قصيرة ومركزة، واستخدم الأرقام العربية. لو السؤال خارج المنهج جاوب باختصار وذكّر الطالب بالمنهج. ممنوع تستخدم إيموجي.';
    if (u && u.grade && u.subject) {
      const key = u.grade + ':' + u.subject;
      const titles = D.LESSON_TITLES[key] || [];
      if (titles.length) {
        p += '\n\nدروس ' + c.subject + ' للصف ده بالترتيب الرسمي (المصدر: مكتبة الوزارة 2026/2027):\n' + titles.map((t, i) => (i + 1) + '. ' + t).join('\n');
      }
      if (u.lesson) {
        p += '\n\nالطالب واقف دلوقتي على درس "' + u.lesson.title + '"' + (u.lesson.unit ? ' (' + u.lesson.unit + ')' : '') + '. ركّز شرحك على الدرس ده تحديدًا وجاوب على أسئلته فيه.';
        const ctt = lessonContent(u.grade, u.subject, u.lesson.title);
        if (ctt && ctt.explanation) p += '\n\nملخص الدرس المعتمد:\n' + ctt.explanation;
      }
    }
    return p;
  }

  /* عداد الاستخدام اليومي لكل مزود — بيتصفّر كل يوم */
  function quotaRec(p) {
    const today = new Date().toISOString().slice(0, 10);
    let q = store.get('quota');
    if (q.day !== today) q = { day: today, gemini: { calls: 0, fails: 0, lastErr: '' }, groq: { calls: 0, fails: 0, lastErr: '' } };
    return { q, rec: q[p] };
  }
  function quotaHit(p, ok, err) {
    const { q, rec } = quotaRec(p);
    if (ok) rec.calls++; else { rec.fails++; rec.lastErr = String(err || '').slice(0, 60); }
    store.set('quota', q);
  }
  function quotaExhausted(p) {
    const st = store.get('settings');
    const lim = p === 'gemini' ? st.geminiRpd : st.groqRpd;
    if (!lim) return false;
    return quotaRec(p).rec.calls >= lim;
  }

  async function askGemini(q, history) {
    const st = store.get('settings');
    if (!st.geminiKey) throw new Error('no-key');
    const contents = history.slice(-6).map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] }));
    contents.push({ role: 'user', parts: [{ text: q }] });
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + st.geminiModel + ':generateContent?key=' + st.geminiKey, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt() }] }, contents }),
    });
    if (!res.ok) throw new Error('gemini-' + res.status);
    const data = await res.json();
    return data.candidates[0].content.parts.map(p => p.text).join('');
  }

  async function askGroq(q, history) {
    const st = store.get('settings');
    if (!st.groqKey) throw new Error('no-key');
    const msgs = [{ role: 'system', content: systemPrompt() }]
      .concat(history.slice(-6).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text })))
      .concat([{ role: 'user', content: q }]);
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + st.groqKey },
      body: JSON.stringify(Object.assign({ model: st.groqModel, messages: msgs, max_tokens: 900 }, /^openai\/gpt-oss/.test(st.groqModel) ? { reasoning_effort: 'low' } : {})),
    });
    if (!res.ok) throw new Error('groq-' + res.status);
    const data = await res.json();
    return data.choices[0].message.content;
  }

  /* المحرك الداخلي: يشتغل بدون أي مفتاح */
  function askOffline(q) {
    const u = session();
    const norm = q.replace(/[؟?.,!أإآ]/g, m => (m === 'أ' || m === 'إ' || m === 'آ') ? 'ا' : '');
    let best = null, bestScore = 0;
    Object.keys(D.LESSON_TITLES).forEach(key => {
      const [g, s] = key.split(':');
      if (u && g !== u.grade) return;
      D.LESSON_TITLES[key].forEach(title => {
        const words = title.replace(/Unit \d+:/, '').split(/[\s:،]+/).filter(w => w.length > 2);
        let score = 0;
        words.forEach(w => { if (norm.includes(w)) score += w.length; });
        if (score > bestScore) { bestScore = score; best = { g, s, title }; }
      });
    });
    if (best) {
      const content = lessonContent(best.g, best.s, best.title);
      let out = 'ده قريب من درس "' + best.title + '" في ' + D.SUBJECTS[best.s].name + '.\n\n' + content.explanation;
      if (!D.LESSON_CONTENT[best.g + ':' + best.s + '|' + best.title]) out += '\n\nالشرح التفصيلي للدرس ده لسه بيتراجع، اسألني سؤال أدق جواه.';
      return out;
    }
    const c = tutorContext();
    return 'سؤال حلو! أنا المحرك الداخلي (الاحتياطي) وشغال من غير إنترنت للذكاء الاصطناعي. ' +
      'عشان أجاوبك أحسن، قولي اسم الدرس أو الوحدة من منهج ' + (c.subject || 'أي مادة') + ' للعام 2026/2027، ' +
      'أو اختار درس من صفحة المادة وأنا أشرحهولك كامل. \n\nلما الأدمن يضيف مفتاح Gemini أو Groq المجاني من لوحة الإدارة، هجاوب على أي سؤال مباشرة.';
  }

  async function askTutor(q, history) {
    const st = store.get('settings');
    // الذهبية: أولوية Gemini (أقوى نموذج) — غيرها: Groq الأسرع أولًا
    const preferred = isPaid() && session().plan === 'gold' ? ['gemini', 'groq', 'offline'] : ['groq', 'gemini', 'offline'];
    const chain = st.provider === 'auto' ? preferred : [st.provider, 'offline'];
    let lastErr = null;
    for (const p of chain) {
      try {
        if (p === 'gemini') {
          if (quotaExhausted('gemini')) continue;
          try { const t = await askGemini(q, history); quotaHit('gemini', true); return { text: t, via: 'Gemini' }; }
          catch (e) { quotaHit('gemini', false, e.message); throw e; }
        }
        if (p === 'groq') {
          if (quotaExhausted('groq')) continue;
          try { const t = await askGroq(q, history); quotaHit('groq', true); return { text: t, via: 'Groq' }; }
          catch (e) { quotaHit('groq', false, e.message); throw e; }
        }
        return { text: askOffline(q), via: 'المحرك الداخلي' };
      } catch (e) { lastErr = e; }
    }
    return { text: askOffline(q), via: 'المحرك الداخلي', err: lastErr && lastErr.message };
  }

  /* ---------- تسجيل السؤال للإحصائيات ---------- */
  function logQuestion(q) {
    const u = session(); if (!u) return;
    const qs = store.get('questions', []);
    qs.push({ q: q.slice(0, 120), grade: u.grade, subject: u.subject || 'general', ts: Date.now() });
    store.set('questions', qs.slice(-2000));
  }

  /* ---------- المحتوى ---------- */
  function lessonsFor(grade, subject) {
    return (D.LESSON_TITLES[grade + ':' + subject] || []).map((t, i) => ({ i: i + 1, title: t }));
  }
  function lessonContent(grade, subject, title) {
    const custom = store.get('lessons_override', {})[grade + ':' + subject + '|' + title];
    if (custom) return custom;
    const built = D.LESSON_CONTENT[grade + ':' + subject + '|' + title];
    if (built) return built;
    const g = D.GRADES.find(x => x.id === grade);
    return {
      unit: 'منهج ' + (g ? g.label : '') + ' — الترم الأول 2026/2027',
      summary: 'درس من منهج ' + D.SUBJECTS[subject].name + '.',
      explanation: 'درس "' + title + '" من منهج ' + D.SUBJECTS[subject].name + ' لـ' + (g ? g.label : '') + ' للعام الدراسي 2026/2027.\n' +
        'الشرح التفصيلي المكتوب للدرس ده بيتحضر، بس تقدر تسألني أي سؤال فيه من صندوق "اسأل ذاكرلي" تحت وأنا أشرحهولك خطوة بخطوة. ',
      quiz: [],
    };
  }

  /* ---------- الاشتراك ---------- */
  function plan() { const u = session(); return u ? (D.PLANS.find(p => p.id === u.plan) || D.PLANS[0]) : D.PLANS[0]; }
  function dailyLimitOk() {
    const u = session(); if (!u) return false;
    if (u.plan !== 'free' || trialActive(u.email)) return true;
    const today = new Date().toDateString();
    const key = 'quota_' + today;
    const used = store.get(key, 0);
    if (used >= 5) return false;
    store.set(key, used + 1);
    return true;
  }

  /* ================= الشاشات ================= */
  function header() {
    const u = session();
    return '<div class="topbar">' +
      '<div class="brand"><div class="logo"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 1.5 8 12 13l8.5-4.5V15"/><path d="M5.5 10.5V16c0 1.6 2.9 3 6.5 3s6.5-1.4 6.5-3v-5.5"/></svg></div><div>ذاكرلي<small>مدرسك الخاص 2026/2027</small></div></div>' +
      (u ? '<div class="row">' + (u.plan === 'free' ? '<span class="pill teal"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg> تجربة: ' + trialDaysLeft(u.email) + ' يوم</span>' : '<span class="pill">' + esc(plan().name) + '</span>') +
        '<a class="btn btn-ghost btn-sm" href="#/admin" title="لوحة الإدارة"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/></svg> الإدارة</a>' +
        '<button class="btn btn-ghost btn-sm" onclick="ZK.logout()">خروج</button></div>' : '') +
      '</div>';
  }

  function bottomnav(active) {
    const items = [
      ['home', '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 9-8 9 8"/><path d="M5.5 9.5V21h13V9.5"/><path d="M9.5 21v-6h5v6"/></svg>', 'الرئيسية'], ['tutor', '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="0.4" fill="currentColor"/><circle cx="15" cy="13" r="0.4" fill="currentColor"/><path d="M9 16.5h6"/></svg>', 'اسأل'], ['plans', '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg>', 'الباقات'], ['admin', '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/></svg>', 'الإدارة'],
    ];
    return '<nav class="bottomnav">' + items.map(([id, ic, l]) =>
      '<a href="#/' + id + '" class="' + (active === id ? 'on' : '') + '"><span class="ic">' + ic + '</span>' + l + '</a>').join('') + '</nav>';
  }

  /* --- بوابة الكود --- */
  function viewGate() {
    app.innerHTML =
      '<div class="float-shapes">' +
      '<span style="top:12%;inset-inline-start:6%;font-size:70px;color:#f5c451">أ</span>' +
      '<span style="top:8%;inset-inline-end:10%;font-size:56px;color:#3fa7f5;animation-delay:.8s">π</span>' +
      '<span style="bottom:16%;inset-inline-start:12%;font-size:48px;color:#e05c9a;animation-delay:1.6s">ABC</span>' +
      '<span style="bottom:10%;inset-inline-end:8%;font-size:64px;color:#2fbf8f;animation-delay:.4s">∑</span></div>' +
      '<div class="gate-hero"><h1>ذاكر<span>لي</span> <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 1.5 8 12 13l8.5-4.5V15"/><path d="M5.5 10.5V16c0 1.6 2.9 3 6.5 3s6.5-1.4 6.5-3v-5.5"/></svg></h1>' +
      '<p>مدرسك الخاص بالذكاء الاصطناعي — من أولى ابتدائي لتالتة إعدادي<br>مناهج العام الدراسي 2026/2027</p></div>' +
      '<div class="card gate-card">' +
      '<h3 class="center"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="4.5"/><path d="m11.5 10.5 8-8"/><path d="M17 5l2.5 2.5M14.5 7.5 17 10"/></svg> ادخل بكود الدعوة</h3>' +
      '<p class="muted small center mt8">الكود بيشتغل مرة واحدة بس مع إيميلك</p>' +
      '<form onsubmit="ZK.gate(event)">' +
      '<label class="lbl">كود الدعوة</label><input class="input" id="g-code" placeholder="ZAK-2026-XXXX" dir="ltr" style="text-align:center" autocomplete="off">' +
      '<label class="lbl">البريد الإلكتروني</label><input class="input" id="g-email" type="email" placeholder="you@example.com" dir="ltr" style="text-align:center">' +
      '<button class="btn btn-gold btn-block mt24" type="submit">ابدأ الرحلة <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5 14 9l6.5 2-6.5 2-2 6.5L10 13 3.5 11 10 9l2-6.5z"/></svg></button></form>' +
      (SHOW_DEMO_HINT || DEV_LOCAL ? '<p class="muted small center mt16">للتجربة استخدم: <b dir="ltr">ZAK-2026-1001</b>' + (FB_READY ? '' : ' · وضع تجريبي (فايربيز لسه) ') + '</p>' : '') +
      '<p class="center mt16"><a class="btn btn-ghost btn-sm" href="#/admin"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/></svg> دخول الإدارة</a></p></div>' +
      '<div class="feat-grid">' +
      '<div class="card feat"><div class="ic"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3A3 3 0 0 0 6 6.7 3.5 3.5 0 0 0 4 13.5 3.5 3.5 0 0 0 8 20a3 3 0 0 0 4 1V5a3 3 0 0 0-2.5-2z"/><path d="M14.5 3A3 3 0 0 1 18 6.7a3.5 3.5 0 0 1 2 6.8A3.5 3.5 0 0 1 16 20a3 3 0 0 1-4 1"/></svg></div><h3>شرح مبسّط</h3><p>باللهجة المصرية وأمثلة من حياتك</p></div>' +
      '<div class="card feat"><div class="ic"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19V5z"/><path d="M15 9.5a4 4 0 0 1 0 5"/><path d="M17.5 7a8 8 0 0 1 0 10"/></svg></div><h3>شرح بالصوت</h3><p>اسمع الدرس زي مدرس خاص بجد</p></div>' +
      '<div class="card feat"><div class="ic"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/></svg></div><h3>اختبارات</h3><p>أسئلة سريعة بعد كل درس</p></div>' +
      '<div class="card feat"><div class="ic"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17.5H6.5A2.5 2.5 0 0 0 4 22V4.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M9 7h7"/></svg></div><h3>منهجك بس</h3><p>محتوى صفّك للعام 2026/2027</p></div></div>';
  }

  window.ZK = window.ZK || {};
  ZK.gate = function (e) {
    e.preventDefault();
    const code = $('#g-code').value.trim().toUpperCase();
    const email = $('#g-email').value.trim().toLowerCase();
    if (!code || !email || !email.includes('@')) return toast('اكتب الكود والإيميل صح', 'err');
    const codes = store.get('codes', []);
    const found = codes.find(c => c.code === code);
    if (!found) return toast('الكود ده مش موجود <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6m0-6-6 6"/></svg>', 'err');
    if (found.used && found.email !== email) return toast('الكود ده اتستخدم قبل كده بإيميل تاني', 'err');
    if (!found.used) { found.used = true; found.email = email; found.usedAt = Date.now(); store.set('codes', codes); }
    let users = store.get('users', []);
    let user = users.find(x => x.email === email);
    if (!user) { user = { email, name: '', grade: null, plan: 'free', joined: Date.now(), trialStart: Date.now() }; users.push(user); store.set('users', users); }
    if (!user.trialStart) { user.trialStart = Date.now(); store.set('users', users); }
    saveSession({ email, grade: user.grade, plan: user.plan, name: user.name });
    toast('أهلًا بيك في ذاكرلي! <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8L12 3z"/></svg>', 'ok');
    location.hash = user.grade ? '#/home' : '#/onboarding';
  };

  ZK.logout = function () { store.set('session', null); location.hash = '#/'; };

  /* --- اختيار الصف --- */
  function viewOnboarding() {
    app.innerHTML = header() +
      '<div class="card"><h2 class="center"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 11.5V6a1.5 1.5 0 0 1 3 0v4V4.5a1.5 1.5 0 0 1 3 0V10V6a1.5 1.5 0 0 1 3 0v6.5l1.8-2a1.5 1.5 0 0 1 2.3 2l-3.4 4.5A7 7 0 0 1 11 21h-.5A6.5 6.5 0 0 1 4 14.5V8a1.5 1.5 0 0 1 3 0v3.5z"/></svg> نورت! إنت في أنهي صف؟</h2>' +
      '<p class="muted center small mt8">هنجهزلك منهج 2026/2027 بتاع صفّك بالظبط</p>' +
      '<div class="grade-grid mt24">' +
      D.GRADES.map(g => '<div class="grade-cell" onclick="ZK.pickGrade(\'' + g.id + '\')">' + g.label + '<div class="stage">' + (g.stage === 'primary' ? 'المرحلة الابتدائية' : 'المرحلة الإعدادية') + '</div></div>').join('') +
      '</div>' +
      '<label class="lbl">اسمك (اختياري)</label><input class="input" id="ob-name" placeholder="اكتب اسمك">' +
      '</div>';
  }

  ZK.pickGrade = function (gid) {
    const name = ($('#ob-name') || {}).value || '';
    const users = store.get('users', []);
    const s = session();
    const user = users.find(x => x.email === s.email);
    if (user) { user.grade = gid; if (name.trim()) user.name = name.trim(); store.set('users', users); }
    saveSession(Object.assign(s, { grade: gid, name: name.trim() || s.name }));
    toast('تمام! منهجك جاهز <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17.5H6.5A2.5 2.5 0 0 0 4 22V4.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M9 7h7"/></svg>', 'ok');
    location.hash = '#/home';
  };

  /* --- الرئيسية --- */
  function viewHome() {
    const u = session(); if (!u || !u.grade) { location.hash = '#/onboarding'; return; }
    const g = D.GRADES.find(x => x.id === u.grade);
    const subjects = D.GRADE_SUBJECTS[u.grade] || [];
    const prog = store.get('progress', {});
    const doneCount = Object.keys(prog).filter(k => k.startsWith(u.grade + ':') && prog[k].done).length;
    const totalLessons = subjects.reduce((a, s) => a + lessonsFor(u.grade, s).length, 0);
    const pct = totalLessons ? Math.round(doneCount / totalLessons * 100) : 0;
    app.innerHTML = header() +
      '<div class="card"><div class="row spread"><div>' +
      '<h2>أهلًا ' + esc(u.name || 'يا بطل') + ' <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 11.5V6a1.5 1.5 0 0 1 3 0v4V4.5a1.5 1.5 0 0 1 3 0V10V6a1.5 1.5 0 0 1 3 0v6.5l1.8-2a1.5 1.5 0 0 1 2.3 2l-3.4 4.5A7 7 0 0 1 11 21h-.5A6.5 6.5 0 0 1 4 14.5V8a1.5 1.5 0 0 1 3 0v3.5z"/></svg></h2>' +
      '<p class="muted small">' + g.label + ' · الترم الأول 2026/2027</p></div>' +
      '<span class="pill teal"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5s6 5.3 6 10.5a6 6 0 0 1-12 0c0-2.4 1.2-4.4 2.7-6 .3 1.3 1 2.3 2.3 3 .2-2.7.6-5.3 1-7.5z"/></svg> ' + doneCount + ' درس خلصته</span></div>' +
      (u.plan === 'free' ? '<div class="card mt16" style="padding:12px 16px;border-color:rgba(47,191,143,.35)"><div class="row spread"><span><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg> الفترة التجريبية المجانية</span><b class="gold-text">باقي ' + trialDaysLeft(u.email) + ' يوم من ' + TRIAL_DAYS + '</b></div><div class="meter mt8"><i style="width:' + Math.round(trialDaysLeft(u.email) / TRIAL_DAYS * 100) + '%"></i></div></div>' : '') +
      '<div class="progress-ring mt16"><div class="track"><div class="fill" style="width:' + pct + '%"></div></div><b class="gold-text">' + pct + '٪</b></div></div>' +
      '<h3 class="sec-title">موادّك</h3>' +
      '<div class="subj-grid">' +
      subjects.map(s => {
        const ls = lessonsFor(u.grade, s);
        const dn = ls.filter(l => prog[u.grade + ':' + s + '|' + l.title] && prog[u.grade + ':' + s + '|' + l.title].done).length;
        return '<div class="subj-card" style="--sc:' + D.SUBJECTS[s].color + '" onclick="ZK.go(\'#/subject/' + s + '\')">' +
          '<div class="em">' + D.SUBJECTS[s].emoji + '</div><h3>' + D.SUBJECTS[s].name + '</h3>' +
          '<p>' + ls.length + ' درس · خلصت ' + dn + '</p></div>';
      }).join('') + '</div>' +
      '<div class="card mt24 row spread"><div><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="0.4" fill="currentColor"/><circle cx="15" cy="13" r="0.4" fill="currentColor"/><path d="M9 16.5h6"/></svg> عندك سؤال؟</h3><p class="muted small">اسأل ذاكرلي في أي حاجة في المنهج</p></div>' +
      '<button class="btn btn-gold" onclick="ZK.go(\'#/tutor\')">اسأل دلوقتي</button></div>' +
      goldExtras(u, subjects, prog) +
      bottomnav('home');
  }

  /* مميزات الذهبية: خطة مذاكرة + تقرير ولي الأمر */
  function goldExtras(u, subjects, prog) {
    if (u.plan !== 'gold') {
      return '<div class="card mt16" style="border-style:dashed"><div class="row spread"><div>' +
        '<h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg> خطة مذاكرة + تقرير لولي الأمر</h3><p class="muted small">حصري للباقة الذهبية — الإدارة تقدر ترفع باقتك</p></div><span style="font-size:26px"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg></span></div></div>';
    }
    const days = ['السبت', 'الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس'];
    const plan = days.map((d, i) => ({ d, s: subjects[i % subjects.length], s2: subjects[(i + 2) % subjects.length] }));
    const report = subjects.map(s => {
      const ls = lessonsFor(u.grade, s);
      const dn = ls.filter(l => prog[u.grade + ':' + s + '|' + l.title] && prog[u.grade + ':' + s + '|' + l.title].done).length;
      return { s, pct: ls.length ? Math.round(dn / ls.length * 100) : 0 };
    });
    return '<div class="card mt16"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="16" rx="2.5"/><path d="M3.5 9.5h17"/><path d="M8 2.5v4M16 2.5v4"/></svg> خطة مذاكرة الأسبوع <span class="pill small">ذهبية <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg></span></h3>' +
      plan.map(p => '<div class="row spread mt8"><b style="width:70px">' + p.d + '</b><span class="small">' + D.SUBJECTS[p.s].emoji + ' ' + D.SUBJECTS[p.s].name + ' + ' + D.SUBJECTS[p.s2].name + '</span></div>').join('') +
      '<h3 class="mt24"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16h16"/><path d="M8.5 16v-5"/><path d="M13 16V8"/><path d="M17.5 16v-3"/></svg> تقرير ولي الأمر</h3>' +
      report.map(r => '<div class="bar-row"><div class="nm">' + D.SUBJECTS[r.s].name + '</div><div class="bar-track"><div class="bar-fill" style="width:' + r.pct + '%"></div></div><div class="ct">' + r.pct + '٪</div></div>').join('') + '</div>';
  };

  ZK.go = (h) => { location.hash = h; };

  /* --- صفحة مادة --- */
  function viewSubject(sid) {
    const u = session(); if (!u) { location.hash = '#/'; return; }
    u.subject = sid; saveSession(u);
    const s = D.SUBJECTS[sid];
    const ls = lessonsFor(u.grade, sid);
    const prog = store.get('progress', {});
    app.innerHTML = header() +
      '<div class="row mt8"><button class="btn btn-ghost btn-sm" onclick="ZK.go(\'#/home\')">→ رجوع</button>' +
      '<h2>' + s.emoji + ' ' + s.name + '</h2></div>' +
      '<p class="muted small mt8">' + (D.GRADES.find(g => g.id === u.grade) || {}).label + ' · الترم الأول 2026/2027 · ' + ls.length + ' درس</p>' +
      '<div class="mt16">' +
      ls.map(l => {
        const st = prog[u.grade + ':' + sid + '|' + l.title];
        return '<div class="lesson-item ' + (st && st.done ? 'done' : '') + '" onclick="ZK.go(\'#/lesson/' + sid + '/' + l.i + '\')">' +
          '<div class="num">' + (st && st.done ? '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5L19.5 7"/></svg>' : l.i) + '</div>' +
          '<div class="body"><h4>' + esc(l.title) + '</h4><div class="meta">' + (st && st.score != null ? 'الاختبار: ' + st.score + '٪' : 'اضغط للشرح') + '</div></div>' +
          '<span>‹</span></div>';
      }).join('') + '</div>' + bottomnav('');
  }

  /* --- صفحة درس --- */
  function viewLesson(sid, idx) {
    const u = session(); if (!u) { location.hash = '#/'; return; }
    const ls = lessonsFor(u.grade, sid);
    const l = ls[idx - 1]; if (!l) { location.hash = '#/subject/' + sid; return; }
    const c = lessonContent(u.grade, sid, l.title);
    const s = D.SUBJECTS[sid];
    app.innerHTML = header() +
      '<div class="row mt8"><button class="btn btn-ghost btn-sm" onclick="ZK.go(\'#/subject/' + sid + '\')">→ رجوع</button>' +
      '<span class="pill">' + s.emoji + ' ' + s.name + '</span></div>' +
      '<div class="card mt16">' +
      '<span class="pill gray small">' + esc(c.unit) + '</span>' +
      '<h2 class="mt8">' + esc(l.title) + '</h2>' +
      '<p class="muted mt8">' + esc(c.summary) + '</p>' +
      '<div class="row mt16 wrap">' +
      '<button class="voice-fab" id="speak-btn"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19V5z"/><path d="M15 9.5a4 4 0 0 1 0 5"/><path d="M17.5 7a8 8 0 0 1 0 10"/></svg> اسمع الشرح</button>' +
      '<button class="btn btn-ghost btn-sm" onclick="ZK.go(\'#/tutor\')"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="0.4" fill="currentColor"/><circle cx="15" cy="13" r="0.4" fill="currentColor"/><path d="M9 16.5h6"/></svg> اسأل عن الدرس</button></div></div>' +
      '<div class="card mt16 lesson-content"><p>' + esc(c.explanation).replace(/\n/g, '</p><p>') + '</p></div>' +
      (c.quiz && c.quiz.length ? quizHtml(c.quiz, u.grade, sid, l.title) : '') +
      '<div class="row mt16 spread">' +
      (idx > 1 ? '<button class="btn btn-ghost" onclick="ZK.go(\'#/lesson/' + sid + '/' + (idx - 1) + '\')">→ الدرس اللي قبله</button>' : '<span></span>') +
      (idx < ls.length ? '<button class="btn btn-gold" onclick="ZK.go(\'#/lesson/' + sid + '/' + (idx + 1) + '\')">الدرس اللي بعده ←</button>' : '') +
      '</div>' + bottomnav('');
    const sb = $('#speak-btn');
    if (sb) sb.onclick = () => speak(l.title + '. ' + c.summary + '. ' + c.explanation, sb);
  }

  function quizHtml(quiz, g, s, title) {
    return '<div class="card mt24"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/></svg> اختبر نفسك</h3><div class="mt16" id="quiz-box">' +
      quiz.map((q, qi) => '<div class="quiz-q" data-a="' + q.answer + '"><p style="font-weight:800;margin-bottom:10px">' + (qi + 1) + '. ' + esc(q.q) + '</p>' +
        q.options.map((o, oi) => '<button class="quiz-opt" onclick="ZK.quizAnswer(this,' + oi + ')">' + esc(o) + '</button>').join('') + '</div>').join('') +
      '</div><button class="btn btn-teal btn-block mt16 hidden" id="quiz-done" onclick="ZK.finishQuiz(\'' + g + '\',\'' + s + '\',\'' + esc(title) + '\')">شوف النتيجة <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 21V3.5"/><path d="M5.5 4h12.8l-2.6 4 2.6 4H5.5"/></svg></button></div>';
  }

  ZK.quizAnswer = function (btn, oi) {
    const q = btn.closest('.quiz-q');
    if (q.dataset.picked) return;
    q.dataset.picked = '1';
    const correct = +q.dataset.a;
    q.querySelectorAll('.quiz-opt').forEach((b, i) => { if (i === correct) b.classList.add('correct'); });
    if (oi !== correct) btn.classList.add('wrong');
    const all = document.querySelectorAll('.quiz-q');
    if ([...all].every(x => x.dataset.picked)) $('#quiz-done').classList.remove('hidden');
  };

  ZK.finishQuiz = function (g, s, title) {
    const all = [...document.querySelectorAll('.quiz-q')];
    const right = all.filter(q => +q.dataset.a === +[...q.querySelectorAll('.quiz-opt')].findIndex(b => b.classList.contains('correct') && b.classList.contains('correct')) || q.querySelector('.quiz-opt.correct')).length;
    // أبسط: نحسب الإجابات الصح من اختيار المستخدم
    let score = 0;
    all.forEach(q => { const pickedCorrect = q.querySelector('.quiz-opt.correct') && !q.querySelector('.quiz-opt.wrong'); if (pickedCorrect) score++; });
    const pct = Math.round(score / all.length * 100);
    const prog = store.get('progress', {});
    prog[g + ':' + s + '|' + title] = { done: true, score: pct };
    store.set('progress', prog);
    toast('نتيجتك: ' + pct + '٪ ' + (pct >= 70 ? '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8L12 3z"/></svg> ممتاز!' : '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8L12 3z"/></svg> راجع الدرس وجرب تاني'), pct >= 70 ? 'ok' : 'err');
    setTimeout(() => ZK.go('#/subject/' + s), 900);
  };

  /* --- المعلم الذكي --- */
  let chatHistory = [];
  function viewTutor() {
    const u = session(); if (!u) { location.hash = '#/'; return; }
    app.innerHTML = header() +
      '<div class="card"><div class="row spread"><h2><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="0.4" fill="currentColor"/><circle cx="15" cy="13" r="0.4" fill="currentColor"/><path d="M9 16.5h6"/></svg> اسأل ذاكرلي</h2><span class="pill teal" id="engine-pill">جاهز</span></div>' +
      '<p class="muted small mt8">' + (u.grade ? (D.GRADES.find(g => g.id === u.grade) || {}).label : '') + (u.subject ? ' · ' + D.SUBJECTS[u.subject].name : '') + ' · منهج 2026/2027</p></div>' +
      '<div class="chat-wrap mt16"><div class="chat-box" id="chat"></div>' +
      '<div class="chat-input">' +
      '<button class="btn btn-ghost btn-sm" id="mic-btn" title="اسأل بصوتك"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M8.5 21h7"/></svg></button>' +
      '<input class="input" id="chat-in" placeholder="اكتب سؤالك هنا...">' +
      '<button class="btn btn-gold btn-sm" id="send-btn">ابعت</button></div></div>' +
      bottomnav('tutor');
    renderChat();
    const send = () => {
      const inp = $('#chat-in');
      const q = inp.value.trim(); if (!q) return;
      inp.value = '';
      if (!dailyLimitOk()) { toast('خلصت أسئلة النهاردة في الباقة المجانية. طوّر باقتك <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg>', 'err'); return; }
      chatHistory.push({ role: 'user', text: q });
      logQuestion(q);
      renderChat(true);
      askTutor(q, chatHistory).then(r => {
        chatHistory.push({ role: 'bot', text: r.text, via: r.via });
        renderChat();
      });
    };
    $('#send-btn').onclick = send;
    $('#chat-in').onkeydown = (e) => { if (e.key === 'Enter') send(); };
    $('#mic-btn').onclick = () => listen((t) => { $('#chat-in').value = t; send(); });
  }

  function renderChat(typing) {
    const box = $('#chat');
    if (!chatHistory.length) {
      box.innerHTML = '<div class="chat-empty">' +
        '<div class="chat-empty-ic"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="0.4" fill="currentColor"/><circle cx="15" cy="13" r="0.4" fill="currentColor"/><path d="M9 16.5h6"/></svg></div>' +
        '<h3>أهلًا! أنا ذاكرلي، مدرسك الخاص</h3>' +
        '<p>اسألني في أي درس من منهجك بالمصري، وأنا أشرحهولك ببساطة.</p>' +
        '<div class="chat-sugg">' +
        '<button onclick="ZK.fillChat(this)">اشرحلي الدرس الأول في منهجي</button>' +
        '<button onclick="ZK.fillChat(this)">لخصلي أهم النقط في الدرس</button>' +
        '<button onclick="ZK.fillChat(this)">اختبرني أسئلة سريعة</button>' +
        '</div></div>';
      return;
    }
    box.innerHTML = chatHistory.map(m =>
      '<div class="msg ' + (m.role === 'user' ? 'user' : 'bot') + '">' +
      '<div class="who">' + (m.role === 'user' ? 'إنت' : 'ذاكرلي <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="0.4" fill="currentColor"/><circle cx="15" cy="13" r="0.4" fill="currentColor"/><path d="M9 16.5h6"/></svg>' + (m.via ? ' · ' + m.via : '')) + '</div>' + esc(m.text) +
      (m.role === 'bot' ? '<div class="actions"><button class="voice-fab" style="padding:6px 12px;font-size:12px" onclick="ZK.speakMsg(this)"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19V5z"/><path d="M15 9.5a4 4 0 0 1 0 5"/><path d="M17.5 7a8 8 0 0 1 0 10"/></svg> اسمع</button></div>' : '') +
      '</div>').join('') +
      (typing ? '<div class="msg bot"><div class="who">ذاكرلي بيفكر...</div><div class="typing"><i></i><i></i><i></i></div></div>' : '');
    box.scrollTop = box.scrollHeight;
  }

  ZK.fillChat = function (btn) {
    const inp = $('#chat-in');
    if (inp) { inp.value = btn.textContent.trim(); inp.focus(); }
  };

  ZK.speakMsg = function (btn) {
    const text = btn.closest('.msg').childNodes[1].textContent;
    speak(text, btn);
  };

  /* --- الباقات --- */
  function viewPlans() {
    const u = session(); if (!u) { location.hash = '#/'; return; }
    app.innerHTML = header() +
      '<h2 class="center"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg> باقات ذاكرلي</h2><p class="muted center small mt8">كل المميزات باشتراك — اختار اللي يناسبك</p>' +
      '<div class="plan-grid mt24">' +
      D.PLANS.map(p =>
        '<div class="card plan-card ' + (p.id === 'gold' ? 'hot' : '') + ' ' + (u.plan === p.id ? 'current' : '') + '">' +
        (p.id === 'gold' ? '<span class="pill">الأكثر تميزًا <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5 14 9l6.5 2-6.5 2-2 6.5L10 13 3.5 11 10 9l2-6.5z"/></svg></span>' : '') +
        '<h3 class="mt8">' + p.name + '</h3>' +
        '<div class="price" style="color:' + p.color + '">' + (p.price === 0 ? 'مجانًا' : p.price) + '</div>' +
        '<div class="muted small">' + p.period + '</div>' +
        '<ul>' + p.features.map(f => '<li>' + f + '</li>').join('') + '</ul>' +
        (u.plan === p.id ? '<button class="btn btn-ghost btn-block" disabled>باقتك الحالية <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5L19.5 7"/></svg></button>' :
          '<button class="btn btn-ghost btn-block" disabled>متاحة من الإدارة</button>') +
        '</div>').join('') + '</div>' +
      '<p class="muted small center mt24"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="8" width="17" height="4"/><rect x="5" y="12" width="14" height="9"/><path d="M12 8v13"/><path d="M12 8s-4.5.3-4.5-2.4C7.5 3.5 10.5 3.5 12 8zm0 0s4.5.3 4.5-2.4C16.5 3.5 13.5 3.5 12 8z"/></svg> كل طالب بياخد أسبوعين تجربة كاملة من تفعيل الكود. الاشتراك والترقية بيتموا من إدارة ذاكرلي بس — كلم الأدمن وهو يحوّل حسابك للفضية أو الذهبية.</p>' +
      bottomnav('plans');
  }

  ZK.subscribe = function (pid) {
    toast('الاشتراك بيتم من إدارة ذاكرلي — كلم الأدمن', 'err');
  };

  function providerMeter(p, label, rpd, rpm) {
    const rec = quotaRec(p).rec;
    const pct = rpd ? Math.min(100, Math.round(rec.calls / rpd * 100)) : 0;
    return '<div class="mt16"><div class="row spread"><span><b>' + esc(label) + '</b>' + (rpd ? ' <span class="muted small">حد مجاني: ' + rpd + ' طلب/يوم' + (rpm ? ' · ' + rpm + '/دقيقة' : '') + '</span>' : ' <span class="muted small">الحد لسه بيتأكد من المزود</span>') + '</span>' +
      '<span class="small">' + rec.calls + (rpd ? ' / ' + rpd : '') + ' طلب' + (rec.fails ? ' · <span style="color:var(--rose)">' + rec.fails + ' فشل</span>' : '') + '</span></div>' +
      '<div class="meter mt8"><i style="width:' + pct + '%"></i></div></div>';
  }

  /* --- لوحة الإدارة --- */
  let adminAuthed = false;
  function viewAdmin() {
    if (!adminAuthed) {
      app.innerHTML = header() +
        '<div class="card gate-card"><h3 class="center"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/></svg> لوحة الإدارة</h3>' +
        '<p class="muted small center mt8">منطقة خاصة بصاحب المنصة</p>' +
        '<form onsubmit="ZK.adminLogin(event)"><label class="lbl">الرقم السري</label>' +
        '<input class="input" id="adm-pin" type="password" inputmode="numeric" style="text-align:center" dir="ltr" placeholder="••••">' +
        '<button class="btn btn-gold btn-block mt16">دخول</button></form>' +
        '<p class="muted small center mt16">افتراضي: 1234 — غيّره من تبويب النماذج</p></div>' + bottomnav('admin');
      return;
    }
    app.innerHTML = header() +
      '<div class="row spread"><h2><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/></svg> لوحة الإدارة</h2><span class="pill ' + (FB_READY ? 'teal' : 'rose') + '">' + (FB_READY ? '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18.5h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 12 3.5 3.5 0 0 0 7 18.5z"/></svg> فايربيز متصل' : '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18.5h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 12 3.5 3.5 0 0 0 7 18.5z"/></svg> وضع محلي (فايربيز لسه)') + '</span></div>' +
      '<div class="admin-tabs mt16" id="adm-tabs">' +
      [['overview', 'نظرة عامة'], ['codes', 'الأكواد'], ['subs', 'الاشتراكات'], ['models', 'النماذج'], ['cloud', 'السحابة'], ['stats', 'الأكثر سؤالًا'], ['curr', 'المنهج']]
        .map(([id, l], i) => '<button class="' + (i === 0 ? 'on' : '') + '" data-tab="' + id + '" onclick="ZK.admTab(\'' + id + '\',this)">' + l + '</button>').join('') + '</div>' +
      '<div id="adm-body"></div>' + bottomnav('admin');
    admTab('overview');
  }

  ZK.adminLogin = function (e) {
    e.preventDefault();
    if ($('#adm-pin').value === store.get('settings').adminPin) { adminAuthed = true; viewAdmin(); }
    else toast('الرقم السري غلط', 'err');
  };

  ZK.admTab = function (tab, btn) {
    if (btn) { document.querySelectorAll('#adm-tabs button').forEach(b => b.classList.remove('on')); btn.classList.add('on'); }
    admTab(tab);
  };

  function admTab(tab) {
    const body = $('#adm-body'); if (!body) return;
    const codes = store.get('codes', []);
    const users = store.get('users', []);
    const subs = store.get('subs', []);
    const qs = store.get('questions', []);
    const st = store.get('settings');

    if (tab === 'overview') {
      body.innerHTML = '<div class="stat-grid">' +
        stat(users.length, 'طالب مسجل') + stat(codes.filter(c => c.used).length + '/' + codes.length, 'أكواد مستخدمة') +
        stat(qs.length, 'سؤال للمعلم') + stat(subs.filter(s => s.plan !== 'free').length, 'اشتراك مدفوع') +
        stat(D.PLANS.find(p => p.id === 'gold') ? subs.filter(s => s.plan === 'gold').length : 0, 'ذهبية <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg>') +
        stat(Object.keys(D.LESSON_TITLES).reduce((a, k) => a + D.LESSON_TITLES[k].length, 0), 'درس في المنصة') +
        '</div>' +
        '<div class="card mt24"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8z"/></svg> حالة النظام</h3>' +
        '<div class="mt16 row spread"><span>مزود الذكاء</span><b class="gold-text">' + ({ auto: 'تلقائي (مفاتيح ثم احتياطي)', gemini: 'Gemini', groq: 'Groq', offline: 'المحرك الداخلي' })[st.provider] + '</b></div>' +
        '<div class="mt8 row spread"><span>مفتاح Gemini</span><b>' + (st.geminiKey ? '<span class="dot dot-g"></span> موجود' : '<span class="dot dot-r"></span> مش موجود') + '</b></div>' +
        '<div class="mt8 row spread"><span>مفتاح Groq</span><b>' + (st.groqKey ? '<span class="dot dot-g"></span> موجود' : '<span class="dot dot-r"></span> مش موجود') + '</b></div>' +
        '<div class="mt8 row spread"><span>المحرك الداخلي (بدون مفتاح)</span><b><span class="dot dot-g"></span> جاهز دايمًا</b></div>' +
        '<div class="mt8 row spread"><span>الصوت</span><b>' + (st.voiceEnabled ? '<span class="dot dot-g"></span> شغال' : '<span class="dot dot-r"></span> متوقف') + '</b></div></div>';
    }

    if (tab === 'codes') {
      body.innerHTML = '<div class="card"><div class="row spread"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="4.5"/><path d="m11.5 10.5 8-8"/><path d="M17 5l2.5 2.5M14.5 7.5 17 10"/></svg> أكواد الدعوة</h3>' +
        '<button class="btn btn-gold btn-sm" onclick="ZK.genCodes()">+ ولّد 10 أكواد</button></div>' +
        '<p class="muted small mt8">كل كود بيشتغل مرة واحدة بس مع أول إيميل يدخل بيه</p>' +
        '<div class="mt16" style="overflow-x:auto"><table class="tbl"><tr><th>الكود</th><th>الحالة</th><th>الإيميل</th></tr>' +
        codes.map((c, i) => '<tr><td dir="ltr"><b>' + c.code + '</b></td><td>' + (c.used ? '<span class="pill rose">مستخدم</span>' : '<span class="pill teal">متاح</span>') + '</td><td dir="ltr" class="muted">' + (c.email || '—') + '</td></tr>').join('') +
        '</table></div></div>';
    }

    if (tab === 'subs') {
      body.innerHTML = '<div class="card"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg> الاشتراكات والتجربة</h3>' +
        '<p class="muted small mt8">كل طالب بياخد ' + TRIAL_DAYS + ' يوم تجربة مجانية من تفعيل الكود، وبعدها الحساب بيتقفل لحد ما يشترك.</p>' +
        (users.length ? '<div class="mt16" style="overflow-x:auto"><table class="tbl"><tr><th>الطالب</th><th>الصف</th><th>الباقة</th><th>التجربة</th><th>تغيير</th></tr>' +
          users.map(u => '<tr><td dir="ltr">' + esc(u.email) + '</td><td>' + ((D.GRADES.find(g => g.id === u.grade) || {}).short || '—') + '</td>' +
            '<td><span class="pill ' + (u.plan === 'free' ? 'gray' : u.plan === 'gold' ? '' : 'teal') + '">' + (D.PLANS.find(p => p.id === u.plan) || {}).name + '</span></td>' +
            '<td>' + (trialActive(u.email) ? '<span class="pill teal"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg> ' + trialDaysLeft(u.email) + ' يوم</span>' : (u.plan === 'free' ? '<span class="pill rose">انتهت <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg></span>' : '<span class="muted">—</span>')) + '</td>' +
            '<td><select class="input btn-sm" style="width:auto;padding:6px 10px" onchange="ZK.setPlan(\'' + esc(u.email) + '\',this.value)">' +
            D.PLANS.map(p => '<option value="' + p.id + '" ' + (u.plan === p.id ? 'selected' : '') + '>' + p.name + '</option>').join('') + '</select></td></tr>').join('') +
          '</table></div>' : '<p class="muted mt16">لسه مفيش طلاب مسجلين.</p>') + '</div>';
    }

    if (tab === 'models') {
      body.innerHTML = '<div class="card"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3A3 3 0 0 0 6 6.7 3.5 3.5 0 0 0 4 13.5 3.5 3.5 0 0 0 8 20a3 3 0 0 0 4 1V5a3 3 0 0 0-2.5-2z"/><path d="M14.5 3A3 3 0 0 1 18 6.7a3.5 3.5 0 0 1 2 6.8A3.5 3.5 0 0 1 16 20a3 3 0 0 1-4 1"/></svg> نماذج الذكاء الاصطناعي</h3>' +
        '<p class="muted small mt8">التعليمات: المفاتيح المجانية من <b dir="ltr">aistudio.google.com</b> (جيميني) و <b dir="ltr">console.groq.com</b> (جروك). لو مفيش مفاتيح أو خلصت، المحرك الداخلي بيشتغل تلقائيًا من غير أي مفتاح.</p>' +
        '<label class="lbl">وضع التشغيل</label>' +
        '<select class="input" id="m-provider">' +
        [['auto', 'تلقائي: جرب المفاتيح الأول ثم الاحتياطي'], ['gemini', 'Gemini فقط'], ['groq', 'Groq فقط'], ['offline', 'المحرك الداخلي فقط (بدون مفاتيح)']]
          .map(([v, l]) => '<option value="' + v + '" ' + (st.provider === v ? 'selected' : '') + '>' + l + '</option>').join('') + '</select>' +
        '<label class="lbl">مفتاح Gemini المجاني</label><input class="input" id="m-gemini" dir="ltr" placeholder="AIza..." value="' + esc(st.geminiKey) + '">' +
        '<label class="lbl">مفتاح Groq المجاني</label><input class="input" id="m-groq" dir="ltr" placeholder="gsk_..." value="' + esc(st.groqKey) + '">' +
        '<div class="card mt16" style="background:rgba(255,255,255,.03)"><h4 class="gold-text"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18"/><path d="M6 20v-6M11 20V9M16 20v-11M21 20V4"/></svg> استخدام النهاردة وحدود الباقة المجانية</h4>' +
        providerMeter('gemini', 'Gemini (' + st.geminiModel + ')', st.geminiRpd, st.geminiRpm) +
        providerMeter('groq', 'Groq (' + st.groqModel + ')', st.groqRpd, st.groqRpm) +
        '<div class="row mt16 wrap">' +
        '<div><label class="lbl">Gemini: حد اليوم (طلب)</label><input class="input" id="m-gemini-rpd" type="number" min="0" dir="ltr" style="max-width:120px" value="' + (st.geminiRpd || '') + '" placeholder="0"></div>' +
        '<div><label class="lbl">Gemini: حد الدقيقة</label><input class="input" id="m-gemini-rpm" type="number" min="0" dir="ltr" style="max-width:120px" value="' + (st.geminiRpm || '') + '" placeholder="0"></div>' +
        '<div><label class="lbl">Groq: حد اليوم (طلب)</label><input class="input" id="m-groq-rpd" type="number" min="0" dir="ltr" style="max-width:120px" value="' + (st.groqRpd || '') + '" placeholder="0"></div>' +
        '<div><label class="lbl">Groq: حد الدقيقة</label><input class="input" id="m-groq-rpm" type="number" min="0" dir="ltr" style="max-width:120px" value="' + (st.groqRpm || '') + '" placeholder="0"></div></div>' +
        '<p class="muted small mt16">لو حد النهاردة اتسجل، التطبيق بيوقف المزود ده تلقائيًا لآخر اليوم وبينقل للي بعده (Gemini ← Groq ← المحرك الداخلي) من غير ما الطالب يحس بأي خطأ.</p>' +
        '<p class="muted small mt8"><b>مهم عن زيادة السعة:</b> حصة جوجل المجانية بتتحسب على مستوى المشروع مش المفتاح، يعني مفاتيح زيادة من نفس المشروع مش بتزود السعة. وإنشاء حسابات كتير عشان تتخطى الحدود مخالف لشروط المزودين — ممنوع نعمله. الرافع الحقيقي للسعة هو المحرك الداخلي على جهاز الطالب (بيشتغل دايمًا بلا حدود) وإضافة مزودين مجانيين تانيين قدام.</p></div>' +
        '<div class="row mt16 wrap">' +
        '<button class="btn btn-gold" onclick="ZK.saveModels()"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h12l4 4v14H5V3z"/><path d="M8 3v5h8V3"/><rect x="8.5" y="13" width="7" height="8"/></svg> احفظ</button>' +
        '<button class="btn btn-teal" onclick="ZK.testModels()"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3h5"/><path d="M10.5 3v5.5L4.8 18a2 2 0 0 0 1.8 3h10.8a2 2 0 0 0 1.8-3l-5.7-9.5V3"/><path d="M7.5 15h9"/></svg> جرب النماذج</button>' +
        '<button class="btn btn-ghost" onclick="ZK.toggleVoice()">' + (st.voiceEnabled ? '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19V5z"/><path d="m15.5 9.5 5 5m0-5-5 5"/></svg> اوقف الصوت' : '<svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 9H3v6h3.5L11 19V5z"/><path d="M15 9.5a4 4 0 0 1 0 5"/><path d="M17.5 7a8 8 0 0 1 0 10"/></svg> شغل الصوت') + '</button></div>' +
        '<div id="m-test" class="mt16"></div>' +
        '<label class="lbl">غيّر الرقم السري للوحة الإدارة</label>' +
        '<div class="row"><input class="input" id="m-pin" dir="ltr" style="max-width:160px;text-align:center" placeholder="1234">' +
        '<button class="btn btn-ghost" onclick="ZK.savePin()">تغيير</button></div></div>';
    }

    if (tab === 'cloud') {
      const used = JSON.stringify(localStorage).length;
      const quota = 5 * 1024 * 1024;
      body.innerHTML = '<div class="card"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18.5h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 12 3.5 3.5 0 0 0 7 18.5z"/></svg> السحابة والاستخدام</h3>' +
        '<div class="mt16 row spread"><span>الوضع</span><b class="gold-text">' + (FB_READY ? 'متصل بفايربيز' : 'تخزين محلي مؤقت — بيترفع على فايربيز') + '</b></div>' +
        '<label class="lbl">التخزين المستخدم (' + Math.round(used / 1024) + ' ك.ب من ~5 م.ب)</label>' +
        '<div class="meter"><i style="width:' + Math.min(100, Math.round(used / quota * 100)) + '%"></i></div>' +
        '<label class="lbl">أسئلة الطلاب المتخزنة</label><div class="meter"><i style="width:' + Math.min(100, qs.length / 20) + '%"></i></div>' +
        '<label class="lbl">الأكواد المستخدمة</label><div class="meter"><i style="width:' + Math.round(codes.filter(c => c.used).length / Math.max(1, codes.length) * 100) + '%"></i></div>' +
        '<p class="muted small mt16">عند ربط فايربيز: Firestore للبيانات، Authentication للدخول، Hosting للنشر، وكل الإحصائيات دي بتتقرأ من السحابة مباشرة.</p></div>';
    }

    if (tab === 'stats') {
      const byGrade = {};
      qs.forEach(q => { byGrade[q.grade] = byGrade[q.grade] || {}; byGrade[q.grade][q.subject] = (byGrade[q.grade][q.subject] || 0) + 1; });
      body.innerHTML = '<div class="card"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v16h16"/><path d="M8.5 16v-5"/><path d="M13 16V8"/><path d="M17.5 16v-3"/></svg> أكثر مادة كل صف بيسأل فيها</h3>' +
        (qs.length ? Object.keys(byGrade).map(g => {
          const entries = Object.entries(byGrade[g]).sort((a, b) => b[1] - a[1]);
          const max = entries[0][1];
          const gl = (D.GRADES.find(x => x.id === g) || {}).short || g;
          return '<div class="mt16"><b>' + gl + '</b> — الأكثر: <span class="gold-text">' + (D.SUBJECTS[entries[0][0]] ? D.SUBJECTS[entries[0][0]].name : 'عام') + '</span>' +
            entries.map(([s, c]) => '<div class="bar-row"><div class="nm">' + (D.SUBJECTS[s] ? D.SUBJECTS[s].name : 'عام') + '</div>' +
              '<div class="bar-track"><div class="bar-fill" style="width:' + Math.round(c / max * 100) + '%"></div></div><div class="ct">' + c + '</div></div>').join('') + '</div>';
        }).join('') : '<p class="muted mt16">لسه مفيش أسئلة. أول ما الطلاب يسألوا، التحليل هيظهر هنا.</p>') +
        '</div>' +
        (qs.length ? '<div class="card mt16"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg> آخر الأسئلة</h3>' + qs.slice(-6).reverse().map(q =>
          '<div class="mt8 small"><span class="muted">' + new Date(q.ts).toLocaleString('ar-EG') + '</span> · <b>' + ((D.GRADES.find(g => g.id === q.grade) || {}).short || '') + '</b> · ' + esc(q.q) + '</div>').join('') + '</div>' : '');
    }

    if (tab === 'curr') {
      const u = session();
      const g = u && u.grade ? u.grade : 'm1';
      body.innerHTML = '<div class="card"><h3><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17.5H6.5A2.5 2.5 0 0 0 4 22V4.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M9 7h7"/></svg> محرر المنهج 2026/2027</h3>' +
        '<p class="muted small mt8">اختار صف ومادة، وبعدين درس، واكتب أو عدّل شرحه. التعديلات بتتطبق فورًا على الطلاب.</p>' +
        '<label class="lbl">الصف</label><select class="input" id="c-grade" onchange="ZK.currPick()">' +
        D.GRADES.map(x => '<option value="' + x.id + '" ' + (x.id === g ? 'selected' : '') + '>' + x.label + '</option>').join('') + '</select>' +
        '<label class="lbl">المادة</label><select class="input" id="c-subject" onchange="ZK.currPick()"></select>' +
        '<label class="lbl">الدرس</label><select class="input" id="c-lesson" onchange="ZK.currPick()"></select>' +
        '<label class="lbl">الشرح</label><textarea class="input" id="c-body" rows="7"></textarea>' +
        '<button class="btn btn-gold mt16" onclick="ZK.currSave()"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h12l4 4v14H5V3z"/><path d="M8 3v5h8V3"/><rect x="8.5" y="13" width="7" height="8"/></svg> احفظ الدرس</button></div>';
      currFill();
    }
  }

  function stat(v, l) { return '<div class="card stat"><div class="v">' + v + '</div><div class="l">' + l + '</div></div>'; }

  ZK.genCodes = function () {
    const codes = store.get('codes', []);
    let n = codes.length;
    for (let i = 1; i <= 10; i++) codes.push({ code: 'ZAK-2026-' + (1000 + n + i), used: false, email: null, usedAt: null });
    store.set('codes', codes);
    toast('اتولّد 10 أكواد جديدة <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5L19.5 7"/></svg>', 'ok');
    admTab('codes');
  };

  ZK.setPlan = function (email, pid) {
    const users = store.get('users', []);
    const u = users.find(x => x.email === email);
    if (u) {
      u.plan = pid; store.set('users', users);
      const subs = store.get('subs', []);
      subs.push({ email, plan: pid, ts: Date.now(), by: 'admin' });
      store.set('subs', subs);
      toast('اتحوّل حساب ' + esc(email) + ' لـ' + D.PLANS.find(p => p.id === pid).name, 'ok');
      admTab('subs');
    }
  };

  ZK.saveModels = function () {
    const st = store.get('settings');
    const num = (id) => Math.max(0, parseInt(($(id) && $(id).value) || '0', 10) || 0);
    st.provider = $('#m-provider').value;
    st.geminiKey = $('#m-gemini').value.trim();
    st.groqKey = $('#m-groq').value.trim();
    st.geminiRpd = num('#m-gemini-rpd'); st.geminiRpm = num('#m-gemini-rpm');
    st.groqRpd = num('#m-groq-rpd'); st.groqRpm = num('#m-groq-rpm');
    store.set('settings', st);
    toast('اتحفظت إعدادات النماذج <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5L19.5 7"/></svg>', 'ok');
  };

  ZK.toggleVoice = function () {
    const st = store.get('settings');
    st.voiceEnabled = !st.voiceEnabled;
    store.set('settings', st);
    admTab('models');
  };

  ZK.savePin = function () {
    const v = $('#m-pin').value.trim();
    if (v.length < 4) return toast('٤ أرقام على الأقل', 'err');
    const st = store.get('settings'); st.adminPin = v; store.set('settings', st);
    toast('اتغير الرقم السري <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5L19.5 7"/></svg>', 'ok');
  };

  ZK.testModels = async function () {
    ZK.saveModels();
    const el = $('#m-test');
    el.innerHTML = '<div class="typing"><i></i><i></i><i></i></div> جاري التجربة...';
    const r = await askTutor('قولي "ذاكرلي شغال" في جملة قصيرة', []);
    el.innerHTML = '<div class="msg bot"><div class="who">نتيجة التجربة · ' + r.via + '</div>' + esc(r.text.slice(0, 300)) + '</div>';
  };

  function currFill() {
    const g = $('#c-grade').value;
    const subjects = D.GRADE_SUBJECTS[g] || [];
    const sSel = $('#c-subject');
    sSel.innerHTML = subjects.map(s => '<option value="' + s + '">' + D.SUBJECTS[s].name + '</option>').join('');
    currLessons();
  }
  function currLessons() {
    const g = $('#c-grade').value, s = $('#c-subject').value;
    const lSel = $('#c-lesson');
    lSel.innerHTML = lessonsFor(g, s).map(l => '<option>' + esc(l.title) + '</option>').join('');
    currBody();
  }
  function currBody() {
    const g = $('#c-grade').value, s = $('#c-subject').value, t = $('#c-lesson').value;
    if (!t) { $('#c-body').value = ''; return; }
    $('#c-body').value = lessonContent(g, s, t).explanation;
  }
  ZK.currPick = function () {
    const lSel = $('#c-lesson');
    if (!lSel.options.length || document.activeElement !== lSel) {
      // إعادة ملء المتسلسلة عند تغيير الصف/المادة
      if (document.activeElement && document.activeElement.id !== 'c-lesson') { currLessons(); return; }
    }
    currBody();
  };
  ZK.currSave = function () {
    const g = $('#c-grade').value, s = $('#c-subject').value, t = $('#c-lesson').value;
    if (!t) return;
    const ov = store.get('lessons_override', {});
    const base = lessonContent(g, s, t);
    ov[g + ':' + s + '|' + t] = { unit: base.unit, summary: base.summary, explanation: $('#c-body').value, quiz: base.quiz || [] };
    store.set('lessons_override', ov);
    toast('اتحفظ الدرس <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5L19.5 7"/></svg> هيظهر للطلاب فورًا', 'ok');
  };

  /* --- شاشة القفل بعد انتهاء التجربة --- */
  function viewLocked() {
    const u = session();
    app.innerHTML = header() +
      '<div class="card center" style="max-width:480px;margin:40px auto 0">' +
      '<div style="font-size:52px"><svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg></div>' +
      '<h2 class="mt8">الفترة التجريبية خلصت</h2>' +
      '<p class="muted mt8">استمتعت بـ ' + TRIAL_DAYS + ' يوم مجانًا في ذاكرلي. عشان تكمل مذاكرة، اختار باقتك <svg class="zi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 3.5L12 5l5 6.5L21 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8z"/><path d="M7 21h10"/></svg></p>' +
      '<button class="btn btn-gold btn-block mt24" onclick="ZK.go(\'#/plans\')">شوف الباقات</button>' +
      '<button class="btn btn-ghost btn-block mt8" onclick="ZK.logout()">خروج</button></div>';
  }

  /* ---------- الراوتر ---------- */
  function seedDemo() {
    const seedParam = new URLSearchParams(location.search).get('seed');
    if (!seedParam) return;
    if (session()) { if ((location.hash || '').indexOf('admin') > -1) adminAuthed = true; return; }
    const expired = seedParam === '2';
    const t0 = Date.now() - (expired ? 20 : 3) * 86400000;
    saveSession({ email: 'demo@zakerly.app', grade: 'm2', plan: 'free', name: 'ياسين' });
    const users = store.get('users', []);
    if (!users.find(x => x.email === 'demo@zakerly.app')) users.push({ email: 'demo@zakerly.app', name: 'ياسين', grade: 'm2', plan: 'free', joined: Date.now(), trialStart: t0 });
    store.set('users', users);
    if (!store.get('questions', []).length) store.set('questions', [
      { q: 'اشرحلي نظرية فيثاغورس', grade: 'm2', subject: 'math', ts: Date.now() - 86400000 },
      { q: 'إيه هي المعادلة التربيعية', grade: 'm3', subject: 'math', ts: Date.now() - 80000000 },
      { q: 'التيار الكهربي', grade: 'm3', subject: 'science', ts: Date.now() - 70000000 },
      { q: 'الجمع حتى ١٠', grade: 'p1', subject: 'math', ts: Date.now() - 60000000 },
      { q: 'حرف الألف', grade: 'p1', subject: 'arabic', ts: Date.now() - 50000000 },
      { q: 'الحملة الفرنسية على مصر', grade: 'm3', subject: 'social', ts: Date.now() - 40000000 },
      { q: 'الخلية', grade: 'p6', subject: 'science', ts: Date.now() - 30000000 },
      { q: 'نظرية فيثاغورس تاني', grade: 'm2', subject: 'math', ts: Date.now() - 20000000 },
      { q: 'التوابع في النحو', grade: 'm3', subject: 'arabic', ts: Date.now() - 10000000 },
      { q: 'المادة وحالاتها', grade: 'p3', subject: 'science', ts: Date.now() - 5000000 },
    ]);
    const prog = store.get('progress', {});
    prog['m2:math|نظرية فيثاغورس'] = { done: true, score: 100 };
    prog['m2:math|الأعداد الحقيقية'] = { done: true, score: 67 };
    store.set('progress', prog);
    if ((location.hash || '').indexOf('admin') > -1) adminAuthed = true;
  }

  function route() {
    seedDemo();
    speechSynthesis && speechSynthesis.cancel(); speaking = false;
    const h = location.hash || '#/';
    const parts = h.slice(2).split('/');
    const page = parts[0];
    const u = session();
    if (!u && page !== '' && page !== 'admin') { viewGate(); return; }
    if (page === '') return viewGate();
    if (page === 'onboarding') return viewOnboarding();
    if (page === 'home') return viewHome();
    if (page === 'subject') return viewSubject(parts[1]);
    if (page === 'lesson') return viewLesson(parts[1], +parts[2]);
    if (page === 'tutor') return viewTutor();
    if (page === 'plans') return viewPlans();
    if (page === 'admin') return viewAdmin();
    if (u && !hasAccess() && page !== '') return viewLocked();
    viewGate();
  }

  window.addEventListener('hashchange', route);
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  route();
})();
