/** Client-safe types and privilege metadata for the User accounts pages. */

export type PrivLevel = 'global' | 'database' | 'table';
export type PrivGroup = 'Data' | 'Structure' | 'Administration';

export interface AccountRef {
  user: string;
  host: string;
}

export interface PrivilegeCatalog {
  global: string[];
  database: string[];
  table: string[];
}

export interface DatabaseGrant {
  /** As stored in mysql.db (LIKE pattern, wildcards escaped with \). Sent back unchanged when editing. */
  pattern: string;
  /** Pattern with the escaping removed, for display. */
  name: string;
  /** True when the pattern has an unescaped _ or %, so it matches several databases. */
  wildcard: boolean;
  privileges: string[];
  grantOption: boolean;
}

export interface TableGrant {
  database: string;
  table: string;
  privileges: string[];
  grantOption: boolean;
  /** Column-level privilege types granted on some columns of this table (read-only here). */
  columnPrivileges: string;
}

export interface AccountDetails extends AccountRef {
  hasPassword: boolean;
  plugin: string;
  locked: boolean;
  global: string[];
  globalGrantOption: boolean;
  databases: DatabaseGrant[];
  tables: TableGrant[];
}

/** phpMyAdmin's grouping and short descriptions. Order here is display order. */
export const PRIVILEGE_INFO: Record<string, { group: PrivGroup; description: string }> = {
  SELECT: { group: 'Data', description: 'Allows reading data.' },
  INSERT: { group: 'Data', description: 'Allows inserting and replacing data.' },
  UPDATE: { group: 'Data', description: 'Allows changing data.' },
  DELETE: { group: 'Data', description: 'Allows deleting data.' },
  'DELETE HISTORY': { group: 'Data', description: 'Allows deleting historical rows of system-versioned tables (MariaDB).' },
  FILE: { group: 'Data', description: 'Allows importing data from and exporting data into files on the server.' },
  CREATE: { group: 'Structure', description: 'Allows creating new databases and tables.' },
  ALTER: { group: 'Structure', description: 'Allows altering the structure of existing tables.' },
  INDEX: { group: 'Structure', description: 'Allows creating and dropping indexes.' },
  DROP: { group: 'Structure', description: 'Allows dropping databases and tables.' },
  'CREATE TEMPORARY TABLES': { group: 'Structure', description: 'Allows creating temporary tables.' },
  'SHOW VIEW': { group: 'Structure', description: 'Allows performing SHOW CREATE VIEW queries.' },
  'CREATE ROUTINE': { group: 'Structure', description: 'Allows creating stored routines.' },
  'ALTER ROUTINE': { group: 'Structure', description: 'Allows altering and dropping stored routines.' },
  EXECUTE: { group: 'Structure', description: 'Allows executing stored routines.' },
  'CREATE VIEW': { group: 'Structure', description: 'Allows creating new views.' },
  EVENT: { group: 'Structure', description: 'Allows setting up events for the event scheduler.' },
  TRIGGER: { group: 'Structure', description: 'Allows creating and dropping triggers.' },
  SUPER: { group: 'Administration', description: 'Allows connecting even if the connection limit is reached; needed for most administrative operations like setting global variables or killing threads of other users.' },
  PROCESS: { group: 'Administration', description: 'Allows viewing processes of all users.' },
  RELOAD: { group: 'Administration', description: 'Allows reloading server settings and flushing the server\'s caches.' },
  SHUTDOWN: { group: 'Administration', description: 'Allows shutting down the server.' },
  'SHOW DATABASES': { group: 'Administration', description: 'Gives access to the complete list of databases.' },
  'LOCK TABLES': { group: 'Administration', description: 'Allows locking tables for the current thread.' },
  REFERENCES: { group: 'Administration', description: 'Allows creating foreign keys.' },
  'REPLICATION CLIENT': { group: 'Administration', description: 'Allows the user to ask where the replicas / primaries are.' },
  'REPLICATION SLAVE': { group: 'Administration', description: 'Needed for replication replicas.' },
  'CREATE USER': { group: 'Administration', description: 'Allows creating, dropping and renaming user accounts.' },
  'CREATE TABLESPACE': { group: 'Administration', description: 'Allows creating, altering and dropping tablespaces.' },
  'CREATE ROLE': { group: 'Administration', description: 'Allows creating roles (MySQL).' },
  'DROP ROLE': { group: 'Administration', description: 'Allows dropping roles (MySQL).' },
};

/** Privileges that can be granted on a single table (GRANT OPTION is handled on its own). */
export const TABLE_PRIV_NAMES = [
  'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'DELETE HISTORY', 'CREATE', 'ALTER', 'INDEX', 'DROP', 'SHOW VIEW',
  'CREATE VIEW', 'TRIGGER', 'REFERENCES',
];

export const GROUPS: PrivGroup[] = ['Data', 'Structure', 'Administration'];

export const groupOf = (p: string): PrivGroup => PRIVILEGE_INFO[p]?.group ?? 'Administration';

/** "ALL PRIVILEGES" / "USAGE" / list, the way phpMyAdmin summarizes a level. */
export function summarize(privs: string[], available: string[], grantOption: boolean): string {
  const text = privs.length === 0 ? 'USAGE' : available.every((p) => privs.includes(p)) ? 'ALL PRIVILEGES' : privs.join(', ');
  return grantOption ? `${text}, GRANT` : text;
}

export const accountLabel = (a: AccountRef) => `'${a.user}'@'${a.host}'`;

export function usersEditHref(a: AccountRef, view?: string, extra?: Record<string, string>) {
  const q = new URLSearchParams({ user: a.user, host: a.host, ...(view ? { view } : {}), ...extra });
  return `/server/users/edit?${q.toString()}`;
}

/** Escapes LIKE wildcards so a database-level grant matches exactly one database (what phpMyAdmin does). */
export const escapeDbPattern = (db: string) => db.replace(/[\\_%]/g, '\\$&');
export const unescapeDbPattern = (p: string) => p.replace(/\\([\\_%])/g, '$1');
