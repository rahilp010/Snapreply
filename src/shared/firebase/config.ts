// src/shared/firebase/config.ts

export interface FirebaseConfig {
  apiKey: string;
  projectId: string;
}

/**
 * Default Firebase project configuration for Snapy AI user login & 5/day trial tracking.
 * You can either hardcode your Firebase Web API Key & Project ID here,
 * or configure them in Extension Options -> AI Provider -> Snapy AI.
 */
export const DEFAULT_FIREBASE_CONFIG: FirebaseConfig = {
  apiKey: '',
  projectId: '',
};
