import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.dteacher.app',
  appName: 'D老师学习助手',
  webDir: 'dist-mobile',
  server: {
    androidScheme: 'http',
    cleartext: true,
  },
}

export default config
