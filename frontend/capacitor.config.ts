import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.scalixweb.scalixdesk',
  appName: 'ScalixDesk',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Google Password Manager will not save or fill passwords for localhost.
    // This origin matches the website so those saved passwords work in the app.
    hostname: 'scalixdesk.scalixweb.com',
    allowNavigation: ['scalixdesk.scalixweb.com'],
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_scalix',
      iconColor: '#4f46e5',
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'LIGHT',
      backgroundColor: '#FFFFFF',
    },
  },
};

export default config;
