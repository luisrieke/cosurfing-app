import { StyleSheet, Text, View } from 'react-native';

import { categoryIcon } from '@/components/ui/Badge';
import { Icon } from '@/components/ui/Icon';
import { colors, shadow } from '@/lib/theme';
import type { MyPlaceContribution } from '@/lib/types';

import { FORBIDDEN_PIN_OPACITY, pinColor, pinCountLabel, pinRingColor } from './pinSvg';
import type { MarkerKind } from './types';

export function Pin({
  category,
  selected,
  mine,
  forbidden,
  dormant,
  count,
}: {
  category: MarkerKind;
  selected?: boolean;
  mine?: MyPlaceContribution;
  forbidden?: boolean;
  dormant?: boolean;
  count?: number;
}) {
  const grey = forbidden || dormant;
  const color = pinColor(category, grey);
  const ring = pinRingColor(mine);
  const scale = selected ? 1.2 : 1;
  const opacity = grey ? FORBIDDEN_PIN_OPACITY : 1;
  const countLabel = pinCountLabel(count);
  return (
    <View style={[styles.wrap, { opacity, transform: [{ scale }] }]}>
      <View style={[styles.tail, { backgroundColor: color }]} />
      {ring ? <View style={[styles.ring, { backgroundColor: ring }]} /> : null}
      <View style={[styles.body, { backgroundColor: color, borderColor: selected ? colors.text : '#fff' }]}>
        <Icon name={categoryIcon(category)} size={16} color="#fff" />
      </View>
      {countLabel ? (
        <View style={styles.count}>
          <Text style={styles.countText}>{countLabel}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 36,
    height: 44,
    alignItems: 'center',
  },
  // Stays inside the 36 px wrap: native marker views clip anything drawn outside their bounds.
  ring: {
    position: 'absolute',
    top: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  body: {
    position: 'absolute',
    top: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    ...(shadow.pin as object),
  },
  count: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#fff',
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 11,
  },
  tail: {
    position: 'absolute',
    bottom: 4,
    width: 10,
    height: 10,
    borderRadius: 1,
    transform: [{ rotate: '45deg' }],
  },
});
