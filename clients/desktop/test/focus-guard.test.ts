// No panel decides whether to redraw by asking whether *anything* inside it
// has the focus.
//
// The MEDIA screen did, to keep a name being typed from being taken away while
// the library reloaded. But a button that has just been pressed holds the
// focus too, so the guard swallowed the very redraw the press asked for:
// Delete never turned into "press again", and a folder's Rename never opened
// its box (owner, 2026-12-07: "kein delete, keine nachfrage ob wirklich
// löschen"). A script's `.click()` does not move the focus, so nothing that
// clicked a button from code could see it; a mouse does.
//
// The question to ask is whether somebody is typing, which is `typingIn` in
// `ui/dom.ts`. Nothing here needs a DOM: it reads the source, as the page test
// does.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const uiDirectory = fileURLToPath(new URL('../src/ui/', import.meta.url));

describe('a panel that holds still while somebody types', () => {
  it('asks whether a box has the focus, never whether anything has', () => {
    const offenders = readdirSync(uiDirectory)
      .filter((name) => name.endsWith('.ts'))
      .flatMap((name) =>
        readFileSync(`${uiDirectory}${name}`, 'utf8')
          .split('\n')
          .map((line, index) => ({ name, line: index + 1, text: line }))
          .filter(({ text }) => /\.contains\(\s*document\.activeElement\s*\)/.test(text)),
      )
      .map(({ name, line, text }) => `${name}:${line}: ${text.trim()}`);
    expect(offenders).toEqual([]);
  });
});
