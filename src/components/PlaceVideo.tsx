import { useVideoPlayer, VideoView } from 'expo-video';
import { type StyleProp, type ViewStyle } from 'react-native';

/** Plays a gallery video (right away unless `autoPlay` is false); unmounting (swiping away) stops it. */
export function PlaceVideo({ uri, style, autoPlay = true }: { uri: string; style?: StyleProp<ViewStyle>; autoPlay?: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    if (autoPlay) p.play();
  });
  return <VideoView player={player} style={style} contentFit="contain" nativeControls fullscreenOptions={{ enable: true }} />;
}
