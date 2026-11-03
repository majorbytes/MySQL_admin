'use client';
import { forwardRef, useMemo } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { keymap, EditorView } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { sql, MySQL } from '@codemirror/lang-sql';
import { useTheme } from 'next-themes';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  /** table → columns, for autocompletion */
  schema?: Record<string, string[]>;
  defaultTable?: string;
}

export const SqlEditor = forwardRef<ReactCodeMirrorRef, Props>(function SqlEditor(
  { value, onChange, onRun, schema, defaultTable },
  ref,
) {
  const { resolvedTheme } = useTheme();
  const extensions = useMemo(
    () => [
      sql({ dialect: MySQL, schema, defaultTable, upperCaseKeywords: true }),
      EditorView.lineWrapping,
      // Highest precedence so Ctrl/Cmd+Enter runs instead of inserting a newline
      Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => (onRun(), true) }])),
      EditorView.contentAttributes.of({ 'aria-label': 'SQL editor' }),
    ],
    // onRun is a stable ref-wrapper from the parent
    [schema, defaultTable, onRun],
  );

  return (
    <CodeMirror
      ref={ref}
      value={value}
      onChange={onChange}
      extensions={extensions}
      height="100%"
      theme={resolvedTheme === 'light' ? 'light' : 'dark'}
      className="h-full text-sm [&_.cm-editor]:h-full [&_.cm-editor.cm-focused]:outline-none [&_.cm-scroller]:font-mono"
      basicSetup={{ highlightActiveLine: true, autocompletion: true, foldGutter: false }}
    />
  );
});
