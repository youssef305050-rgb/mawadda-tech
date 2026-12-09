(function () {
  if (document.getElementById('mawaddaLangSwitcher')) return;

  const style = document.createElement('style');
  style.textContent = `
    #mawaddaLangSwitcher {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(30, 41, 59, 0.85);
      border: 1px solid rgba(148, 163, 184, 0.35);
      border-radius: 999px;
      padding: 4px 10px;
      color: #f8fafc;
      font-size: 0.85rem;
      margin-inline-start: 8px;
    }
    #mawaddaLangSelect {
      background: transparent;
      color: inherit;
      border: none;
      outline: none;
      font-size: 0.85rem;
      cursor: pointer;
    }
    #mawaddaLangSelect option {
      background: #0f172a;
      color: #f8fafc;
    }
    .goog-te-banner-frame.skiptranslate,
    #goog-gt-tt,
    .goog-te-balloon-frame {
      display: none !important;
    }
    body {
      top: 0 !important;
    }
  `;
  document.head.appendChild(style);

  const languages = [
    { code: 'ar', label: 'العربية' },
    { code: 'en', label: 'English' },
    { code: 'fr', label: 'Français' },
    { code: 'de', label: 'Deutsch' },
    { code: 'tr', label: 'Türkçe' },
    { code: 'es', label: 'Español' },
    { code: 'it', label: 'Italiano' },
    { code: 'ru', label: 'Русский' },
    { code: 'pt', label: 'Português' },
    { code: 'zh-CN', label: '中文' },
    { code: 'ja', label: '日本語' },
    { code: 'ko', label: '한국어' },
    { code: 'hi', label: 'हिन्दी' },
    { code: 'ur', label: 'اردو' }
  ];

  const wrapper = document.createElement('div');
  wrapper.id = 'mawaddaLangSwitcher';
  wrapper.title = 'تغيير لغة الموقع';

  const icon = document.createElement('span');
  icon.textContent = '🌐';

  const select = document.createElement('select');
  select.id = 'mawaddaLangSelect';
  select.setAttribute('aria-label', 'تغيير لغة الموقع');

  languages.forEach(lang => {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.label;
    select.appendChild(opt);
  });

  wrapper.appendChild(icon);
  wrapper.appendChild(select);

  const navTarget = document.querySelector('.nav-links') || document.querySelector('.navbar');
  if (navTarget) {
    navTarget.appendChild(wrapper);
  } else {
    wrapper.style.position = 'fixed';
    wrapper.style.top = '12px';
    wrapper.style.left = '12px';
    wrapper.style.zIndex = '9999';
    document.body.appendChild(wrapper);
  }

  const hiddenDiv = document.createElement('div');
  hiddenDiv.id = 'google_translate_element';
  hiddenDiv.style.display = 'none';
  document.body.appendChild(hiddenDiv);

  function setGoogTransCookie(targetLang) {
    const val = targetLang === 'ar' ? '' : `/ar/${targetLang}`;
    document.cookie = `googtrans=${val}; path=/`;
    if (location.hostname && location.hostname !== 'localhost') {
      document.cookie = `googtrans=${val}; path=/; domain=.${location.hostname}`;
    }
  }

  const savedLang = localStorage.getItem('mawadda_lang') || 'ar';
  select.value = savedLang;
  if (savedLang !== 'ar') {
    setGoogTransCookie(savedLang);
    document.documentElement.dir = 'ltr';
  }

  select.addEventListener('change', () => {
    const chosen = select.value;
    localStorage.setItem('mawadda_lang', chosen);
    setGoogTransCookie(chosen);
    location.reload();
  });

  window.googleTranslateElementInit = function () {
    if (window.google && window.google.translate) {
      new window.google.translate.TranslateElement(
        { pageLanguage: 'ar', autoDisplay: false },
        'google_translate_element'
      );
    }
  };

  if (savedLang !== 'ar') {
    const gtScript = document.createElement('script');
    gtScript.src = 'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
    gtScript.async = true;
    document.body.appendChild(gtScript);
  }
})();