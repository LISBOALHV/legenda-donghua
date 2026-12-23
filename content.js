(() => {
  const TAG = 'legenda-donghua';
  const DEFAULTS = { mode: 'auto', lang: 'auto', size: 100, position: 'cover', channels: {} };
  const TOP = 0.66, BOTTOM = 0.995;   // faixa do vídeo onde ficam as legendas
  const WIDTH = 960;
  const LOOKS_DONGHUA = /[\u4e00-\u9fff]|donghua|(eng|multi|indo|english)[\s-]?subs?\b|\bsub indo\b|chinese anim|cultivat|[【】]|\bEP ?\d+ ?[-~] ?\d+|youku|iqiyi|wetv|tencent|bilibili|yuewen/i;

  let cfg = { ...DEFAULTS };
  let video = null;      // dados do vídeo atual
  let state = 'off';     // off | track | ocr
  let trackUsed = false;
  let rechecks = 0;
  let button, overlay, toastTimer;

  const post = data => window.postMessage({ tag: TAG, from: 'content', ...data }, location.origin);
  const playerEl = () => document.getElementById('movie_player');
  const videoEl = () => document.querySelector('#movie_player video.html5-main-video');

  // ---------- interface ----------
  function ensureUi() {
    const p = playerEl();
    if (!p) return;
    if (!overlay || !p.contains(overlay)) {
      overlay = document.createElement('div');
      overlay.className = 'ldg-overlay';
      overlay.hidden = true;
      p.append(overlay);
    }
    const bar = p.querySelector('.ytp-right-controls');
    if (bar && (!button || !bar.contains(button))) {
      button = document.createElement('button');
      button.className = 'ytp-button ldg-button';
      button.append(Object.assign(document.createElement('span'), { textContent: 'PT' }));
      button.addEventListener('click', toggle);
      bar.prepend(button);
      paintButton();
    }
  }

  function paintButton() {
    if (!button) return;
    button.classList.toggle('ldg-on', state !== 'off');
    button.title = state === 'off' ? 'Ligar legenda em português' : 'Desligar legenda em português';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(state !== 'off'));
  }

  function toast(text) {
    const p = playerEl();
    if (!p) return;
    p.querySelector('.ldg-toast')?.remove();
    const t = Object.assign(document.createElement('div'), { className: 'ldg-toast', textContent: text });
    p.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 5000);
  }

  function show(text, box) {
    const v = videoEl(), p = playerEl();
    if (!v || !p || !overlay) return;
    const vr = v.getBoundingClientRect(), pr = p.getBoundingClientRect();
    const scale = vr.width / WIDTH;
    const regionTop = vr.top - pr.top + vr.height * TOP;
    const lineTop = regionTop + box.y0 * scale, lineBottom = regionTop + box.y1 * scale;
    overlay.textContent = text;
    overlay.style.fontSize = Math.max(13, vr.width * 0.027 * cfg.size / 100) + 'px';
    overlay.style.maxWidth = vr.width * 0.92 + 'px';
    overlay.style.left = vr.left - pr.left + vr.width / 2 + 'px';
    if (cfg.position === 'above') {
      overlay.style.minWidth = overlay.style.minHeight = '0';
      overlay.style.bottom = pr.height - lineTop + 8 + 'px';
    } else {
      const pad = 6;
      overlay.style.minWidth = (box.x1 - box.x0) * scale + pad * 4 + 'px';
      overlay.style.minHeight = lineBottom - lineTop + pad * 2 + 'px';
      overlay.style.bottom = Math.max(2, pr.height - lineBottom - pad) + 'px';
    }
    overlay.hidden = false;
  }

  const hide = () => { if (overlay) overlay.hidden = true; };

  // ---------- tradução (feita pelo próprio Chrome, no computador) ----------
  const translators = {};
  let needsClick = null;  // idioma que o Chrome só baixa depois de um clique
  const cache = new Map();

  async function translate(text, lang) {
    const key = lang + ':' + text;
    if (cache.has(key)) return cache.get(key);
    if (!('Translator' in self)) throw new Error('Este Chrome não tem o tradutor embutido. Atualize o navegador.');
    translators[lang] ??= Translator.create({ sourceLanguage: lang, targetLanguage: 'pt' })
      .catch(e => {
        delete translators[lang];
        if (e.name === 'NotAllowedError') needsClick = lang;
        throw e;
      });
    const out = await (await translators[lang]).translate(text);
    if (cache.size > 800) cache.delete(cache.keys().next().value);
    cache.set(key, out);
    return out;
  }

  document.addEventListener('click', () => {
    if (!needsClick) return;
    const lang = needsClick;
    needsClick = null;
    toast('Preparando o tradutor. Na primeira vez pode levar um minuto.');
    translate(lang === 'en' ? 'Hello' : '你好', lang).then(() => { ocr.mask = null; toast('Tradutor pronto'); }, () => {});
  }, true);

  // ---------- leitura da legenda gravada na imagem ----------
  const work = document.createElement('canvas');
  const ctx = work.getContext('2d', { willReadFrequently: true });
  const crop = document.createElement('canvas');
  let ocr = newOcr();
  let session = 0;

  function newOcr() {
    return { mask: null, seq: 0, empty: 0, busy: false, lang: 'eng', misses: 0, hits: 0, started: 0, warned: false, last: null, time: -1, ink: 0 };
  }

  function makeCrop({ mask, box }, W, H) {
    const pad = 12;
    const x0 = Math.max(0, box.x0 - pad), x1 = Math.min(W, box.x1 + pad * 2);
    const y0 = Math.max(0, box.y0 - pad), y1 = Math.min(H, box.y1 + pad);
    crop.width = x1 - x0;
    crop.height = y1 - y0;
    const g = crop.getContext('2d');
    const img = g.createImageData(crop.width, crop.height);
    for (let y = 0, p = 0; y < crop.height; y++) {
      for (let x = 0; x < crop.width; x++, p += 4) {
        const c = mask[(y + y0) * W + x + x0] ? 0 : 255;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = c;
        img.data[p + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return crop.toDataURL('image/png');
  }

  async function readImage(image, lang) {
    const msg = { to: 'ocr', lang, image };
    let r = await chrome.runtime.sendMessage(msg).catch(() => null);
    if (!r) {
      const made = await chrome.runtime.sendMessage({ to: 'background' });
      if (!made?.ok) throw new Error(made?.error || 'leitor não iniciou');
      r = await chrome.runtime.sendMessage(msg);
    }
    if (!r || r.error) throw new Error(r?.error || 'leitor não respondeu');
    return r.lines;
  }

  // Quanto dois textos se parecem (0 a 1), por pares de letras.
  function alike(a, b) {
    const pairs = s => { const n = s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); return new Set(Array.from({ length: Math.max(1, n.length - 1) }, (_, i) => n.slice(i, i + 2))); };
    const A = pairs(a), B = pairs(b);
    let same = 0;
    for (const x of A) if (B.has(x)) same++;
    return same / Math.min(A.size, B.size);
  }

  // Leituras mais completas e mais confiáveis valem mais.
  const scoreOf = lines => lines.reduce((s, l) => s + l.words.reduce((k, w) => k + (w.confidence - 50) * w.text.length, 0), 0);

  function cleanText(lines, lang) {
    const out = [];
    for (const l of lines) {
      if (lang === 'eng') {
        const words = l.words.filter(w => w.confidence > 35).map(w => w.text);
        const text = words.join(' ').replace(/\|/g, 'I').replace(/^[^\w"'¿¡(]+/, '').trim();
        const letters = (text.match(/[a-z]/gi) || []).length;
        if (l.confidence > 55 && letters >= 2 && /[aeiouy]/i.test(text) && (letters > 3 || l.confidence > 75) && letters / text.replace(/\s/g, '').length > 0.6) out.push({ text, letters, confidence: l.confidence });
      } else {
        const text = l.words.map(w => w.text).join('').replace(/\s/g, '');
        const han = (text.match(/[\u4e00-\u9fff]/g) || []).length;
        if (l.confidence > 55 && han >= 2 && han / text.length > 0.6) out.push({ text, letters: han * 3, confidence: l.confidence });
      }
    }
    // Linha curtinha e duvidosa ao lado de uma frase é sujeira do outro idioma.
    const most = Math.max(0, ...out.map(o => o.letters));
    return out.filter(o => o.letters === most || o.letters > 8 || o.confidence > 82).map(o => o.text).join(lang === 'eng' ? ' ' : '，');
  }

  async function recognize(found, image, seq, mine) {
    const lang = cfg.lang === 'auto' ? ocr.lang : cfg.lang;
    let used = lang;
    let lines = await readImage(image, lang);
    let text = cleanText(lines, lang);
    if (mine !== session) return;
    if (!text && cfg.lang === 'auto' && ++ocr.misses % 3 === 0) {
      // Não está dando certo nesse idioma: tenta o outro.
      used = lang === 'eng' ? 'chi_sim' : 'eng';
      lines = await readImage(image, used);
      text = cleanText(lines, used);
      if (mine !== session) return;
      if (text) ocr.lang = used;
    }
    if (!text) { if (seq === ocr.seq) hide(); return; }
    ocr.misses = 0;
    ocr.hits++;
    // Mesma frase relida com o fundo diferente: fica com a melhor leitura.
    const score = scoreOf(lines);
    if (ocr.last && alike(ocr.last.text, text) > 0.6 && ocr.last.score >= score) text = ocr.last.text;
    else ocr.last = { text, score };
    const pt = await translate(text, used === 'eng' ? 'en' : 'zh');
    if (mine !== session || seq !== ocr.seq || state !== 'ocr') return;
    show(pt, found.box);
  }

  function tick() {
    if (state !== 'ocr') return;
    const v = videoEl(), p = playerEl();
    if (!v || !v.videoWidth || p.classList.contains('ad-showing')) { hide(); return; }
    if (v.paused && ocr.mask && ocr.time === v.currentTime) return;
    ocr.time = v.currentTime;

    const H = Math.round(WIDTH * v.videoHeight / v.videoWidth * (BOTTOM - TOP));
    if (work.width !== WIDTH || work.height !== H) { work.width = WIDTH; work.height = H; ocr.mask = null; }
    ctx.drawImage(v, 0, v.videoHeight * TOP, v.videoWidth, v.videoHeight * (BOTTOM - TOP), 0, 0, WIDTH, H);
    const found = LegendaDetector.detect(ctx.getImageData(0, 0, WIDTH, H).data, WIDTH, H);

    if (!found) {
      if (++ocr.empty >= 2) { ocr.mask = null; ocr.last = null; ocr.seq++; hide(); }
      fallbackToAutoCaptions(v);
      return;
    }
    ocr.empty = 0;
    // Relê se a frase mudou ou se ainda estava aparecendo (surgiram mais letras).
    const ink = found.mask.reduce((s, x) => s + x, 0);
    if (ocr.mask && ink < ocr.ink * 1.12 && LegendaDetector.similarity(ocr.mask, found.mask) > 0.6) return;
    if (ocr.busy) return;            // tenta de novo no próximo ciclo

    ocr.mask = found.mask;
    ocr.ink = ink;
    const seq = ++ocr.seq, mine = session, current = ocr;
    current.busy = true;
    recognize(found, makeCrop(found, WIDTH, H), seq, mine)
      .catch(e => {
        if (mine !== session) return;
        console.warn('[Legenda Donghua]', e);
        current.mask = null;
        if (!current.warned) {
          current.warned = true;
          toast(e.name === 'NotAllowedError'
            ? 'Clique em qualquer lugar da página para o Chrome liberar o tradutor.'
            : 'Legenda PT: ' + e.message);
        }
      })
      .finally(() => { current.busy = false; });
  }

  // Um minuto sem achar texto na imagem: usa a legenda automática, se existir.
  function fallbackToAutoCaptions(v) {
    if (cfg.mode !== 'auto' || ocr.hits || v.paused) return;
    ocr.started ||= Date.now();
    if (Date.now() - ocr.started < 60000) return;
    ocr.started = Infinity;
    const auto = video?.tracks.find(t => t.auto);
    if (auto && !auto.failed) auto.promoted = true;
  }

  // ---------- liga e desliga ----------
  // Faixas que servem, da melhor para a pior. As demais são traduzidas.
  function candidates() {
    const rank = t => /^pt-BR/i.test(t.lang) ? 0 : /^pt/i.test(t.lang) ? 1 : /^en/i.test(t.lang) ? 2 : /^zh/i.test(t.lang) ? 3 : 4;
    const main = video.tracks.some(t => !t.auto && rank(t) < 4);
    return video.tracks
      .filter(t => !t.auto || t.promoted || cfg.mode === 'track')
      .filter(t => cfg.mode !== 'ocr' || rank(t) < 2)
      .filter(t => t.auto || !main || rank(t) < 4)   // não insiste em dez idiomas
      .sort((a, b) => a.auto - b.auto || rank(a) - rank(b));
  }

  // A melhor faixa que tem texto neste ponto do vídeo.
  function pickTrack() {
    const now = videoEl()?.currentTime ?? 0;
    return candidates().find(t => !(t.failed > Date.now()) && !t.gaps?.some(([a, b]) => now > a + 5 && now < b - 2)) || null;
  }

  // Falha costuma ser passageira: volta a tentar em dois minutos.
  const markFailed = t => { t.failed = Date.now() + 120000; };

  // Troca de faixa quando a atual entra num buraco, e volta depois dele.
  function reselect() {
    if (state === 'off' || playerEl()?.classList.contains('ad-showing')) return;
    const best = pickTrack();
    if (best) { if (state !== 'track' || best !== watch?.track) useTrack(best); }
    else if (state === 'track' && cfg.mode !== 'track') useOcr();
  }

  function useTrack(t, again = false) {
    state = 'track';
    if (!again) watch = { track: t, played: 0, last: null, retried: false };
    trackUsed = true;
    hide();
    post({ type: 'track', again, videoId: video.videoId, vss: t.vss, translate: !/^pt/i.test(t.lang) });
    paintButton();
  }

  // Confere, enquanto o vídeo toca, se a legenda do YouTube aparece mesmo.
  // Se não vier, tenta de novo e depois passa para a próxima opção.
  let watch = null;
  function watchTrack() {
    const v = videoEl(), p = playerEl();
    if (!watch || !v || p.classList.contains('ad-showing')) return;
    const visible = [...p.querySelectorAll('.ytp-caption-segment')].some(s => s.textContent.trim());
    if (visible) { watch.seen = true; watch.track.failed = 0; }
    if (state !== 'track' || watch.seen || watch.track.gaps) return;
    const step = v.currentTime - (watch.last ?? v.currentTime);
    watch.last = v.currentTime;
    if (step > 0 && step < 5) watch.played += step;
    if (watch.played > 5 && !watch.retried) { watch.retried = true; useTrack(watch.track, true); }
    else if (watch.played > 12) markFailed(watch.track);
  }

  function useOcr() {
    session++;
    ocr = newOcr();
    state = 'ocr';
    paintButton();
    chrome.runtime.sendMessage({ to: 'background' }).catch(() => {});
  }

  function start() {
    if (!video) return;
    const track = pickTrack();
    if (track) return useTrack(track);
    if (cfg.mode === 'track') { toast('Este vídeo não tem faixa de legenda. Mude para "Automático" na extensão.'); return; }
    useOcr();
  }

  function stop() {
    session++;
    watch = null;
    state = 'off';
    hide();
    if (trackUsed) post({ type: 'track-off' });
    trackUsed = false;
    paintButton();
  }

  function toggle() {
    if (!video) { toast('Espere o vídeo começar e tente de novo.'); return; }
    const on = state === 'off';
    if (on) {
      // O clique permite que o Chrome baixe o idioma, se ainda faltar.
      translate('Hello', 'en').catch(() => {});
      start();
      if (state !== 'off') toast('Legenda em português ligada');
    } else {
      stop();
      toast('Legenda em português desligada');
    }
    cfg.channels = { ...cfg.channels, [video.channel]: on };
    chrome.storage.local.set({ channels: cfg.channels });
  }

  function onVideo(info) {
    stop();
    video = info;
    rechecks = 0;
    const remembered = cfg.channels[info.channel];
    if (remembered ?? LOOKS_DONGHUA.test(info.title + ' ' + info.author)) start();
  }

  window.addEventListener('message', e => {
    if (e.source !== window || e.data?.tag !== TAG || e.data.from !== 'page') return;
    if (e.data.type === 'info') {
      const i = e.data.info;
      const id = new URLSearchParams(location.search).get('v');
      if (i && i.videoId === id && i.videoId !== video?.videoId) onVideo(i);
      else if (i && i.videoId === id && !video.tracks.length && i.tracks.length) {
        // A lista de legendas chegou depois do vídeo.
        video.tracks = i.tracks;
        if (state === 'ocr' && pickTrack()) { session++; start(); }
      }
    }
    if (e.data.type === 'coverage' && e.data.videoId === video?.videoId) {
      const t = video.tracks.find(x => x.lang === e.data.lang && x.auto === e.data.auto);
      if (t) t.gaps = e.data.gaps;
    }
    if (e.data.type === 'track-failed' && state === 'track') {
      const t = video?.tracks.find(x => !x.auto && (x.vss === e.data.vss || x.lang === e.data.lang));
      if (t) markFailed(t);
      if (cfg.mode !== 'track') reselect();
      else toast('O YouTube recusou a tradução agora. Tente de novo em alguns minutos.');
    }
  });

  chrome.storage.onChanged.addListener(ch => {
    for (const k in ch) cfg[k] = ch[k].newValue ?? DEFAULTS[k];
    if ((ch.mode || ch.lang) && state !== 'off') { stop(); start(); }
    if (ch.size || ch.position) ocr.mask = null;
  });

  chrome.storage.local.get(DEFAULTS).then(saved => {
    cfg = saved;
    const slow = setInterval(() => {
      if (!chrome.runtime?.id) { clearInterval(slow); clearInterval(fast); hide(); return; }
      if (location.pathname !== '/watch') { if (video) { stop(); video = null; } return; }
      ensureUi();
      watchTrack();
      if (video) reselect();
      const id = new URLSearchParams(location.search).get('v');
      if (id !== video?.videoId) {
        if (video) { stop(); video = null; }
        post({ type: 'info' });
      } else if (!video.tracks.length && rechecks++ < 15) {
        post({ type: 'info' });
      }
    }, 1000);
    const fast = setInterval(tick, 250);
  });
})();
