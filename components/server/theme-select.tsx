'use client';
import { useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const subscribe = () => () => {};

export function ThemeSelect() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  return (
    <Select value={mounted ? (theme ?? 'dark') : 'dark'} onValueChange={setTheme}>
      <SelectTrigger className="h-8 w-40" aria-label="Theme">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="dark">Dark</SelectItem>
        <SelectItem value="light">Light (pmahomme)</SelectItem>
        <SelectItem value="system">Follow system</SelectItem>
      </SelectContent>
    </Select>
  );
}
