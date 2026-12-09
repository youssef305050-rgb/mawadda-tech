(function () {
  const LANG_STORAGE_KEY = 'mawadda_selected_lang';
  const ALL_LANGUAGES = [
    { code: 'ar', label: 'العربية (Arabic)' },
    { code: 'en', label: 'English' },
    { code: 'fr', label: 'Français (French)' },
    { code: 'de', label: 'Deutsch (German)' },
    { code: 'es', label: 'Español (Spanish)' },
    { code: 'it', label: 'Italiano (Italian)' },
    { code: 'pt', label: 'Português (Portuguese)' },
    { code: 'ru', label: 'Русский (Russian)' },
    { code: 'tr', label: 'Türkçe (Turkish)' },
    { code: 'zh-CN', label: '中文简体 (Chinese Simplified)' },
    { code: 'zh-TW', label: '中文繁體 (Chinese Traditional)' },
    { code: 'ja', label: '日本語 (Japanese)' },
    { code: 'ko', label: '한국어 (Korean)' },
    { code: 'hi', label: 'हिन्दी (Hindi)' },
    { code: 'ur', label: 'اردو (Urdu)' },
    { code: 'fa', label: 'فارسی (Persian)' },
    { code: 'nl', label: 'Nederlands (Dutch)' },
    { code: 'sv', label: 'Svenska (Swedish)' },
    { code: 'no', label: 'Norsk (Norwegian)' },
    { code: 'da', label: 'Dansk (Danish)' },
    { code: 'fi', label: 'Suomi (Finnish)' },
    { code: 'pl', label: 'Polski (Polish)' },
    { code: 'cs', label: 'Čeština (Czech)' },
    { code: 'el', label: 'Ελληνικά (Greek)' },
    { code: 'he', label: 'עברית (Hebrew)' },
    { code: 'id', label: 'Bahasa Indonesia' },
    { code: 'ms', label: 'Bahasa Melayu' },
    { code: 'th', label: 'ไทย (Thai)' },
    { code: 'vi', label: 'Tiếng Việt (Vietnamese)' },
    { code: 'uk', label: 'Українська (Ukrainian)' },
    { code: 'ro', label: 'Română (Romanian)' },
    { code: 'hu', label: 'Magyar (Hungarian)' },
    { code: 'bn', label: 'বাংলা (Bengali)' },
    { code: 'sw', label: 'Kiswahili (Swahili)' }
  ];

  function injectStyles() {
    if (document.getElementById('mw-lang-style')) return;
    const style = document.createElement('style');
    style.id = 'mw-lang-style';
    style.textContent = `
      .mw-lang-box {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: rgba(15, 23, 42, 0.88);
        border: 1px solid rgba(148, 163, 184, 0.45);
        border-radius: 10px;
        padding: 5px 10px;
        color: #f8fafc;
        font-size: 0.9rem;
        z-index: 9999;
      }
      .mw-lang-box select {
        background: #0f172a;
        color: #f8fafc;
        border: none;
        outline: none;
        font-size: 0.88rem;
        cursor: pointer;
        max-width: 190px;
        appearance: auto !important;
      }
      .mw-lang-floating {
        position: fixed;
        top: 14px;
        left: 14px;
      }
      .goog-te-banner-frame.skiptranslate,
      .goog-te-balloon-frame,
      #goog-gt-tt {
        display: none !important;
      }
      body {
        top: 0 !important;
      }
    `;
    document.head.appendChild(style);
  }

  function setTranslateCookie(langCode) {
    const val = langCode === 'ar' ? '' : `/ar/${langCode}`;
    document.cookie = `googtrans=${val}; path=/`;
    if (location.hostname && location.hostname !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)) {
      document.cookie = `googtrans=${val}; path=/; domain=.${location.hostname}`;
    }
  }

  function applyDirection(langCode) {
    const rtlLangs = ['ar', 'ur', 'fa', 'he'];
    document.documentElement.lang = langCode;
    document.documentElement.dir = rtlLangs.includes(langCode) ? 'rtl' : 'ltr';
  }

  function triggerGoogleTranslate(langCode) {
    const combo = document.querySelector('select.goog-te-combo');
    if (combo) {
      combo.value = langCode;
      combo.dispatchEvent(new Event('change'));
    }
  }

  function mountSwitcher() {
    if (document.getElementById('mwLangSelect')) return;
    injectStyles();

    const saved = localStorage.getItem(LANG_STORAGE_KEY) || 'ar';
    applyDirection(saved);

    const box = document.createElement('div');
    box.className = 'mw-lang-box';

    const icon = document.createElement('span');
    icon.textContent = '🌐';

    const select = document.createElement('select');
    select.id = 'mwLangSelect';
    select.setAttribute('aria-label', 'اختر لغة الموقع');

    ALL_LANGUAGES.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.code;
      opt.textContent = item.label;
      if (item.code === saved) opt.selected = true;
      select.appendChild(opt);
    });

    box.appendChild(icon);
    box.appendChild(select);

    const navTarget = document.querySelector('.nav-links') || document.querySelector('.navbar');
    if (navTarget) {
      navTarget.appendChild(box);
    } else {
      box.classList.add('mw-lang-floating');
      document.body.appendChild(box);
    }

    const hiddenHost = document.createElement('div');
    hiddenHost.id = 'google_translate_element';
    hiddenHost.style.display = 'none';
    document.body.appendChild(hiddenHost);

    select.addEventListener('change', () => {
      const chosen = select.value;
      localStorage.setItem(LANG_STORAGE_KEY, chosen);
      setTranslateCookie(chosen);
      applyDirection(chosen);
      triggerGoogleTranslate(chosen);
      location.reload();
    });

    window.googleTranslateElementInit = function () {
      if (window.google && window.google.translate) {
        new window.google.translate.TranslateElement(
          {
            pageLanguage: 'ar',
            includedLanguages: ALL_LANGUAGES.map(l => l.code).join(','),
            autoDisplay: false
          },
          'google_translate_element'
        );
        if (saved !== 'ar') {
          setTimeout(() => triggerGoogleTranslate(saved), 350);
        }
      }
    };

    if (!document.getElementById('mw-gt-script')) {
      const script = document.createElement('script');
      script.id = 'mw-gt-script';
      script.src = 'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
      script.async = true;
      document.body.appendChild(script);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountSwitcher);
  } else {
    mountSwitcher();
  }
})();
