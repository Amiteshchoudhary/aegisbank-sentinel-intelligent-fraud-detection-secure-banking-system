import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export class GooglePopupError extends Error {
  code?: string;
  cancelled?: boolean;
  constructor(message: string, code?: string, cancelled = false) {
    super(message);
    this.code = code;
    this.cancelled = cancelled;
  }
}

export async function signInWithGooglePopup(): Promise<{
  idToken: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}> {
  try {
    const result = await signInWithPopup(firebaseAuth, googleProvider);
    const idToken = await result.user.getIdToken(true);
    return {
      idToken,
      email: result.user.email,
      displayName: result.user.displayName,
      photoURL: result.user.photoURL,
    };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : undefined;

    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new GooglePopupError('Google sign-in window was closed before finishing.', code, true);
    }
    if (code === 'auth/popup-blocked') {
      throw new GooglePopupError(
        'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.',
        code
      );
    }
    if (code === 'auth/network-request-failed') {
      throw new GooglePopupError('Network error while connecting to Google. Check your connection and retry.', code);
    }
    if (code === 'auth/unauthorized-domain') {
      throw new GooglePopupError(
        'This domain is not yet authorized for Google Sign-In. Please open the app from its preview URL or use email registration.',
        code
      );
    }
    throw new GooglePopupError('Google sign-in could not be completed. Please try again.', code);
  }
}

export async function signOutFirebase(): Promise<void> {
  try {
    if (firebaseAuth.currentUser) {
      await signOut(firebaseAuth);
    }
  } catch {
    // Ignore client Firebase sign-out cleanup errors
  }
}

export function subscribeInitialFirebaseUser(callback: (user: User | null) => void): () => void {
  let handled = false;
  const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
    if (handled) return;
    handled = true;
    callback(user);
    unsubscribe();
  });
  return unsubscribe;
}
