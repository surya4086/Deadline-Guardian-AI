import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged,
  User
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc,
  collection,
  onSnapshot
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Firestore
export const db = getFirestore(app);

// In-memory token cache
let cachedAccessToken: string | null = null;

// Authentication helper functions
export const signInWithGoogle = async () => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
      sessionStorage.setItem('google_access_token', credential.accessToken);
    }
    return result.user;
  } catch (error) {
    console.error("Error during Google sign-in:", error);
    throw error;
  }
};

export const requestGoogleAccess = async (service: 'calendar' | 'drive' | 'both') => {
  const provider = new GoogleAuthProvider();
  if (service === 'calendar' || service === 'both') {
    provider.addScope('https://www.googleapis.com/auth/calendar');
    provider.addScope('https://www.googleapis.com/auth/calendar.events');
  }
  if (service === 'drive' || service === 'both') {
    provider.addScope('https://www.googleapis.com/auth/drive.file');
  }
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
      sessionStorage.setItem('google_access_token', credential.accessToken);
    }
    return cachedAccessToken;
  } catch (error) {
    console.error(`Error requesting Google access for ${service}:`, error);
    throw error;
  }
};

export const getAccessToken = () => {
  if (!cachedAccessToken) {
    cachedAccessToken = sessionStorage.getItem('google_access_token');
  }
  return cachedAccessToken;
};

export const setAccessToken = (token: string | null) => {
  cachedAccessToken = token;
  if (token) {
    sessionStorage.setItem('google_access_token', token);
  } else {
    sessionStorage.removeItem('google_access_token');
  }
};

export const logout = async () => {
  try {
    await signOut(auth);
    cachedAccessToken = null;
    sessionStorage.removeItem('google_access_token');
  } catch (error) {
    console.error("Error signing out:", error);
    throw error;
  }
};

export type { User };
