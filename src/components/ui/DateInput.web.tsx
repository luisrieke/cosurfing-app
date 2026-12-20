import { createElement, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fontFamily, radius, spacing } from '@/lib/theme';

import type { DateInputProps } from './DateInput';
import { Icon } from './Icon';
import { Text } from './Text';

export type { DateInputProps } from './DateInput';

const CSS_ID = 'cs-date-input-css';

// iOS Safari centres the value and collapses an empty date field; Chrome draws its own
// placeholder segments and a small calendar button. The picker button is stretched over the
// whole field so a click anywhere opens the calendar.
const css = `
.cs-date{-webkit-appearance:none;appearance:none;display:block;box-sizing:border-box;width:100%;min-width:0;min-height:48px;margin:0;padding:12px 44px 12px ${spacing.lg}px;border:1px solid ${colors.borderStrong};border-radius:${radius.md}px;background:${colors.surface};color:${colors.text};font-size:16px;line-height:22px;font-family:${fontFamily};outline:none;position:relative;cursor:pointer;text-align:left}
.cs-date:focus{border-color:${colors.textMuted}}
.cs-date--error,.cs-date--error:focus{border-color:${colors.danger}}
.cs-date--empty:not(:focus){color:transparent}
.cs-date::-webkit-date-and-time-value{text-align:left;margin:0}
.cs-date::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:auto;height:auto;margin:0;padding:0;opacity:0;cursor:pointer}
`;

function ensureCss() {
  if (typeof document === 'undefined' || document.getElementById(CSS_ID)) return;
  const style = document.createElement('style');
  style.id = CSS_ID;
  style.textContent = css;
  document.head.appendChild(style);
}

/** A date field that opens the browser's own date picker (the wheel or calendar on phones). */
export function DateInput({ label, value, onChange, placeholder, error, optional, clearable, min, max }: DateInputProps) {
  ensureCss();
  const [focused, setFocused] = useState(false);
  const empty = !value;

  return (
    <View style={styles.wrap}>
      {label ? (
        <Text variant="smallStrong" style={styles.label}>
          {label}
          {optional ? (
            <Text variant="small" tone="muted">
              {'  '}optional
            </Text>
          ) : null}
        </Text>
      ) : null}
      <View style={styles.field}>
        {createElement('input', {
          type: 'date',
          value,
          min,
          max,
          'aria-label': label,
          'aria-invalid': error ? true : undefined,
          className: ['cs-date', empty && 'cs-date--empty', error && 'cs-date--error'].filter(Boolean).join(' '),
          onChange: (e: { target: HTMLInputElement }) => onChange(e.target.value),
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
          onClick: (e: { currentTarget: HTMLInputElement }) => {
            try {
              e.currentTarget.showPicker?.();
            } catch {
              // Not allowed in this browser or context; the field still opens its picker on its own.
            }
          },
        })}
        {empty && !focused && placeholder ? (
          <Text tone="faint" numberOfLines={1} style={styles.placeholder}>
            {placeholder}
          </Text>
        ) : null}
        {clearable && !empty ? (
          <Pressable
            onPress={() => onChange('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={label ? `Clear ${label}` : 'Clear date'}
            style={styles.trailing}
          >
            <Icon name="x" size={18} color={colors.textMuted} />
          </Pressable>
        ) : (
          <View style={styles.trailing} pointerEvents="none">
            <Icon name="calendar" size={18} color={colors.textMuted} />
          </View>
        )}
      </View>
      {error ? (
        <Text variant="small" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  label: {
    marginBottom: 2,
  },
  field: {
    position: 'relative',
    justifyContent: 'center',
  },
  placeholder: {
    position: 'absolute',
    left: spacing.lg + 1,
    right: 44,
    fontSize: 16,
    pointerEvents: 'none',
  },
  trailing: {
    position: 'absolute',
    right: spacing.md,
    padding: 2,
  },
});
