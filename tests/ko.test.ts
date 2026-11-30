import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS } from '../src/content/chapters';
import { CHARACTERS } from '../src/content/characters';
import { KO_TEXT, KO_UI } from '../src/content/ko';
import { t, lines, loc } from '../src/content/strings';

function collect(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) return node.forEach((n) => collect(n, out));
  if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    if (typeof o.en === 'string' && typeof o.es === 'string') out.add(o.en);
    else if (Array.isArray(o.en) && Array.isArray(o.es)) (o.en as string[]).forEach((s) => out.add(s));
    else Object.values(o).forEach((v) => collect(v, out));
  }
}

test('every English story/name string has a Korean translation', () => {
  const all = new Set<string>();
  collect(CHAPTERS, all);
  collect(CHARACTERS, all);
  const missing = [...all].filter((s) => !(s in KO_TEXT));
  assert.deepEqual(missing, []);
});

test('Korean UI table matches the English keys and placeholders', () => {
  for (const key of Object.keys(KO_UI)) {
    const en = t('en', key as never);
    const ko = t('ko', key as never);
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    assert.equal(ph(ko), ph(en), key);
  }
  assert.ok(loc('ko', CHAPTERS[0].name).length > 0);
  assert.ok(lines('ko', CHAPTERS[0].story).length > 0);
});
