/**
 * android/src/utils/externalLinks.js
 * Strict external URL scheme validation and safe Linking invocation (AUD-014).
 *
 * Only permits explicit http: and https: URLs with valid hostnames.
 * Rejects javascript:, file:, content:, data:, intent:, mailto:, tel:,
 * custom schemes, control characters, and malformed URLs.
 */

import { Alert, Linking } from 'react-native';

const ALLOWED_EXTERNAL_SCHEMES = new Set(['https:', 'http:']);
const CONTROL_OR_NEWLINE_REGEX = /[\x00-\x1f\x7f]/;

export function validateExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { ok: false, url: null, reason: 'Empty or non-string URL' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_OR_NEWLINE_REGEX.test(trimmed)) {
    return { ok: false, url: null, reason: 'Malformed or control-character URL' };
  }

  // Explicitly block dangerous schemes even if weirdly cased or padded
  if (/^(javascript|file|content|data|intent|vbscript|about):/i.test(trimmed)) {
    return { ok: false, url: null, reason: 'Disallowed URL scheme' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, url: null, reason: 'Malformed URL syntax' };
  }

  const scheme = String(parsed.protocol || '').toLowerCase();
  if (!ALLOWED_EXTERNAL_SCHEMES.has(scheme)) {
    return { ok: false, url: null, reason: `Unsupported URL scheme: ${scheme || 'none'}` };
  }

  if (!parsed.hostname || !parsed.hostname.trim()) {
    return { ok: false, url: null, reason: 'External URL missing valid hostname' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, url: null, reason: 'Credential-bearing external URLs are rejected' };
  }

  return { ok: true, url: parsed.toString(), reason: '' };
}

export function isSafeExternalUrl(rawUrl) {
  return validateExternalUrl(rawUrl).ok;
}

export async function openExternalUrlSafely(
  rawUrl,
  {
    LinkingModule = Linking,
    onBlocked = null,
    onError = null,
    silent = false,
  } = {}
) {
  const check = validateExternalUrl(rawUrl);
  if (!check.ok || !check.url) {
    if (typeof onBlocked === 'function') {
      onBlocked(check.reason);
    } else if (!silent && typeof Alert?.alert === 'function') {
      Alert.alert('Unsupported Link', 'This external link scheme is blocked for your safety.');
    }
    return { ok: false, blocked: true, reason: check.reason };
  }

  try {
    if (typeof LinkingModule?.canOpenURL === 'function') {
      const canOpen = await LinkingModule.canOpenURL(check.url);
      if (!canOpen) {
        if (!silent && typeof Alert?.alert === 'function') {
          Alert.alert('Unable to Open Link', 'No application on this device can open this link.');
        }
        return { ok: false, blocked: false, reason: 'canOpenURL returned false' };
      }
    }
    await LinkingModule.openURL(check.url);
    return { ok: true, url: check.url };
  } catch (err) {
    if (typeof onError === 'function') {
      onError(err);
    } else if (!silent && typeof Alert?.alert === 'function') {
      Alert.alert('Unable to Open Link', 'Could not open the external link cleanly.');
    }
    return { ok: false, blocked: false, reason: err?.message || 'openURL failed' };
  }
}

export default {
  validateExternalUrl,
  isSafeExternalUrl,
  openExternalUrlSafely,
};

