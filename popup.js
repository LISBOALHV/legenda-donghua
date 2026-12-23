const DEFAULTS = { mode: 'auto', lang: 'auto', size: 100, position: 'cover' };
const $ = id => document.getElementById(id);
const label = () => { $('sizeText').textContent = $('size').value + '%'; };

chrome.storage.local.get(DEFAULTS).then(cfg => {
  for (const id in DEFAULTS) {
    $(id).value = cfg[id];
    $(id).addEventListener('change', () => {
      chrome.storage.local.set({ [id]: id === 'size' ? Number($(id).value) : $(id).value });
    });
  }
  label();
  $('size').addEventListener('input', label);
});
