const workers = {};

function getWorker(lang) {
  workers[lang] ??= (async () => {
    const w = await Tesseract.createWorker(lang, 1, {
      workerPath: chrome.runtime.getURL('lib/worker.min.js'),
      corePath: chrome.runtime.getURL('lib/tesseract-core-simd-lstm.wasm.js'),
      langPath: chrome.runtime.getURL('lib'),
      workerBlobURL: false,
      cacheMethod: 'none',
      gzip: true
    });
    await w.setParameters({ tessedit_pageseg_mode: '6' }); // um bloco de texto
    return w;
  })().catch(e => { delete workers[lang]; throw e; });
  return workers[lang];
}

async function read(lang, image) {
  const w = await getWorker(lang);
  const { data } = await w.recognize(image, {}, { text: true, blocks: true });
  const lines = [];
  for (const b of data.blocks || [])
    for (const p of b.paragraphs)
      for (const l of p.lines) {
        lines.push({
          confidence: l.confidence,
          words: l.words.map(x => ({ text: x.text, confidence: x.confidence }))
        });
      }
  return lines;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.to !== 'ocr') return;
  read(msg.lang, msg.image).then(lines => reply({ lines }), e => reply({ error: String(e) }));
  return true;
});
