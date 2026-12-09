(() => {
  const DATA = window.BOPOMOFO_DATA;

  // --- State ---
  let stars = Number(localStorage.getItem('mocha_bopomofo_stars') || '0');
  let quizAnswer = null;
  let quizLocked = false;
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

  function playMeow() {
    const meow = new Audio('audio/meow_cat.mp3?v=36');
    meow.volume = 0.8;
    meow.play().catch(() => {});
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

  function speakExample(sym) {
    if (!sym) return;
    const hex = sym.codePointAt(0).toString(16);
    const info = DATA.symbolExamples && DATA.symbolExamples[sym];
    playAudioFile(`audio/ex_${hex}.mp3?v=36`, info ? info.word : sym, 0.88);
  }

  function speakChar(ch) {
    if (!ch) return;
    if (Array.from(ch).length === 1) {
      const hex = ch.codePointAt(0).toString(16);
      playAudioFile(`audio/ch_${hex}.mp3?v=36`, ch, 0.85);
    } else {
      speakZh(ch, 0.85);
    }
  }

  function speakClip(clipKey, fallbackText, opts = {}) {
    playAudioFile(`audio/${clipKey}.mp3?v=36`, fallbackText, 0.85, opts);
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

  // --- Rewards & Mocha Speech + Flying Fish Animation ---
  function feedMochaAnimation(count = 1) {
    const mochaEl = $('#mocha-mascot');
    const rewardsEl = $('.rewards-box');
    if (!mochaEl || !rewardsEl) return;

    const mRect = mochaEl.getBoundingClientRect();
    const rRect = rewardsEl.getBoundingClientRect();
    const targetX = mRect.left + mRect.width / 2 - 16;
    const targetY = mRect.top + mRect.height / 2 - 10;

    for (let i = 0; i < Math.min(count, 4); i++) {
      setTimeout(() => {
        const fish = document.createElement('span');
        fish.className = 'flying-fish';
        fish.textContent = '🐟';
        const startX = rRect.left + rRect.width / 2 - 16;
        const startY = rRect.top + rRect.height / 2 - 12;
        fish.style.left = `${startX}px`;
        fish.style.top = `${startY}px`;
        document.body.appendChild(fish);

        requestAnimationFrame(() => {
          const dx = targetX - startX;
          const dy = targetY - startY;
          fish.style.transform = `translate(${dx}px, ${dy}px) scale(1.25) rotate(-15deg)`;
          fish.style.opacity = '0.2';
        });

        setTimeout(() => {
          fish.remove();
          mochaEl.classList.remove('mocha-happy');
          void mochaEl.offsetWidth;
          mochaEl.classList.add('mocha-happy');
          if (i === 0) playMeow();

          const heart = document.createElement('span');
          heart.className = 'mocha-heart';
          heart.textContent = '💕';
          heart.style.left = `${targetX + 8}px`;
          heart.style.top = `${mRect.top - 4}px`;
          document.body.appendChild(heart);
          setTimeout(() => heart.remove(), 950);
        }, 680);
      }, i * 160);
    }
  }

  function updateStars(delta, message) {
    stars += delta;
    localStorage.setItem('mocha_bopomofo_stars', String(stars));
    $('#star-count').textContent = stars;
    if (delta > 0) {
      feedMochaAnimation(delta);
    }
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
    const tonePaths = {
      'ˊ': 'M5 15 L19 5',
      'ˇ': 'M3 5 L12 15 L21 5',
      'ˋ': 'M5 5 L19 15'
    };
    const sideHTML = tonePaths[tone]
      ? `<span class="bpm-tone-side"><svg class="tone-check-svg" viewBox="0 0 24 20" fill="none" stroke="currentColor" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"><path d="${tonePaths[tone]}"/></svg></span>`
      : '';
    const charsHTML = chars.map((c) => `<span class="bpm-char">${c}</span>`).join('');
    return `<span class="bpm-vert"><span class="bpm-col">${dotHTML}${charsHTML}</span>${sideHTML}</span>`;
  }

  // --- 1. Listening & Matching Game ---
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
      `;
      card.addEventListener('click', () => {
        if (quizLocked) return;
        if (bpm === quizAnswer[0]) {
          quizLocked = true;
          card.classList.add('correct');
          playSuccess();
          $('#quiz-feedback').textContent = `🎉 答對了！${info.emoji} 是「${info.char}」(${bpm})！`;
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
    $('#btn-start-quiz').addEventListener('click', () => {
      playPop();
      $('#btn-start-quiz').classList.add('hidden');
      $('#btn-play-quiz').classList.remove('hidden');
      $('#btn-next-quiz').classList.remove('hidden');
      nextQuizQuestion();
    });
    $('#btn-play-quiz').addEventListener('click', () => {
      if (quizAnswer) speakChar(quizAnswer[1].char);
    });
    $('#btn-next-quiz').addEventListener('click', nextQuizQuestion);
  }

  // --- 3. Symbol Tracing Canvas ---
  let userStrokeCanvas = null;

  function drawTraceGuide() {
    const canvas = $('#trace-canvas');
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    hasDrawnStroke = false;

    if (!userStrokeCanvas) {
      userStrokeCanvas = document.createElement('canvas');
      userStrokeCanvas.width = w;
      userStrokeCanvas.height = h;
    }
    userStrokeCanvas.getContext('2d').clearRect(0, 0, w, h);

    const wrap = $('.canvas-wrap');
    if (wrap) wrap.classList.remove('clean-view');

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

    let lastPos = null;
    canvas.addEventListener('pointerdown', (e) => {
      isDrawing = true;
      hasDrawnStroke = true;
      canvas.setPointerCapture(e.pointerId);
      lastPos = getPos(e);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!isDrawing || !lastPos) return;
      const pos = getPos(e);
      [ctx, userStrokeCanvas.getContext('2d')].forEach((c) => {
        c.beginPath();
        c.moveTo(lastPos.x, lastPos.y);
        c.lineTo(pos.x, pos.y);
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.strokeStyle = traceColor;
        c.lineWidth = 16;
        c.stroke();
      });
      lastPos = pos;
    });

    const stopDraw = () => {
      isDrawing = false;
      lastPos = null;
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

    const updateTraceBadge = () => {
      const info = DATA.symbolExamples && DATA.symbolExamples[currentTraceSymbol];
      if (info) {
        $('#trace-example-badge').textContent = `${info.emoji} ${info.word}`;
      }
    };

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
        updateTraceBadge();
        drawTraceGuide();
        speakExample(sym);
      });
      picker.appendChild(btn);
    });

    $('#btn-trace-clear').addEventListener('click', drawTraceGuide);
    $('#btn-trace-speak').addEventListener('click', () => {
      speakExample(currentTraceSymbol);
    });
    $('#btn-trace-done').addEventListener('click', () => {
      if (!hasDrawnStroke) {
        showToast('先用手指描寫看看喔！✏️');
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(userStrokeCanvas, 0, 0);
      const wrap = $('.canvas-wrap');
      if (wrap) wrap.classList.add('clean-view');
      playSuccess();
      updateStars(1, `🐟 完成「${currentTraceSymbol}」囉！+1 小魚乾！`);
      speakExample(currentTraceSymbol);
    });

    updateTraceBadge();
    drawTraceGuide();
  }

  // --- 5. Short Stories to Read Aloud ---
  function appendStorySentences(story, container) {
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
      container.appendChild(p);
    });
  }

  function renderStory() {
    const story = DATA.stories[currentStoryIdx];
    const reader = $('#story-reader');
    const imgHTML = story.image
      ? `<div class="story-illus-wrap"><img class="story-illus" src="${story.image}?v=36" alt="${story.title}" /></div>`
      : '';
    reader.innerHTML = `<h3 class="story-title">${story.title}</h3>${imgHTML}`;
    appendStorySentences(story, reader);
  }

  function readCurrentStory() {
    const story = DATA.stories[currentStoryIdx];
    const fullText = story.sentences
      .map((s) => s.map((t) => t.c).join(''))
      .join(' ');
    speakClip(`story_${currentStoryIdx}`, fullText);
  }

  function openStoryModal() {
    const story = DATA.stories[currentStoryIdx];
    $('#story-modal-title').textContent = story.title;
    const body = $('#story-modal-body');
    body.innerHTML = '';
    appendStorySentences(story, body);
    $('#story-modal').classList.remove('hidden');
  }

  function closeStoryModal() {
    $('#story-modal').classList.add('hidden');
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

    $('#btn-read-story').addEventListener('click', readCurrentStory);
    $('#btn-zoom-story').addEventListener('click', () => {
      playPop();
      openStoryModal();
    });
    $('#btn-modal-read-story').addEventListener('click', readCurrentStory);
    $('#btn-close-story-modal').addEventListener('click', closeStoryModal);
    $('#btn-modal-close').addEventListener('click', closeStoryModal);
    $('#story-modal-backdrop').addEventListener('click', closeStoryModal);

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
  initQuiz();
  initTrace();
  initStories();
})();
