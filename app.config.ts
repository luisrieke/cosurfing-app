import type { ConfigContext, ExpoConfig } from 'expo/config';

const LOCATION_PERMISSION =
  'Cosurfing uses your location to show places to work near you and to pin a place you suggest while you are there. It is only used while you use the app.';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Cosurfing',
  slug: 'cosurfing',
  owner: 'luisrieke',
  scheme: 'cosurfing',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'app.cosurfing.mobile',
    supportsTablet: true,
    config: {
      usesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'app.cosurfing.mobile',
    adaptiveIcon: {
      backgroundColor: '#FBF8EF',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    config: {
      googleMaps: {
        apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY ?? '',
      },
    },
  },
  web: {
    bundler: 'metro',
    output: 'single',
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-image',
    'expo-web-browser',
    'expo-font',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 180,
        resizeMode: 'contain',
        backgroundColor: '#FBF8EF',
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: LOCATION_PERMISSION,
        // Never requested, but expo-location references the API, so Apple expects the texts.
        locationAlwaysAndWhenInUsePermission: LOCATION_PERMISSION,
        locationAlwaysPermission: LOCATION_PERMISSION,
        locationFullAccuracyPermission: LOCATION_PERMISSION,
        motionUsagePermission: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Cosurfing needs access to your photos to let you add photos of places.',
        cameraPermission: 'Cosurfing uses the camera so you can take photos of a place while you are there.',
        microphonePermission: false,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    eas: {
      projectId: process.env.EAS_PROJECT_ID || '4ff38179-5135-4a9f-b92c-a017bef65e5c',
    },
  },
});
