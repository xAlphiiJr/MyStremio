/**
 * @name Double-Tap Seek
 * @description Skip back or forward: double-tap the left or right half of the picture on a phone, left/right on a TV remote (configurable interval)
 * @version 1.0.0
 * @author MyStremio
 * @category player
 */
// Android only. The taps themselves are handled with the other player touch gestures in
// app/src/main/assets/android/mobile.js; this plugin switches the gesture on and holds its setting.
(function () {
  'use strict';

  const PLUGIN_ID = 'double-tap-seek';
  const SETTING = 'skipSeconds';
  const DEFAULT_SEC = 10;

  function normalize(raw) {
    const n = Number(String(raw ?? '').trim().replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.min(600, Math.max(1, Math.round(n))) : DEFAULT_SEC;
  }

  async function init() {
    const api = window.StremioCustomAPI || window.StremioEnhancedAPI;
    window.__mystremioDoubleTapSeconds = DEFAULT_SEC;
    if (!api) return;
    try {
      await api.registerSettings(PLUGIN_ID, [
        {
          key: SETTING,
          type: 'input',
          inputType: 'number',
          label: 'Skip interval (seconds)',
          description: 'Seconds to skip with a double tap (1–600).',
          placeholder: String(DEFAULT_SEC),
          defaultValue: String(DEFAULT_SEC),
        },
      ]);
    } catch (_) {
      /* already registered */
    }
    try {
      window.__mystremioDoubleTapSeconds = normalize(await api.getSetting(PLUGIN_ID, SETTING));
    } catch (_) {
      /* keep the default */
    }
    api.onSettingsSaved?.(PLUGIN_ID, async (payload) => {
      const raw = payload && payload[SETTING] != null ? payload[SETTING] : await api.getSetting(PLUGIN_ID, SETTING);
      window.__mystremioDoubleTapSeconds = normalize(raw);
    });
  }

  init();
})();
