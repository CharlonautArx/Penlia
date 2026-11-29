const { realpathSync } = require('node:fs');
const { resolve } = require('node:path');

const projectRoot = resolve(__dirname, '..');
const publicKeys = new Set([
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_EASEMOB_APP_KEY',
  'EXPO_PUBLIC_PENLIA_UI_DEMO',
  'EXPO_PUBLIC_PENLIA_LIQUID_GLASS',
  'EXPO_PUBLIC_PENLIA_PENLILI',
]);

function validatePublicConfig(env) {
  for (const key of Object.keys(env)) {
    // The Expo CLI adds this during Metro setup, then reads app.config again.
    if (key === 'EXPO_PUBLIC_PROJECT_ROOT' && (env[key] === projectRoot || env[key] === realpathSync(projectRoot))) continue;
    if (key.startsWith('EXPO_PUBLIC_') && !publicKeys.has(key))
      throw new Error('Unapproved public build variable: ' + key);
  }
  if (env.EXPO_PUBLIC_PENLIA_PENLILI === '1' && env.EXPO_PUBLIC_PENLIA_LIQUID_GLASS !== '1')
    throw new Error('The Penlili preview requires the isolated Liquid Glass profile.');
  const stage = env.EAS_BUILD_PROFILE;
  const api = env.EXPO_PUBLIC_API_URL?.trim();
  if (env.EXPO_PUBLIC_PENLIA_LIQUID_GLASS === '1' &&
      (env.EXPO_PUBLIC_PENLIA_UI_DEMO !== '1' || stage !== 'ui-demo' || api || env.EXPO_PUBLIC_EASEMOB_APP_KEY?.trim())) {
    throw new Error('Liquid Glass requires the isolated offline UI demo profile.');
  }
  if (api) {
    let url;
    try { url = new URL(api); }
    catch { throw new Error('Invalid EXPO_PUBLIC_API_URL'); }
    const insecureDevelopment = stage !== 'production' && stage !== 'preview' && url.protocol === 'http:';
    if ((!insecureDevelopment && url.protocol !== 'https:') || url.username || url.password ||
      url.search || url.hash || /\s/.test(api)) throw new Error('Invalid EXPO_PUBLIC_API_URL');
  }
  const appKey = env.EXPO_PUBLIC_EASEMOB_APP_KEY;
  if (appKey && !/^[A-Za-z0-9_-]{1,64}#[A-Za-z0-9_-]{1,64}$/.test(appKey))
    throw new Error('EXPO_PUBLIC_EASEMOB_APP_KEY must be an organization#application identifier');
  if (stage === 'production' && (!api || !appKey || env.EXPO_PUBLIC_PENLIA_UI_DEMO !== '0'))
    throw new Error('Production build requires the approved API, IM application, and online profile');
}

module.exports = { validatePublicConfig };
