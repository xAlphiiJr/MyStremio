// MyStremio's TV UI in the Stremio interface language (Settings > Interface language of the account).
// The English text is the key and the fallback: msT('Season {n}', { n: 2 }). locales/<code>.js holds one language,
// <code> = the first code of that language in Stremio's interfaceLanguages.json.
(function () {
  'use strict';
  // Stremio stores either code of a language ('de-DE' or 'deu'); every code, lower case -> the first one.
  var ALIAS = { 'ar-ar': 'ar-AR', 'ara': 'ar-AR', 'be-by': 'be-BY', 'bel': 'be-BY', 'bg-bg': 'bg-BG', 'bul': 'bg-BG', 'bn-bd': 'bn-Bd', 'ben': 'bn-Bd', 'ca-es': 'ca-ES', 'cat': 'ca-ES', 'cs-cz': 'cs-CZ', 'ces': 'cs-CZ', 'da-dk': 'da-DK', 'dan': 'da-DK', 'de-de': 'de-DE', 'deu': 'de-DE', 'el-gr': 'el-GR', 'ell': 'el-GR', 'en-us': 'en-US', 'eng': 'en-US', 'eo-eo': 'eo-EO', 'epo': 'eo-EO', 'es-es': 'es-ES', 'spa': 'es-ES', 'et-ee': 'et-EE', 'est': 'et-EE', 'eu-es': 'eu-ES', 'eus': 'eu-ES', 'fa-ir': 'fa-IR', 'fas': 'fa-IR', 'fi-fi': 'fi-FI', 'fin': 'fi-FI', 'fr-fr': 'fr-FR', 'fre': 'fr-FR', 'he-il': 'he-IL', 'heb': 'he-IL', 'hi-in': 'hi-IN', 'hin': 'hi-IN', 'hr-hr': 'hr-HR', 'hrv': 'hr-HR', 'hu-hu': 'hu-HU', 'hun': 'hu-HU', 'id-id': 'id-ID', 'ind': 'id-ID', 'it-it': 'it-IT', 'ita': 'it-IT', 'ja-jp': 'ja-JP', 'jpn': 'ja-JP', 'ko-kr': 'ko-KR', 'kor': 'ko-KR', 'lt-lt': 'lt-LT', 'lit': 'lt-LT', 'mk-mk': 'mk-MK', 'mkd': 'mk-MK', 'my-bm': 'my-BM', 'mya': 'my-BM', 'ne-np': 'ne-NP', 'nep': 'ne-NP', 'nb-no': 'nb-NO', 'nob': 'nb-NO', 'nl-nl': 'nl-NL', 'nld': 'nl-NL', 'nn-no': 'nn-NO', 'nno': 'nn-NO', 'pa-in': 'pa-IN', 'pan': 'pa-IN', 'pl-pl': 'pl-PL', 'pol': 'pl-PL', 'pt-br': 'pt-BR', 'por': 'pt-BR', 'pt-pt': 'pt-PT', 'ro-ro': 'ro-RO', 'ron': 'ro-RO', 'ru-ru': 'ru-RU', 'rus': 'ru-RU', 'sk-sk': 'sk-SK', 'slk': 'sk-SK', 'sl-sl': 'sl-SL', 'slv': 'sl-SL', 'sr-rs': 'sr-RS', 'srp': 'sr-RS', 'sv-se': 'sv-SE', 'swe': 'sv-SE', 'te-in': 'te-IN', 'tel': 'te-IN', 'tl-tm': 'tl-TM', 'tam': 'tl-TM', 'tr-tr': 'tr-TR', 'tur': 'tr-TR', 'uk-ua': 'uk-UA', 'ukr': 'uk-UA', 'ur-pk': 'ur-PK', 'urd': 'ur-PK', 'vi-vn': 'vi-VN', 'vie': 'vi-VN', 'zh-cn': 'zh-CN', 'zho': 'zh-CN', 'zh-hk': 'zh-HK', 'zh-tw': 'zh-TW' };
  var KEY = 'mystremio.tv.language';
  // Stremio's interface languages (interfaceLanguages.json): [first code, name in that language].
  var LANGUAGES = [['ar-AR', 'العربية'], ['be-BY', 'Беларуская'], ['bg-BG', 'български език'], ['bn-Bd', 'বাংলা'], ['ca-ES', 'català'], ['cs-CZ', 'čeština'], ['da-DK', 'dansk'], ['de-DE', 'Deutsch'], ['el-GR', 'ελληνικά'], ['en-US', 'English'], ['eo-EO', 'Esperanto'], ['es-ES', 'español'], ['et-EE', 'Eesti'], ['eu-ES', 'euskara'], ['fa-IR', 'فارسی'], ['fi-FI', 'Suomi'], ['fr-FR', 'Français'], ['he-IL', 'עברית'], ['hi-IN', 'हिन्दी'], ['hr-HR', 'hrvatski jezik'], ['hu-HU', 'magyar'], ['id-ID', 'Bahasa Indonesia'], ['it-IT', 'italiano'], ['ja-JP', '日本語 (にほんご)'], ['ko-KR', '한국어'], ['lt-LT', 'Lietuvių'], ['mk-MK', 'македонски јазик'], ['my-BM', 'ဗမာစာ'], ['ne-NP', 'नेपाली'], ['nb-NO', 'Norsk bokmål'], ['nl-NL', 'Nederlands'], ['nn-NO', 'Norsk nynorsk'], ['pa-IN', 'ਪੰਜਾਬੀ'], ['pl-PL', 'język polski'], ['pt-BR', 'português Brazil'], ['pt-PT', 'português'], ['ro-RO', 'Română'], ['ru-RU', 'русский язык'], ['sk-SK', 'Slovenčina'], ['sl-SL', 'slovenski jezik'], ['sr-RS', 'српски језик'], ['sv-SE', 'Svenska'], ['te-IN', 'తెలుగు'], ['tl-TM', 'தமிழ்'], ['tr-TR', 'Türkçe'], ['uk-UA', 'українська мова'], ['ur-PK', 'اُرْدُو'], ['vi-VN', 'Tiếng Việt'], ['zh-CN', '中文(中华人民共和国)'], ['zh-HK', '中文(香港特别行政區)'], ['zh-TW', '中文(台灣)']];
  var catalogs = {}, stremio = {}, current = 'en-US', loading = null, changed = null;

  function code(language) {
    var c = String(language || '').toLowerCase();
    return ALIAS[c] || 'en-US';
  }
  function fill(text, vars) {
    return vars ? text.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? String(vars[k]) : m; }) : text;
  }
  /** The text in the interface language, with {name} filled from vars. */
  window.msT = function (text, vars) { return fill((catalogs[current] || {})[text] || text, vars); };
  /** A text Stremio itself translates, by its key in Stremio's own translations (stremio-translations), else fallback. */
  window.msS = function (key, fallback) { return (stremio[current] || {})[key] || fallback; };
  /** Marks an English text as a key where it is defined; msT translates it where it is shown. */
  window.msK = function (text) { return text; };

  // Elements of index.html marked data-t: their own text and their aria-label / title.
  function apply(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll('[data-t]'), function (el) {
      var en = el._msEn || (el._msEn = { label: el.getAttribute('aria-label'), title: el.getAttribute('title'), text: [] });
      Array.prototype.forEach.call(el.childNodes, function (n, i) {
        if (n.nodeType !== 3 || !n.nodeValue.trim()) return;
        if (!(i in en.text)) en.text[i] = n.nodeValue;
        n.nodeValue = msT(en.text[i]);
      });
      if (en.label) el.setAttribute('aria-label', msT(en.label));
      if (en.title) el.setAttribute('title', msT(en.title));
    });
  }

  function load(lang, done) {
    if (lang === 'en-US' || catalogs[lang]) return done();
    loading = lang;
    var s = document.createElement('script');
    s.src = 'locales/' + lang + '.js';
    s.onload = s.onerror = function () { if (loading === lang) { loading = null; done(); } };
    document.head.appendChild(s);
  }

  window.MsI18n = {
    add: function (lang, catalog, own) { catalogs[lang] = catalog; stremio[lang] = own || {}; },
    apply: apply,
    language: function () { return current; },
    /** [code, name] of every interface language, for the picker; code() gives the entry of a stored value. */
    languages: function () { return LANGUAGES; },
    code: code,
    /** Switches to the account's interface language; changed() runs once its texts are in. */
    use: function (language) {
      var lang = code(language);
      if (lang === current || lang === loading) return;
      load(lang, function () {
        current = lang;
        try { localStorage.setItem(KEY, lang); } catch (e) { /* the next start begins in English */ }
        apply();
        if (changed) changed();
      });
    },
    onChange: function (callback) { changed = callback; },
  };

  // The language of the last start, before the scripts after this one run: the first screen is already translated.
  try { current = localStorage.getItem(KEY) || 'en-US'; } catch (e) { /* English */ }
  if (current !== 'en-US') document.write('<script src="locales/' + current + '.js"><\/script>');
  document.addEventListener('DOMContentLoaded', function () { apply(); });
})();
