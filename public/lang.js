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
    { code: 'zh-CN', label: '中文简体 (Chinese)' },
    { code: 'ja', label: '日本語 (Japanese)' },
    { code: 'ko', label: '한국어 (Korean)' },
    { code: 'hi', label: 'हिन्दी (Hindi)' },
    { code: 'ur', label: 'اردو (Urdu)' },
    { code: 'fa', label: 'فارسی (Persian)' },
    { code: 'nl', label: 'Nederlands (Dutch)' },
    { code: 'sv', label: 'Svenska (Swedish)' },
    { code: 'pl', label: 'Polski (Polish)' },
    { code: 'el', label: 'Ελληνικά (Greek)' },
    { code: 'he', label: 'עברית (Hebrew)' },
    { code: 'id', label: 'Bahasa Indonesia' },
    { code: 'ms', label: 'Bahasa Melayu' },
    { code: 'th', label: 'ไทย (Thai)' },
    { code: 'vi', label: 'Tiếng Việt (Vietnamese)' },
    { code: 'uk', label: 'Українська (Ukrainian)' },
    { code: 'ro', label: 'Română (Romanian)' },
    { code: 'bn', label: 'বাংলা (Bengali)' },
    { code: 'sw', label: 'Kiswahili (Swahili)' }
  ];

  function injectStyles() {
    if (document.getElementById('mw-lang-style')) return;
    const style = document.createElement('style');
    style.id = 'mw-lang-style';
    style.textContent = `
      .mw-lang-switcher-wrap {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        background: #ffffff !important;
        border: 1.5px solid rgba(22, 101, 52, 0.35) !important;
        border-radius: 999px !important;
        padding: 5px 12px !important;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08) !important;
        color: #14532d !important;
        font-family: inherit !important;
        font-size: 0.88rem !important;
        font-weight: 700 !important;
        z-index: 99999 !important;
      }
      .mw-lang-switcher-wrap select {
        appearance: auto !important;
        -webkit-appearance: menulist !important;
        background: transparent !important;
        color: #0f172a !important;
        border: none !important;
        outline: none !important;
        font-size: 0.86rem !important;
        font-weight: 700 !important;
        cursor: pointer !important;
        max-width: 155px !important;
        padding: 2px 4px !important;
      }
      .mw-lang-floating-corner {
        position: fixed !important;
        bottom: 18px !important;
        left: 18px !important;
      }
      .goog-te-banner-frame.skiptranslate,
      .goog-te-balloon-frame,
      #goog-gt-tt,
      .VIpgJd-ZVi9od-ORHb-OEVmcd {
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

  function triggerGoogleTranslate(langCode, attempt) {
    const tries = attempt || 0;
    const combo = document.querySelector('select.goog-te-combo');
    if (combo) {
      combo.value = langCode;
      combo.dispatchEvent(new Event('change'));
    } else if (tries < 15) {
      setTimeout(() => triggerGoogleTranslate(langCode, tries + 1), 300);
    }
  }

  function mountSwitcher() {
    injectStyles();
    const saved = localStorage.getItem(LANG_STORAGE_KEY) || 'ar';
    applyDirection(saved);

    if (!document.getElementById('mwLangSelect')) {
      const box = document.createElement('div');
      box.className = 'mw-lang-switcher-wrap';
      box.title = 'تغيير لغة الموقع';

      const icon = document.createElement('span');
      icon.textContent = '🌐';
      icon.style.fontSize = '1rem';

      const select = document.createElement('select');
      select.id = 'mwLangSelect';
      select.setAttribute('aria-label', 'تغيير لغة الموقع');

      ALL_LANGUAGES.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.code;
        opt.textContent = item.label;
        if (item.code === saved) opt.selected = true;
        select.appendChild(opt);
      });

      box.appendChild(icon);
      box.appendChild(select);

      const headerSlot = document.getElementById('mw-lang-slot') || document.querySelector('.nav-links') || document.querySelector('.navbar');
      if (headerSlot) {
        headerSlot.appendChild(box);
      } else {
        box.classList.add('mw-lang-floating-corner');
        document.body.appendChild(box);
      }

      select.addEventListener('change', () => {
        const chosen = select.value;
        localStorage.setItem(LANG_STORAGE_KEY, chosen);
        setTranslateCookie(chosen);
        applyDirection(chosen);
        if (chosen === 'ar') {
          location.reload();
        } else {
          triggerGoogleTranslate(chosen, 0);
        }
      });
    }

    if (!document.getElementById('google_translate_element')) {
      const hiddenHost = document.createElement('div');
      hiddenHost.id = 'google_translate_element';
      hiddenHost.style.display = 'none';
      document.body.appendChild(hiddenHost);
    }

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
          triggerGoogleTranslate(saved, 0);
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