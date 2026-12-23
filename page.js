// Roda dentro da página: conversa com o player do YouTube.
(() => {
  const TAG = 'legenda-donghua';
  let wanted = null;   // faixa de legenda pedida pela extensão
  const player = () => document.getElementById('movie_player');
  const send = data => window.postMessage({ tag: TAG, from: 'page', ...data }, location.origin);

  // Avisa se o YouTube recusar a legenda traduzida ou mandar ela vazia.
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      if (e.name.includes('/api/timedtext') && e.name.includes('tlang=') && (e.responseStatus >= 400 || e.decodedBodySize === 0)) {
        const lang = new URL(e.name).searchParams.get('lang');
        send({ type: 'track-failed', lang });
      }
    }
  }).observe({ type: 'resource' });

  // Lê as legendas que o player baixa para saber se elas têm buracos: em
  // compilações longas é comum um idioma sumir por horas.
  const coverage = {};
  function inspect(url, body) {
    try {
      const q = new URL(url, location.href).searchParams;
      const data = typeof body === 'string' ? JSON.parse(body) : body;
      const gaps = [];
      let end = 0;
      for (const e of data.events || []) {
        if (!e.segs?.some(s => s.utf8?.trim())) continue;
        const start = e.tStartMs / 1000;
        if (start - end > 120) gaps.push([end, start]);
        end = Math.max(end, start + (e.dDurationMs || 0) / 1000);
      }
      gaps.push([end, 1e9]);
      const auto = q.get('kind') === 'asr';
      coverage[q.get('v') + q.get('lang') + auto] = gaps;
      send({ type: 'coverage', videoId: q.get('v'), lang: q.get('lang'), auto, gaps });
    } catch { /* formato desconhecido: segue sem essa informação */ }
  }
  const isCaption = u => String(u).includes('/api/timedtext');
  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (isCaption(url)) {
      this.addEventListener('load', () => {
        if (this.status === 200) inspect(url, ['', 'text'].includes(this.responseType) ? this.responseText : this.response);
      });
    }
    return xhrOpen.apply(this, arguments);
  };
  const realFetch = window.fetch;
  window.fetch = function (input) {
    const result = realFetch.apply(this, arguments);
    const url = input?.url || input;
    if (isCaption(url)) result.then(r => r.ok && r.clone().text().then(t => inspect(url, t))).catch(() => {});
    return result;
  };

  function info() {
    const p = player();
    if (!p?.getPlayerResponse || p.classList.contains('ad-showing')) return null;
    const r = p.getPlayerResponse();
    const d = r?.videoDetails;
    if (!d) return null;
    const tracks = r.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    return {
      videoId: d.videoId, title: d.title, author: d.author || '', channel: d.channelId, live: !!d.isLive,
      tracks: tracks.map(t => ({ lang: t.languageCode, auto: t.kind === 'asr', vss: t.vssId, gaps: coverage[d.videoId + t.languageCode + (t.kind === 'asr')] }))
    };
  }

  // O player reinicia as legendas ao carregar e depois de anúncios, então a
  // escolha é conferida e reaplicada até firmar. Depois disso o usuário manda.

  function applyTrack() {
    const p = player();
    if (!wanted || !p?.getOption || p.classList.contains('ad-showing')) return;
    if (p.getVideoData?.().video_id !== wanted.videoId) return;
    const cur = p.getOption('captions', 'track') || {};
    const ok = cur.vss_id === wanted.vss && (cur.translationLanguage?.languageCode === 'pt') === wanted.translate;
    if (ok) {
      if (++wanted.stable >= 5) wanted = null;
      return;
    }
    wanted.stable = 0;
    if (++wanted.tries > 20) { send({ type: 'track-failed', vss: wanted.vss }); wanted = null; return; }
    p.loadModule('captions');
    const t = (p.getOption('captions', 'tracklist', { includeAsr: true }) || []).find(x => x.vss_id === wanted.vss);
    if (!t) return;
    p.setOption('captions', 'track', wanted.translate
      ? { ...t, translationLanguage: { languageCode: 'pt', languageName: 'Português' } }
      : t);
  }
  setInterval(applyTrack, 700);
  window.addEventListener('message', e => {
    if (e.source !== window || e.data?.tag !== TAG || e.data.from !== 'content') return;
    const m = e.data;
    if (m.type === 'info') send({ type: 'info', info: info() });
    if (m.type === 'track') { if (m.again) player()?.setOption?.('captions', 'track', {}); wanted = { videoId: m.videoId, vss: m.vss, translate: m.translate, stable: 0, tries: 0 }; applyTrack(); }
    if (m.type === 'track-off') { wanted = null; player()?.setOption?.('captions', 'track', {}); }
  });
})();
