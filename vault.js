// Used only in the extension's settings page and service worker.
// Local overrides take precedence. Never copy existing synchronized secrets to a new location silently.
const Vault = (() => {
  'use strict';
  const fields = Catalog.ids.flatMap(id => Catalog.engines[id].fields.map(field => id + '-' + field));
  fields.push('ocrKey');
  async function load() {
    const [old, current] = await Promise.all([
      chrome.storage.sync.get({ engineConfigs: {}, ocrKey: '' }),
      chrome.storage.local.get({ providerOptions: {} })
    ]);
    const all = { ...old.engineConfigs, ocrKey: old.ocrKey, ...current.providerOptions };
    return Object.fromEntries(fields.map(key => [key, typeof all[key] === 'string' ? all[key].trim() : '']));
  }
  async function save(changes) {
    const { providerOptions } = await chrome.storage.local.get({ providerOptions: {} });
    for (const field of fields) {
      if (Object.hasOwn(changes, field)) providerOptions[field] = changes[field].trim();
    }
    await chrome.storage.local.set({ providerOptions });
  }
  return { load, save, fields };
})();
