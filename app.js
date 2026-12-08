(() => {
  const DATA = window.BOPOMOFO_DATA;

  // --- State ---
  let stars = Number(localStorage.getItem('mocha_bopomofo_stars') || '0');
  const blendState = { initial: 'ㄇ', medial: '', final: 'ㄠ', tone: '' };
  let quizAnswer = null;
  let quizLocked = false;
  let currentToneBase = 'ma';
  let toneQuizTarget = null;
  let currentTraceSymbol = 'ㄅ';
  let traceColor = '#FF6B6B';
  let isDrawing = false;
  let hasDrawnStroke = false;
  let currentStoryIdx = 0;

  // --- DOM Helpers ---
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  // --- Web Audio API Sound Effects (Warm & Kid-Friendly) ---
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration = 0.12, type = 'sine', gainVal = 0.12, delay = 0) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playPop() {
    playTone(520, 0.07, 'sine', 0.09);
  }

  function playSuccess() {
    playTone(523.25, 0.12, 'triangle', 0.12, 0);     // C5
    playTone(659.25, 0.12, 'triangle', 0.12, 0.09);  // E5
    playTone(783.99, 0.22, 'triangle', 0.14, 0.18);  // G5
  }

  function playTryAgain() {
    playTone(320, 0.14, 'sine', 0.09, 0);
    playTone(260, 0.18, 'sine', 0.09, 0.11);
  }

  // --- Speech Synthesis (Natural zh-TW Voice Selection) ---
  let cachedZhVoice = null;

  function pickBestZhVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;

    const scoreVoice = (v) => {
      const lang = (v.lang || '').toLowerCase();
      const name = (v.name || '').toLowerCase();
      if (!lang.startsWith('zh') && !lang.includes('cmn')) return -1;

      let score = 0;
      if (lang === 'zh-tw' || lang === 'zh_tw' || lang.includes('hant')) score += 50;
      else if (lang.startsWith('zh')) score += 10;

      // Prefer natural / neural / cloud / Apple premium voices
      if (name.includes('natural')) score += 40;
      if (name.includes('online')) score += 30;
      if (name.includes('google')) score += 25;
      if (name.includes('hsiaochen') || name.includes('hsiaoyu') || name.includes('yunjhe')) score += 25;
      if (name.includes('mei-jia') || name.includes('meijia') || name.includes('ya-ling')) score += 25;
      if (!v.localService) score += 10;
      return score;
    };

    const ranked = voices
      .map((v) => ({ v, score: scoreVoice(v) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    cachedZhVoice = ranked.length ? ranked[0].v : null;
    return cachedZhVoice;
  }

  if ('speechSynthesis' in window) {
    pickBestZhVoice();
    window.speechSynthesis.onvoiceschanged = pickBestZhVoice;
  }

  let currentAudio = null;
  let fadeTimer = null;
  function playAudioFile(src, fallbackText, rate = 0.88, opts = {}) {
    clearInterval(fadeTimer);
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const audio = new Audio(src);
    if (opts.volume != null) audio.volume = opts.volume;
    if (opts.playbackRate != null) audio.playbackRate = opts.playbackRate;
    currentAudio = audio;
    audio.onerror = () => {
      if (fallbackText) speakZh(fallbackText, rate);
    };
    audio.play().then(() => {
      if (opts.maxMs) {
        setTimeout(() => {
          if (currentAudio !== audio) return;
          fadeTimer = setInterval(() => {
            if (audio.volume > 0.1) {
              audio.volume = Math.max(0, audio.volume - 0.15);
            } else {
              clearInterval(fadeTimer);
              audio.pause();
            }
          }, 20);
        }, opts.maxMs);
      }
    }).catch(() => {
      if (fallbackText) speakZh(fallbackText, rate);
    });
  }

  function speakSymbol(sym) {
    if (!sym) return;
    const hex = sym.codePointAt(0).toString(16);
    playAudioFile(`audio/sym_${hex}.mp3?v=5`, DATA.symbolSpeech[sym] || sym, 0.9);
  }

  function speakChar(ch) {
    if (!ch) return;
    if (Array.from(ch).length === 1) {
      const hex = ch.codePointAt(0).toString(16);
      playAudioFile(`audio/ch_${hex}.mp3?v=5`, ch, 0.85);
    } else {
      speakZh(ch, 0.85);
    }
  }

  function speakClip(clipKey, fallbackText, opts = {}) {
    playAudioFile(`audio/${clipKey}.mp3?v=8`, fallbackText, 0.85, opts);
  }

  let speakTimer = null;
  function speakZh(text, rate = 0.88) {
    if (!('speechSynthesis' in window) || !text) return;
    clearTimeout(speakTimer);
    window.speechSynthesis.cancel();

    // Small delay after cancel() prevents Chrome/Edge audio clipping
    speakTimer = setTimeout(() => {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-TW';
      utter.rate = rate;
      utter.pitch = 1.0;
      const voice = cachedZhVoice || pickBestZhVoice();
      if (voice) utter.voice = voice;
      window.speechSynthesis.speak(utter);
    }, 35);
  }

  // --- Rewards & Mocha Speech ---
  function updateStars(delta, message) {
    stars += delta;
    localStorage.setItem('mocha_bopomofo_stars', String(stars));
    $('#star-count').textContent = stars;
    if (message) {
      showToast(message);
      setMochaSpeech(message);
    }
  }

  function setMochaSpeech(text) {
    $('#mocha-speech').textContent = text;
  }

  let toastTimer = null;
  function showToast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  // --- Tabs ---
  function initTabs() {
    $$('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        $$('.tab-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-selected', String(b === btn));
        });
        $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${target}`));

        if (target === 'match' && !quizAnswer) {
          nextQuizQuestion();
        }
        if (target === 'trace') {
          drawTraceGuide();
        }
      });
    });

    $('#mocha-mascot').addEventListener('click', () => {
      const lines = [
        '喵嗚～妳好棒！',
        '摩卡最喜歡跟妳一起玩注音了！',
        '加油加油，再賺小魚乾！',
        '喵～點點看不同聲音吧！'
      ];
      const msg = lines[Math.floor(Math.random() * lines.length)];
      setMochaSpeech(msg);
      speakClip('meow', '喵嗚，加油！');
    });
  }

  // --- Vertical Bopomofo Renderer (Authentic Taiwan Zhuyin Layout) ---
  function formatVerticalBopomofoHTML(bpm) {
    if (!bpm) return '';
    const toneMarks = ['ˊ', 'ˇ', 'ˋ', '˙'];
    let tone = '';
    const chars = [];
    for (const ch of Array.from(bpm)) {
      if (toneMarks.includes(ch)) tone = ch;
      else chars.push(ch);
    }
    const dotHTML = tone === '˙' ? '<span class="bpm-dot">˙</span>' : '';
    const sideHTML = tone && tone !== '˙' ? `<span class="bpm-tone-side">${tone}</span>` : '';
    const charsHTML = chars.map((c) => `<span class="bpm-char">${c}</span>`).join('');
    return `<span class="bpm-vert"><span class="bpm-col">${dotHTML}${charsHTML}</span>${sideHTML}</span>`;
  }

  // --- 1. Sound Blending Mixer ---
  function getCurrentSyllable() {
    const { initial, medial, final, tone } = blendState;
    if (tone === '˙') {
      return `˙${initial}${medial}${final}`;
    }
    return `${initial}${medial}${final}${tone}`;
  }

  function getLookupKey() {
    const { initial, medial, final, tone } = blendState;
    return `${initial}${medial}${final}${tone}`;
  }

  function renderBlender() {
    const stack = $('#blend-bopomofo');
    const sym = getCurrentSyllable();
    stack.innerHTML = sym
      ? `<div style="font-size: 2.7rem; font-weight: 900; color: var(--mocha-dark);">${formatVerticalBopomofoHTML(sym)}</div>`
      : '<span class="slot-part">？</span>';

    const key = getLookupKey();
    const match = DATA.syllableDict[key];
    const hintBox = $('#blend-word-hint');
    if (match) {
      hintBox.innerHTML = `<span class="hint-emoji">${match.emoji}</span><span class="hint-char">${match.char}</span>`;
      hintBox.style.opacity = '1';
    } else {
      hintBox.innerHTML = `<span class="hint-emoji">🐾</span><span class="hint-char">${getCurrentSyllable() || '？'}</span>`;
      hintBox.style.opacity = '0.85';
    }

    // Highlight selected buttons
    $$('#grid-initials .sym-btn').forEach((b) =>
      b.classList.toggle('selected', b.dataset.sym === blendState.initial)
    );
    $$('#grid-medials .sym-btn').forEach((b) =>
      b.classList.toggle('selected', b.dataset.sym === blendState.medial)
    );
    $$('#grid-finals .sym-btn').forEach((b) =>
      b.classList.toggle('selected', b.dataset.sym === blendState.final)
    );
    $$('#grid-tones .sym-btn').forEach((b) =>
      b.classList.toggle('selected', b.dataset.sym === blendState.tone)
    );
  }

  function speakCurrentBlend() {
    const key = getLookupKey();
    const match = DATA.syllableDict[key];
    if (match) {
      speakChar(match.char);
      setMochaSpeech(`喵～這是「${match.char}」(${key})！`);
      return;
    }
    // Fallback: speak individual parts clearly
    const parts = [blendState.initial, blendState.medial, blendState.final]
      .filter(Boolean)
      .map((s) => DATA.symbolSpeech[s] || s)
      .join(' ');
    if (parts) {
      speakZh(parts, 0.85);
      setMochaSpeech(`拼起來試試看：${getCurrentSyllable()}`);
    }
  }

  function initBlender() {
    const createButtons = (containerId, list, key) => {
      const container = $(containerId);
      list.forEach((sym) => {
        const btn = document.createElement('button');
        btn.className = 'sym-btn';
        btn.textContent = sym;
        btn.dataset.sym = sym;
        btn.addEventListener('click', () => {
          playPop();
          blendState[key] = blendState[key] === sym ? '' : sym;
          renderBlender();
          speakSymbol(sym);
        });
        container.appendChild(btn);
      });
    };

    createButtons('#grid-initials', DATA.initials, 'initial');
    createButtons('#grid-medials', DATA.medials, 'medial');
    createButtons('#grid-finals', DATA.finals, 'final');

    const toneGrid = $('#grid-tones');
    DATA.tones.forEach((t) => {
      const btn = document.createElement('button');
      btn.className = 'sym-btn tone-btn';
      btn.textContent = t.mark ? `${t.mark} ${t.label}` : t.label;
      btn.dataset.sym = t.mark;
      btn.addEventListener('click', () => {
        blendState.tone = t.mark;
        renderBlender();
        speakCurrentBlend();
      });
      toneGrid.appendChild(btn);
    });

    $('#btn-speak-blend').addEventListener('click', speakCurrentBlend);

    $('#btn-clear-blend').addEventListener('click', () => {
      blendState.initial = '';
      blendState.medial = '';
      blendState.final = '';
      blendState.tone = '';
      renderBlender();
    });

    $('#btn-random-blend').addEventListener('click', () => {
      const keys = Object.keys(DATA.syllableDict);
      const pick = keys[Math.floor(Math.random() * keys.length)];
      const chars = Array.from(pick);
      blendState.initial = '';
      blendState.medial = '';
      blendState.final = '';
      blendState.tone = '';
      chars.forEach((ch) => {
        if (DATA.initials.includes(ch)) blendState.initial = ch;
        else if (DATA.medials.includes(ch)) blendState.medial = ch;
        else if (DATA.finals.includes(ch)) blendState.final = ch;
        else blendState.tone = ch;
      });
      renderBlender();
      speakCurrentBlend();
    });

    $$('.preset-chip').forEach((chip) => {
      const bpm = `${chip.dataset.i || ''}${chip.dataset.m || ''}${chip.dataset.f || ''}${chip.dataset.t || ''}`;
      const charText = chip.textContent.trim().slice(-1);
      chip.innerHTML = `<span class="preset-char">${charText}</span><span class="preset-bpm">${formatVerticalBopomofoHTML(bpm)}</span>`;
      chip.addEventListener('click', () => {
        playPop();
        blendState.initial = chip.dataset.i || '';
        blendState.medial = chip.dataset.m || '';
        blendState.final = chip.dataset.f || '';
        blendState.tone = chip.dataset.t || '';
        renderBlender();
        speakCurrentBlend();
      });
    });

    renderBlender();
  }

  // --- 2. Listening & Matching Game ---
  function nextQuizQuestion() {
    quizLocked = false;
    $('#quiz-feedback').textContent = '';
    const entries = Object.entries(DATA.syllableDict);
    const shuffled = entries.sort(() => Math.random() - 0.5).slice(0, 4);
    quizAnswer = shuffled[Math.floor(Math.random() * shuffled.length)];

    const optionsWrap = $('#quiz-options');
    optionsWrap.innerHTML = '';

    shuffled.forEach(([bpm, info]) => {
      const card = document.createElement('button');
      card.className = 'quiz-card';
      card.innerHTML = `
        <div class="quiz-bpm">${formatVerticalBopomofoHTML(bpm)}</div>
        <div class="quiz-hint">${info.emoji}</div>
      `;
      card.addEventListener('click', () => {
        if (quizLocked) return;
        if (bpm === quizAnswer[0]) {
          quizLocked = true;
          card.classList.add('correct');
          playSuccess();
          $('#quiz-feedback').textContent = `🎉 答對了！是「${info.char}」(${bpm})！`;
          updateStars(1, '🐟 好棒！摩卡獲得 1 個小魚乾！');
          speakChar(info.char);
        } else {
          card.classList.add('wrong');
          playTryAgain();
          $('#quiz-feedback').textContent = '再聽一次看看喔～';
          speakChar(quizAnswer[1].char);
        }
      });
      optionsWrap.appendChild(card);
    });

    speakChar(quizAnswer[1].char);
  }

  function initQuiz() {
    $('#btn-play-quiz').addEventListener('click', () => {
      if (quizAnswer) speakChar(quizAnswer[1].char);
    });
    $('#btn-next-quiz').addEventListener('click', nextQuizQuestion);
  }

  // --- 3. Tone Rollercoaster ---
  function renderToneTrack() {
    const list = DATA.toneSets[currentToneBase];
    const track = $('#tone-track');
    track.innerHTML = '';

    list.forEach((item) => {
      const tile = document.createElement('button');
      tile.className = 'tone-tile';
      tile.innerHTML = `
        <div class="tone-mark-big">${item.mark}</div>
        <div class="tone-name">${item.name}</div>
        <div class="tone-example">${formatVerticalBopomofoHTML(item.bpm)}</div>
        <div>${item.emoji} ${item.char}</div>
        <div class="tone-curve">${item.curve}</div>
      `;
      tile.addEventListener('click', () => {
        if (item.tone === 5) {
          speakClip(`tone_${currentToneBase}_5`, item.char, { volume: 0.82, playbackRate: 1.08, maxMs: 360 });
        } else {
          speakChar(item.char);
        }
        setMochaSpeech(`聽聽看：${item.name}的「${item.char}」!`);
      });
      track.appendChild(tile);
    });

    renderToneQuizChoices();
  }

  function renderToneQuizChoices() {
    const list = DATA.toneSets[currentToneBase];
    const wrap = $('#tone-quiz-choices');
    wrap.innerHTML = '';
    list.forEach((item) => {
      const btn = document.createElement('button');
      btn.className = 'btn btn-ghost';
      btn.textContent = `${item.mark} ${item.name.split(' ')[0]}`;
      btn.addEventListener('click', () => {
        if (!toneQuizTarget) {
          $('#tone-quiz-feedback').textContent = '先按左邊的「聽聽看是第幾聲」喔！';
          return;
        }
        if (item.tone === toneQuizTarget.tone) {
          playSuccess();
          $('#tone-quiz-feedback').textContent = `🌟 太厲害了！是${item.name}「${item.char}」！`;
          updateStars(1, '🐟 聲調大師！+1 小魚乾！');
          toneQuizTarget = null;
        } else {
          playTryAgain();
          $('#tone-quiz-feedback').textContent = '再聽一次聲調高低喔～';
          if (toneQuizTarget.tone === 5) {
            speakClip(`tone_${currentToneBase}_5`, toneQuizTarget.char, { volume: 0.82, playbackRate: 1.08, maxMs: 360 });
          } else {
            speakChar(toneQuizTarget.char);
          }
        }
      });
      wrap.appendChild(btn);
    });
  }

  function initTones() {
    $$('.tone-base-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('.tone-base-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        currentToneBase = btn.dataset.base;
        toneQuizTarget = null;
        $('#tone-quiz-feedback').textContent = '';
        renderToneTrack();
      });
    });

    $('#btn-tone-quiz-play').addEventListener('click', () => {
      const list = DATA.toneSets[currentToneBase];
      toneQuizTarget = list[Math.floor(Math.random() * list.length)];
      $('#tone-quiz-feedback').textContent = '仔細聽喔，是哪一個聲調呢？';
      if (toneQuizTarget.tone === 5) {
        speakClip(`tone_${currentToneBase}_5`, toneQuizTarget.char, { volume: 0.82, playbackRate: 1.08, maxMs: 360 });
      } else {
        speakChar(toneQuizTarget.char);
      }
    });

    renderToneTrack();
  }

  // --- 4. Symbol Tracing Canvas ---
  function drawTraceGuide() {
    const canvas = $('#trace-canvas');
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    hasDrawnStroke = false;

    // Crosshair grid
    ctx.save();
    ctx.strokeStyle = '#F0DEC4';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(w / 2, 16);
    ctx.lineTo(w / 2, h - 16);
    ctx.moveTo(16, h / 2);
    ctx.lineTo(w - 16, h / 2);
    ctx.stroke();
    ctx.restore();

    // Faint symbol guide
    ctx.save();
    ctx.font = '900 220px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(230, 149, 63, 0.16)';
    ctx.fillText(currentTraceSymbol, w / 2, h / 2 + 10);
    ctx.strokeStyle = 'rgba(230, 149, 63, 0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 6]);
    ctx.strokeText(currentTraceSymbol, w / 2, h / 2 + 10);
    ctx.restore();
  }

  function initTrace() {
    const canvas = $('#trace-canvas');
    const ctx = canvas.getContext('2d');

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    };

    canvas.addEventListener('pointerdown', (e) => {
      isDrawing = true;
      hasDrawnStroke = true;
      canvas.setPointerCapture(e.pointerId);
      const pos = getPos(e);
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = traceColor;
      ctx.lineWidth = 16;
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!isDrawing) return;
      const pos = getPos(e);
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
    });

    const stopDraw = () => {
      isDrawing = false;
    };
    canvas.addEventListener('pointerup', stopDraw);
    canvas.addEventListener('pointercancel', stopDraw);

    $$('.color-dot').forEach((dot) => {
      dot.addEventListener('click', () => {
        $$('.color-dot').forEach((d) => d.classList.remove('active'));
        dot.classList.add('active');
        traceColor = dot.dataset.color;
      });
    });

    const allSymbols = [...DATA.initials, ...DATA.medials, ...DATA.finals];
    const picker = $('#trace-symbol-picker');
    allSymbols.forEach((sym) => {
      const btn = document.createElement('button');
      btn.className = 'sym-btn';
      btn.textContent = sym;
      btn.classList.toggle('selected', sym === currentTraceSymbol);
      btn.addEventListener('click', () => {
        currentTraceSymbol = sym;
        $$('#trace-symbol-picker .sym-btn').forEach((b) =>
          b.classList.toggle('selected', b.textContent === sym)
        );
        drawTraceGuide();
        speakSymbol(sym);
      });
      picker.appendChild(btn);
    });

    $('#btn-trace-clear').addEventListener('click', drawTraceGuide);
    $('#btn-trace-speak').addEventListener('click', () => {
      speakSymbol(currentTraceSymbol);
    });
    $('#btn-trace-done').addEventListener('click', () => {
      if (!hasDrawnStroke) {
        showToast('先用手指描寫看看喔！✏️');
        return;
      }
      playSuccess();
      updateStars(1, `⭐ 「${currentTraceSymbol}」寫得真漂亮！+1 小魚乾！`);
      speakSymbol(currentTraceSymbol);
    });

    drawTraceGuide();
  }

  // --- 5. Short Stories to Read Aloud ---
  function renderStory() {
    const story = DATA.stories[currentStoryIdx];
    const reader = $('#story-reader');
    reader.innerHTML = `<h3 class="story-title">${story.title}</h3>`;

    story.sentences.forEach((sentence) => {
      const p = document.createElement('p');
      p.className = 'story-sentence';
      sentence.forEach((token) => {
        if (!token.b) {
          const span = document.createElement('span');
          span.textContent = token.c;
          p.appendChild(span);
          return;
        }
        const wordBtn = document.createElement('span');
        wordBtn.className = 'story-word';
        wordBtn.innerHTML = `<span class="story-char">${token.c}</span><span class="story-bpm">${formatVerticalBopomofoHTML(token.b)}</span>`;
        wordBtn.addEventListener('click', () => {
          playPop();
          speakChar(token.c);
        });
        p.appendChild(wordBtn);
      });
      reader.appendChild(p);
    });
  }

  function initStories() {
    const tabs = $('#story-tabs');
    DATA.stories.forEach((story, idx) => {
      const btn = document.createElement('button');
      btn.className = `story-tab ${idx === 0 ? 'active' : ''}`;
      btn.textContent = story.title;
      btn.addEventListener('click', () => {
        currentStoryIdx = idx;
        $$('.story-tab').forEach((b, i) => b.classList.toggle('active', i === idx));
        renderStory();
      });
      tabs.appendChild(btn);
    });

    $('#btn-read-story').addEventListener('click', () => {
      const story = DATA.stories[currentStoryIdx];
      const fullText = story.sentences
        .map((s) => s.map((t) => t.c).join(''))
        .join(' ');
      speakClip(`story_${currentStoryIdx}`, fullText);
    });

    $('#btn-finish-story').addEventListener('click', () => {
      playSuccess();
      updateStars(3, '🎉 唸完故事啦！摩卡送妳 3 個小魚乾！');
      speakClip('story_done', '好棒喔，故事唸完了！');
    });

    renderStory();
  }

  // --- Boot ---
  updateStars(0);
  initTabs();
  initBlender();
  initQuiz();
  initTones();
  initTrace();
  initStories();
})();
