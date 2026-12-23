// Acha as linhas de legenda gravadas na imagem: letras claras, de tamanho
// parecido, lado a lado e centralizadas na parte de baixo do vídeo.
const LegendaDetector = (() => {
  const isWhite = (r, g, b) => Math.min(r, g, b) > 200;
  const isYellow = (r, g, b) => r > 185 && g > 160 && b < 140;

  function components(mask, W, H) {
    const labels = new Int32Array(W * H);
    const stack = new Int32Array(W * H);
    const list = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || labels[i]) continue;
      const id = list.length + 1;
      let top = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, area = 0;
      stack[top++] = i;
      labels[i] = id;
      while (top) {
        const p = stack[--top];
        const x = p % W, y = (p / W) | 0;
        area++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const q = ny * W + nx;
            if (mask[q] && !labels[q]) { labels[q] = id; stack[top++] = q; }
          }
        }
      }
      list.push({ id, x0, x1, y0, y1, area, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
    return { labels, list };
  }

  function findLines(list, W) {
    const letters = list
      .filter(c => c.h >= 8 && c.h <= 48 && c.w <= 170 && c.area >= 12)
      .sort((a, b) => a.x0 - b.x0);
    const chains = [];
    for (const c of letters) {
      const cy = (c.y0 + c.y1) / 2;
      let best = null, bestGap = Infinity;
      for (const ch of chains) {
        const gap = c.x0 - ch.x1;
        if (gap > 34 || gap >= bestGap) continue;
        if (Math.abs(cy - ch.cy) > Math.max(ch.h, c.h) * 0.45) continue;
        best = ch;
        bestGap = gap;
      }
      if (best) {
        best.n++;
        best.x1 = Math.max(best.x1, c.x1);
        best.y0 = Math.min(best.y0, c.y0);
        best.y1 = Math.max(best.y1, c.y1);
        best.cy += (cy - best.cy) / best.n;
        best.h += (c.h - best.h) / best.n;
      } else {
        chains.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, cy, h: c.h, n: 1 });
      }
    }
    // Junta pedaços da mesma linha (letras finas podem sumir e abrir buracos).
    chains.sort((a, b) => a.x0 - b.x0);
    const joined = [];
    for (const ch of chains) {
      const prev = joined.find(j =>
        ch.x0 - j.x1 < Math.max(j.h, ch.h) * 3.5 &&
        Math.abs(ch.cy - j.cy) < Math.max(j.h, ch.h) * 0.45 &&
        Math.max(j.h, ch.h) < Math.min(j.h, ch.h) * 1.8);
      if (!prev) { joined.push({ ...ch }); continue; }
      const n = prev.n + ch.n;
      prev.cy = (prev.cy * prev.n + ch.cy * ch.n) / n;
      prev.h = (prev.h * prev.n + ch.h * ch.n) / n;
      prev.n = n;
      prev.x1 = Math.max(prev.x1, ch.x1);
      prev.y0 = Math.min(prev.y0, ch.y0);
      prev.y1 = Math.max(prev.y1, ch.y1);
    }
    return joined.filter(ch =>
      ch.n >= 3 &&
      ch.x1 - ch.x0 > ch.h * 2 &&
      Math.abs((ch.x0 + ch.x1) / 2 - W / 2) < W * 0.09
    );
  }

  // Devolve null ou { mask, box } com a máscara limpa, só com as letras.
  function detect(rgba, W, H) {
    for (const test of [isWhite, isYellow]) {
      const mask = new Uint8Array(W * H);
      for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
        if (test(rgba[p], rgba[p + 1], rgba[p + 2])) mask[i] = 1;
      }
      const { labels, list } = components(mask, W, H);
      const lines = findLines(list, W);
      if (!lines.length) continue;

      const keep = new Uint8Array(list.length + 1);
      const box = { x0: W, x1: 0, y0: H, y1: 0 };
      for (const l of lines) {
        // A legenda é centralizada: se um lado sumiu no fundo, completa por simetria.
        l.x0 = Math.max(0, Math.min(l.x0, W - l.x1));
        l.x1 = Math.min(W - 1, Math.max(l.x1, W - l.x0));
        const m = Math.round(l.h * 0.4);
        const area = { x0: l.x0 - 3, x1: l.x1 + m * 2, y0: l.y0 - m, y1: l.y1 + m };
        for (const c of list) {
          if (c.h <= 48 && c.w <= 170 && c.x0 >= area.x0 && c.x1 <= area.x1 && c.y0 >= area.y0 && c.y1 <= area.y1) keep[c.id] = 1;
        }
        box.x0 = Math.min(box.x0, l.x0);
        box.x1 = Math.max(box.x1, l.x1);
        box.y0 = Math.min(box.y0, l.y0);
        box.y1 = Math.max(box.y1, l.y1);
      }
      const clean = new Uint8Array(W * H);
      for (let i = 0; i < clean.length; i++) if (keep[labels[i]]) clean[i] = 1;
      return { mask: clean, box };
    }
    return null;
  }

  function similarity(a, b) {
    let both = 0, any = 0;
    for (let i = 0; i < a.length; i++) {
      both += a[i] & b[i];
      any += a[i] | b[i];
    }
    return any ? both / any : 1;
  }

  return { detect, similarity };
})();
