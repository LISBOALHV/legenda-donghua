// Mantém aberta a página oculta onde roda o leitor de texto (OCR).
let creating = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['WORKERS'],
    justification: 'Ler a legenda gravada na imagem do vídeo'
  }).finally(() => { creating = null; });
  await creating;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.to !== 'background') return;
  ensureOffscreen().then(() => reply({ ok: true }), e => reply({ ok: false, error: String(e) }));
  return true;
});

// Até a 1.0.1 a opção "ler da imagem" ignorava legendas boas: volta ao automático.
chrome.runtime.onInstalled.addListener(d => {
  if (['1.0.0', '1.0.1'].includes(d.previousVersion)) chrome.storage.local.set({ mode: 'auto' });
});
