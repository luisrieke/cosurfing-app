import { useVideoPlayer, VideoView } from 'expo-video';
import { type StyleProp, type ViewStyle } from 'react-native';

/** Plays a gallery video once tapped; unmounting (swiping away) stops it. */
export function PlaceVideo({ uri, style }: { uri: string; style?: StyleProp<ViewStyle> }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.play();
  });
  return <VideoView player={player} style={style} contentFit="contain" nativeControls fullscreenOptions={{ enable: true }} />;
}
