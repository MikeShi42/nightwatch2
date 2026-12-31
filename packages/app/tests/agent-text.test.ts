import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { AgentText } from '../src/renderer/agent-text.tsx';

const drawn = (text: string) =>
  renderToStaticMarkup(createElement(AgentText, { text }));

test('~ means about, and only ~~ strikes out', () => {
  const about = drawn(
    'At ~$850–1,000 pp → **~$1,700–2,000 total**, plus bags.',
  );
  expect(about).toContain('At ~$850–1,000 pp → <strong>~$1,700–2,000 total');
  expect(about).not.toContain('<del>');
  expect(drawn('~~$900~~ $850')).toContain('<del>$900</del>');
});
