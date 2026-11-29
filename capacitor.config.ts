import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lumenreader.app',
  appName: 'Lumen',
  webDir: 'dist',
  android: {
    // Keep content clear of the status/navigation bars on edge-to-edge Android 15+.
    adjustMarginsForEdgeToEdge: 'force',
  },
};

export default config;
