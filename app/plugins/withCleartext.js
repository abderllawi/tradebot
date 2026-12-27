const { withAndroidManifest } = require('expo/config-plugins');

/** Allow HTTP (cleartext) to a self-hosted backend on LAN. Remove for HTTPS-only production. */
module.exports = function withCleartext(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    app.$['android:usesCleartextTraffic'] = 'true';
    return cfg;
  });
};
