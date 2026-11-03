import 'server-only';
import { cache } from 'react';
import { getTableStructure } from './metadata';

/** Per-request memoized structure lookup (the table layout and page both need it). */
export const getStructureCached = cache(getTableStructure);
