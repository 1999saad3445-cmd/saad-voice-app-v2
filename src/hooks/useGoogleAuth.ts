import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  signInWithGoogleAccount,
  signInWithGoogleChat,
  signOutGoogle,
  subscribeToAuth,
} from '../lib/firebase';

export type GoogleAuthErrorKind =
  | 'access_denied'
  | 'popup_blocked'
  | 'popup_closed'
  | 'unauthorized_domain'
  | 'generic';

export interface ParsedGoogleAuthError {
  kind: GoogleAuthErrorKind;
  message: string;
  rawCode?: string;
}

function classifyAuthError(err: unknown): ParsedGoogleAuthError {
  const code =
    typeof (err as { code?: unknown })?.code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = `${code} ${msg}`.toLowerCase();

  if (
    lower.includes('access_denied') ||
    lower.includes('403') ||
    lower.includes('admin_policy_enforced')
  ) {
    return {
      kind: 'access_denied',
      rawCode: code || 'access_denied',
      message:
        'گۆگڵ ڕێگەی بە دەستگەیشتنی Google Workspace نەدا (403 access_denied) چونکە ئەپەکە لە دۆخی تاقیکردنەوەدایە یان ئیمەیڵەکەت لە Test Users زیاد نەکراوە.',
    };
  }

  if (lower.includes('popup-blocked') || lower.includes('popup_blocked')) {
    return {
      kind: 'popup_blocked',
      rawCode: code,
      message:
        'پەنجەرەی چوونەژوورەوە لەلایەن وێبگەڕەوە بلۆک کرا. تکایە ڕێگە بە Pop-up بدە و دووبارە هەوڵبدەرەوە.',
    };
  }

  if (
    lower.includes('popup-closed-by-user') ||
    lower.includes('cancelled-popup-request')
  ) {
    return {
      kind: 'popup_closed',
      rawCode: code,
      message:
        'پەنجەرەی گۆگڵ داخرا. ئەگەر شاشەی «لم يخضع هذا التطبيق لمراجعة Google» دەرکەوت، کلیک لە «متابعة» بکە نەک «الرجوع إلى الوضع الآمن».',
    };
  }

  if (lower.includes('unauthorized-domain')) {
    return {
      kind: 'unauthorized_domain',
      rawCode: code,
      message:
        'ئەم دۆمەینە لە Firebase Authentication > Authorized domains زیاد نەکراوە.',
    };
  }

  return {
    kind: 'generic',
    rawCode: code || undefined,
    message: msg || 'چوونەژوورەوە بە Google سەرکەوتوو نەبوو.',
  };
}

export function useGoogleAuth() {
  const [user, setUser] = useState<User | null>(null);
  // Access token is kept strictly in-memory per security guidelines
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isConnectingChat, setIsConnectingChat] = useState(false);
  const [authError, setAuthError] = useState<ParsedGoogleAuthError | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToAuth((nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setAccessToken(null);
      }
      setAuthInitialized(true);
    });
    return unsubscribe;
  }, []);

  /**
   * Obstacle-free Google Account sign-in (profile + email only, never hits 403 verification block).
   */
  const connectGoogleAccount = useCallback(async (): Promise<User | null> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const result = await signInWithGoogleAccount();
      setUser(result.user);
      return result.user;
    } catch (err: unknown) {
      setAuthError(classifyAuthError(err));
      return null;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  /**
   * Connects Google Chat Workspace API scopes when the user explicitly requests Workspace Chat.
   */
  const connectGoogleChat = useCallback(async (): Promise<string | null> => {
    setIsConnectingChat(true);
    setAuthError(null);
    try {
      const result = await signInWithGoogleChat(user?.email);
      setUser(result.user);
      setAccessToken(result.accessToken);
      if (!result.accessToken) {
        setAuthError({
          kind: 'generic',
          message:
            'چوونەژوورەوە ئەنجامدرا، بەڵام تۆکنی دەستڕاگەیشتنی Google Workspace وەرنەگیرا. تکایە دووبارە هەوڵبدەرەوە.',
        });
      }
      return result.accessToken;
    } catch (err: unknown) {
      setAuthError(classifyAuthError(err));
      return null;
    } finally {
      setIsConnectingChat(false);
    }
  }, [user?.email]);

  const disconnectGoogle = useCallback(async () => {
    setAuthError(null);
    setAccessToken(null);
    try {
      await signOutGoogle();
    } catch {
      // ignore sign-out errors
    }
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const invalidateToken = useCallback(() => {
    setAccessToken(null);
  }, []);

  const isSignedIn = Boolean(user);
  const hasChatToken = Boolean(user && accessToken);
  const needsAuth = !user || !accessToken;

  return {
    user,
    accessToken,
    authInitialized,
    isSigningIn,
    isConnectingChat,
    authError,
    isSignedIn,
    hasChatToken,
    needsAuth,
    connectGoogleAccount,
    connectGoogleChat,
    disconnectGoogle,
    clearAuthError,
    invalidateToken,
  };
}
