/**
 * crossAppSsoService.ts
 * Émetteur SSO sortant de Cantador vers les applications O Girador (`getCrossAppAuthToken`)
 * avec repli gracieux vers l'URL directe en mode invité, hors-ligne ou en cas d'erreur (< 120 L utiles).
 */
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../firebase/config';
import { getEcosystemAppUrl, type EcosystemApp } from '../utils/ecosystemUrls';

export interface CrossAppSsoDeps {
  isAuthenticated?: () => boolean;
  isOnline?: () => boolean;
  requestToken?: () => Promise<string | null>;
  openWindow?: (url: string, target: string, features?: string) => Window | null;
  navigateCurrent?: (url: string) => void;
}

export interface LaunchCrossAppOptions {
  appLabel?: string;
  forceSameTab?: boolean;
  appKey?: EcosystemApp;
  deps?: CrossAppSsoDeps;
}

function isBrowserOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function buildSsoTargetUrl(targetUrl: string, token: string | null): string {
  if (!token) return targetUrl;
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'https://cantador.o-girador.com';
    const urlObj = new URL(targetUrl, base);
    urlObj.searchParams.set('ssoToken', token);
    return urlObj.toString();
  } catch {
    return targetUrl;
  }
}

export async function requestCrossAppSsoToken(
  deps?: Pick<CrossAppSsoDeps, 'isAuthenticated' | 'isOnline' | 'requestToken'>
): Promise<string | null> {
  const online = deps?.isOnline ? deps.isOnline() : isBrowserOnline();
  if (!online) return null;

  const authed = deps?.isAuthenticated ? deps.isAuthenticated() : Boolean(auth.currentUser);
  if (!authed) return null;

  if (deps?.requestToken) {
    try {
      return (await deps.requestToken()) || null;
    } catch {
      return null;
    }
  }

  try {
    const getSsoToken = httpsCallable<void, { token?: string; customToken?: string }>(
      functions,
      'getCrossAppAuthToken'
    );
    const res = await getSsoToken();
    return res.data?.token || res.data?.customToken || null;
  } catch (err) {
    console.warn('[Cantador SSO] Échec de génération du jeton SSO sortant, repli direct :', err);
    return null;
  }
}

export async function launchCrossAppWithSso(
  targetUrl: string,
  options: LaunchCrossAppOptions = {}
): Promise<string> {
  if (!targetUrl) return '';
  const { forceSameTab = false, appKey, deps } = options;

  const openWindow =
    deps?.openWindow ??
    ((url: string, target: string, features?: string) =>
      typeof window !== 'undefined' ? window.open(url, target, features) : null);
  const navigateCurrent =
    deps?.navigateCurrent ??
    ((url: string) => {
      if (typeof window !== 'undefined') window.location.href = url;
    });

  const online = deps?.isOnline ? deps.isOnline() : isBrowserOnline();
  const isAuthed = deps?.isAuthenticated ? deps.isAuthenticated() : Boolean(auth.currentUser);

  if (!isAuthed || !online || appKey === 'mostrador') {
    if (forceSameTab) {
      navigateCurrent(targetUrl);
    } else {
      const opened = openWindow(targetUrl, '_blank', 'noopener,noreferrer');
      if (!opened) navigateCurrent(targetUrl);
    }
    return targetUrl;
  }

  let newTab: Window | null = null;
  if (!forceSameTab) {
    try {
      newTab = openWindow('about:blank', '_blank');
    } catch {
      newTab = null;
    }
  }

  const token = await requestCrossAppSsoToken({
    isAuthenticated: () => isAuthed,
    isOnline: () => online,
    requestToken: deps?.requestToken,
  });
  const finalUrl = buildSsoTargetUrl(targetUrl, token);

  if (newTab && !newTab.closed) {
    try {
      newTab.location.href = finalUrl;
    } catch {
      navigateCurrent(finalUrl);
    }
  } else {
    navigateCurrent(finalUrl);
  }
  return finalUrl;
}

export async function launchEcosystemAppWithSso(
  appKey: EcosystemApp,
  path = '',
  options: Omit<LaunchCrossAppOptions, 'appKey'> = {}
): Promise<string> {
  const baseUrl = getEcosystemAppUrl(appKey);
  const cleanPath = path ? (path.startsWith('/') || path.startsWith('?') ? path : `/${path}`) : '';
  return launchCrossAppWithSso(`${baseUrl}${cleanPath}`, { ...options, appKey });
}
