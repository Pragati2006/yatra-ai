/**
 * Dynamic Expo SDK 58 configuration wrapper for Yatra AI Android.
 * Enforces staging manifest isolation so EXPO_PUBLIC_APP_ENV=staging
 * never emits production backend URLs in Constants.expoConfig.extra.
 */
const DEFAULT_PRODUCTION_BACKEND = 'https://yatra-ai-smap.onrender.com';

function sanitizeStagingApiUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    const host = (parsed.hostname || '').toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      !host ||
      parsed.username ||
      parsed.password ||
      host === 'yatra-ai-smap.onrender.com' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '10.0.2.2' ||
      host.includes('*') ||
      cleaned.includes('<') ||
      cleaned.includes('>')
    ) {
      return '';
    }
    if (parsed.port && parsed.port !== '443') {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

module.exports = ({ config }) => {
  const baseConfig = config && typeof config === 'object' ? { ...config } : {};
  const baseExtra = baseConfig.extra && typeof baseConfig.extra === 'object' ? { ...baseConfig.extra } : {};
  const rawEnv = String(process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();

  if (rawEnv === 'staging' || rawEnv === 'stage') {
    const cleanStagingUrl = sanitizeStagingApiUrl(process.env.EXPO_PUBLIC_API_URL);
    const nextExtra = {
      ...baseExtra,
      appEnv: 'staging',
    };
    if (cleanStagingUrl) {
      nextExtra.apiUrl = cleanStagingUrl;
    } else {
      delete nextExtra.apiUrl;
    }
    return {
      ...baseConfig,
      extra: nextExtra,
    };
  }

  if (rawEnv === 'development' || rawEnv === 'dev') {
    const devUrl = String(process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
    const nextExtra = {
      ...baseExtra,
      appEnv: 'development',
    };
    if (devUrl) {
      nextExtra.apiUrl = devUrl;
    }
    return {
      ...baseConfig,
      extra: nextExtra,
    };
  }

  return {
    ...baseConfig,
    extra: {
      ...baseExtra,
      apiUrl: baseExtra.apiUrl || DEFAULT_PRODUCTION_BACKEND,
      ...(rawEnv === 'production' || rawEnv === 'prod' ? { appEnv: 'production' } : {}),
    },
  };
};

