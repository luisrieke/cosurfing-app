import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';

import { colors } from '@/lib/theme';

import { isLucideName, LUCIDE_ICONS, type LucideName, type LucideShape } from './lucide';

export type IconName = ComponentProps<typeof Feather>['name'] | LucideName;

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

export function Icon({ name, size = 20, color = colors.text }: IconProps) {
  if (isLucideName(name)) {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {(LUCIDE_ICONS[name] as LucideShape[]).map((s, i) =>
          s.type === 'path' ? (
            <Path key={i} d={s.d} />
          ) : (
            <Rect key={i} x={s.x} y={s.y} width={s.width} height={s.height} rx={s.rx} />
          ),
        )}
      </Svg>
    );
  }
  return <Feather name={name} size={size} color={color} />;
}
