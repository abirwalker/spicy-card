/*! Spicy Card loader
 * Copyright (c) 2026 abirwalker. MIT License.
 * Source: https://github.com/abirwalker/spicy-card
 */
// Marketplace keeps loading the exact file an install was made from. Every published path holds this
// loader, so every install runs the current release. Ported from Liquid Lyrics.
(() => {
  const claimed = Symbol.for('spicy-card.loader');
  // Someone who installed several releases runs one loader per install; one release is enough.
  if (globalThis[claimed]) return;
  globalThis[claimed] = true;
  // Marketplace picks whichever jsDelivr domain answers for this user, so everything comes from the same one.
  const found = /^(.*)@([^/]+)\/Extension\/Build\//.exec(document.currentScript?.src ?? '');
  const repo = found?.[1] ?? 'https://cdn.jsdelivr.net/gh/abirwalker/spicy-card';
  const branch = found?.[2] ?? 'master';
  const load = (url, fallback) => {
    const script = document.createElement('script');
    script.dataset.spicyCardBundle = '';
    script.src = url;
    script.onerror = () => {
      script.remove();
      if (fallback) return load(fallback);
      console.error('[SpicyCardView] Could not load', url);
      globalThis.Spicetify?.showNotification?.('Spicy Card could not load. Check your connection, then restart Spotify.', true);
    };
    document.body.append(script);
  };
  // Without a release number, the branch copy is fetched at most once a day.
  const daily = `${repo}@${branch}/Extension/Build/spicy-card.js?d=${Math.floor(Date.now() / 86400000)}`;
  // A tagged file never changes, so the browser keeps it until the next release. The manifest is
  // checked at every start; a release whose tag is not pushed yet loads from the branch instead.
  fetch(`${repo}@${branch}/manifest.json`, { cache: 'no-cache', signal: AbortSignal.timeout(3000) })
    .then(response => response.ok ? response.json() : null)
    .then(manifest => {
      const version = manifest?.version;
      if (typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version)) {
        load(`${repo}@v${version}/Extension/Build/spicy-card.js`, daily);
      } else {
        load(daily);
      }
    }, () => load(daily));
})();
