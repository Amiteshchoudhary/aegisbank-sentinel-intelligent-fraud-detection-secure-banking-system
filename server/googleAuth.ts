import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let cachedCerts: CertCache | null = null;
let cachedProjectId: string | null = null;

export interface VerifiedGoogleIdentity {
  uid: string;
  email: string;
  name: string;
  picture: string;
  emailVerified: boolean;
}

export class GoogleTokenError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function getFirebaseProjectId(): string | null {
  if (cachedProjectId) return cachedProjectId;
  const envId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (envId) {
    cachedProjectId = envId;
    return envId;
  }
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim().length > 0) {
        cachedProjectId = parsed.projectId.trim();
        return cachedProjectId;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function sanitizeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAtMs > now) {
    return cachedCerts.certs;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GOOGLE_CERTS_URL, { signal: controller.signal });
    if (!res.ok) {
      throw new GoogleTokenError('Unable to fetch Google verification certificates.', 503);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
    cachedCerts = { certs, expiresAtMs: now + maxAgeSec * 1000 };
    return certs;
  } catch (err) {
    if (err instanceof GoogleTokenError) throw err;
    throw new GoogleTokenError('Failed to verify Google authentication token right now. Please try again.', 503);
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyFirebaseGoogleIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new GoogleTokenError('Google Sign-In is not configured on this server.', 503);
  }

  if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 8192) {
    throw new GoogleTokenError('Invalid Google sign-in token.', 401);
  }

  const parts = idToken.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    throw new GoogleTokenError('Malformed Google authentication token.', 401);
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;

  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8'));
  } catch {
    throw new GoogleTokenError('Unable to decode Google authentication token.', 401);
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length === 0) {
    throw new GoogleTokenError('Unsupported Google token signing algorithm.', 401);
  }

  let certs = await fetchGooglePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await fetchGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new GoogleTokenError('Unrecognized Google signing key.', 401);
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = decodeBase64UrlToBuffer(signatureB64);
  const validSig = crypto.verify('RSA-SHA256', signingInput, certPem, signature);
  if (!validSig) {
    throw new GoogleTokenError('Google authentication signature verification failed.', 401);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId) {
    throw new GoogleTokenError('Google token audience does not match this application.', 401);
  }
  if (payload.iss !== expectedIssuer) {
    throw new GoogleTokenError('Google token issuer mismatch.', 401);
  }
  if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0 || payload.sub.length > 128) {
    throw new GoogleTokenError('Invalid Google subject identifier.', 401);
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new GoogleTokenError('Google sign-in session expired. Please try again.', 401);
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new GoogleTokenError('Google token issued-at timestamp is invalid.', 401);
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new GoogleTokenError('Google token auth timestamp is invalid.', 401);
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new GoogleTokenError('Your Google account did not return a valid email address.', 401);
  }
  if (payload.email_verified !== true) {
    throw new GoogleTokenError('Please use a verified Google email address to sign in.', 401);
  }

  const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
  const fallbackName = email
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return {
    uid: payload.sub.trim(),
    email,
    name: (rawName || fallbackName).slice(0, 80),
    picture: sanitizeAvatarUrl(payload.picture),
    emailVerified: true,
  };
}
