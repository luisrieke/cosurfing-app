import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AmbientBackground } from '@/components/AmbientBackground';
import { TermsUpdateBanner } from '@/components/TermsUpdateBanner';
import { WebSafeAreaInsets } from '@/components/WebSafeAreaInsets';
import { AuthProvider } from '@/lib/auth';
import { colors } from '@/lib/theme';

export const unstable_settings = {
  initialRouteName: 'index',
};

const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: Platform.OS === 'web' ? 'transparent' : colors.bg,
    card: colors.bg,
    text: colors.text,
    border: colors.border,
    primary: colors.accent,
  },
};

// Pinning the app to the viewport leaves iOS Safari no document to scroll. Insets on web come from
// WebSafeAreaInsets, because iOS can still shift fixed content (keyboard) and the provider would read that as an inset.
const webViewport = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
} as unknown as ViewStyle;

export default function RootLayout() {
  const app = (
    <AuthProvider>
      <ThemeProvider value={navigationTheme}>
        <StatusBar style="dark" />
        <AmbientBackground />
        <Stack
          screenOptions={{
            headerShown: false,
            // Native stack transitions overlap screens, so only web can show the shared ambient layer through.
            contentStyle: { backgroundColor: Platform.OS === 'web' ? 'transparent' : colors.bg },
            animation: Platform.OS === 'web' ? 'none' : 'default',
          }}
        />
        <TermsUpdateBanner />
      </ThemeProvider>
    </AuthProvider>
  );

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider style={Platform.OS === 'web' ? webViewport : undefined}>
        {Platform.OS === 'web' ? <WebSafeAreaInsets>{app}</WebSafeAreaInsets> : app}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
