import { createContext, useContext } from 'react';

export type T = (key: string, params?: Record<string, string | number>) => string;

// 서버에서는 서버의 t(), 브라우저에서는 페이지에 실린 문구로 만든 t() 를 넣는다.
export const I18n = createContext<T>(key => key);
export const useT = () => useContext(I18n);

export const messagesT = (messages: Record<string, string>): T => (key, params = {}) =>
  (messages[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
