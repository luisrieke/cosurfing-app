import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AmbientBackground } from '@/components/AmbientBackground';
import { TermsUpdateBanner } from '@/components/TermsUpdateBanner';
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

// On web the provider derives insets from its own position, so whenever iOS Safari scrolls the document
// (toolbar collapse, keyboard, rubber band) the scroll offset turned into a top inset and pushed the floating
// header down into the page. Pinning the app to the viewport keeps that offset at zero.
const webViewport = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
} as unknown as ViewStyle;

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider style={Platform.OS === 'web' ? webViewport : undefined}>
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
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
