import React, { createContext, useContext, useState } from 'react';
import { TRANSLATIONS, UiLang } from '../lib/i18n';

const LANG_KEY = 'sros_ui_lang';

interface I18nContextValue {
  lang: UiLang;
  setLang: (lang: UiLang) => void;
  t: (typeof TRANSLATIONS)['en'] | (typeof TRANSLATIONS)['ta'];
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<UiLang>(() => {
    try {
      const saved = window.localStorage.getItem(LANG_KEY);
      return saved === 'ta' ? 'ta' : 'en';
    } catch {
      return 'en';
    }
  });

  const setLang = (next: UiLang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_KEY, next);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
  };

  React.useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  return <I18nContext.Provider value={{ lang, setLang, t: TRANSLATIONS[lang] }}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
