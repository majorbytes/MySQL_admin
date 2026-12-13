import {
  Activity, ArrowDownUp, BookOpen, Columns3, Database, LayoutPanelLeft, ListChecks, LogIn, Server, SquareTerminal, Table2,
  type LucideProps,
} from 'lucide-react';
import type { HelpIcon as Name } from '@/lib/help/topics';

const ICONS = { Activity, ArrowDownUp, BookOpen, Columns3, Database, LayoutPanelLeft, ListChecks, LogIn, Server, SquareTerminal, Table2 };

export function HelpIcon({ name, ...props }: { name: Name } & LucideProps) {
  const Icon = ICONS[name];
  return <Icon aria-hidden {...props} />;
}
