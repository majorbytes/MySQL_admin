'use client';
import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Monitor, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const ORDER = ['dark', 'light', 'system'] as const;
const META = {
  dark: { icon: Moon, label: 'Dark theme' },
  light: { icon: Sun, label: 'Light theme' },
  system: { icon: Monitor, label: 'System theme' },
} as const;

/** Cycles dark → light → system. Renders a placeholder until mounted to avoid a hydration mismatch. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard next-themes mount guard
  useEffect(() => setMounted(true), []);

  const current = (mounted && (theme as keyof typeof META)) || 'dark';
  const { icon: Icon, label } = META[current] ?? META.dark;
  const next = ORDER[(ORDER.indexOf(current as (typeof ORDER)[number]) + 1) % ORDER.length];

  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('h-7 w-7', className)}
      onClick={() => setTheme(next)}
      aria-label={`${label} (switch to ${next})`}
      title={`${label}: click for ${next}`}
    >
      <Icon className="h-4 w-4" />
    </Button>
  );
}
