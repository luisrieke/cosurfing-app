import { View, type ViewProps } from 'react-native';

// Nothing on web uses gesture handlers, and the library pulls Reanimated (about 900 KB of script)
// into the bundle every page waits for before its first paint.
export function GestureRoot(props: ViewProps) {
  return <View {...props} />;
}
