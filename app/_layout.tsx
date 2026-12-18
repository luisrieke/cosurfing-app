import { DefaultTheme, type ErrorBoundaryProps, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AmbientBackground } from '@/components/AmbientBackground';
import { BottomNavFrame } from '@/components/BottomNav';
import { FounderFollowPrompt } from '@/components/follow/FounderFollow';
import { TermsUpdateBanner } from '@/components/TermsUpdateBanner';
import { ErrorState } from '@/components/ui';
import { WebSafeAreaInsets } from '@/components/WebSafeAreaInsets';
import { ActivityProvider } from '@/lib/activityContext';
import { AuthProvider } from '@/lib/auth';
import { strings } from '@/lib/strings';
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

// The web stack keeps every visited screen mounted (hidden), maps and their WebGL contexts included, until
// iOS Safari runs out of memory and kills the tab into a white page. Screens two or more levels below the
// top keep their state but release their effects, so their maps are torn down until the user comes back.
const webActivityThreshold = Platform.OS === 'web' ? 2 : false;

// Without a boundary an uncaught render error unmounts the whole app and leaves a blank page.
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
      <ErrorState
        actionLabel={Platform.OS === 'web' ? strings.common.reload : strings.common.retry}
        onAction={() => (Platform.OS === 'web' ? window.location.reload() : void retry())}
      />
    </View>
  );
}

/** Fades out the HTML skeleton from public/index.html once the app has painted its own frame. */
function hideBootScreen() {
  const boot = document.getElementById('boot');
  if (!boot) return;
  requestAnimationFrame(() => {
    boot.classList.add('boot--done');
    setTimeout(() => boot.remove(), 250);
  });
}

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS === 'web') hideBootScreen();
  }, []);

  const app = (
    <AuthProvider>
      <ActivityProvider>
      <ThemeProvider value={navigationTheme}>
        <StatusBar style="dark" />
        <AmbientBackground />
        <BottomNavFrame>
        <Stack
          activityEnabled={webActivityThreshold}
          screenOptions={{
            headerShown: false,
            // Native stack transitions overlap screens, so only web can show the shared ambient layer through.
            contentStyle: { backgroundColor: Platform.OS === 'web' ? 'transparent' : colors.bg },
            animation: Platform.OS === 'web' ? 'none' : 'default',
          }}
        />
        <TermsUpdateBanner />
        <FounderFollowPrompt />
        </BottomNavFrame>
      </ThemeProvider>
      </ActivityProvider>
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
