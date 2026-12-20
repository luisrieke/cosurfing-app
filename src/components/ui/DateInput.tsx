import { Input } from './Input';

export interface DateInputProps {
  label?: string;
  /** YYYY-MM-DD, or an empty string. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string | null;
  optional?: boolean;
  /** Show a button that empties the field once it has a date. */
  clearable?: boolean;
  /** Earliest and latest selectable day, YYYY-MM-DD. */
  min?: string;
  max?: string;
}

/** A date field. On native it is a text field; the web build opens the browser's date picker. */
export function DateInput({ label, value, onChange, placeholder, error, optional }: DateInputProps) {
  return (
    <Input
      label={label}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      error={error}
      optional={optional}
    />
  );
}
