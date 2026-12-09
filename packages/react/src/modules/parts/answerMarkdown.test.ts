// The answer's light Markdown: what reads as formatting, what stays text while it streams, and the
// links a module refuses to draw.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerBlocks, inlineRuns, keepAllowedLinks } from './answerMarkdown.ts';

test('bold, italic, code and links become runs, the rest stays text', () => {
  assert.deepEqual(inlineRuns('Try **Piranesi**, a *calm* read: `search_books` [more](https://example.com/p).'), [
    { kind: 'text', text: 'Try ' },
    { kind: 'strong', runs: [{ kind: 'text', text: 'Piranesi' }] },
    { kind: 'text', text: ', a ' },
    { kind: 'em', runs: [{ kind: 'text', text: 'calm' }] },
    { kind: 'text', text: ' read: ' },
    { kind: 'code', text: 'search_books' },
    { kind: 'text', text: ' ' },
    { kind: 'link', text: 'more', href: 'https://example.com/p' },
    { kind: 'text', text: '.' },
  ]);
});

test('a bare address becomes a link labelled with its host and path, without the closing punctuation', () => {
  assert.deepEqual(inlineRuns('Start here: https://www.llb-auction.com/valuation.'), [
    { kind: 'text', text: 'Start here: ' },
    { kind: 'link', text: 'llb-auction.com/valuation', href: 'https://www.llb-auction.com/valuation' },
    { kind: 'text', text: '.' },
  ]);
  assert.deepEqual(inlineRuns('(www.example.com/menu/)'), [
    { kind: 'text', text: '(' },
    { kind: 'link', text: 'example.com/menu', href: 'https://www.example.com/menu/' },
    { kind: 'text', text: ')' },
  ]);
});

test('an address keeps the parentheses it holds in pairs, and an unpaired one closes it', () => {
  const href = 'https://en.wikipedia.org/wiki/Mercury_(planet)';
  assert.deepEqual(inlineRuns(`Read [Mercury](${href}) or (${href}).`), [
    { kind: 'text', text: 'Read ' },
    { kind: 'link', text: 'Mercury', href },
    { kind: 'text', text: ' or (' },
    { kind: 'link', text: 'en.wikipedia.org/wiki/Mercury_(planet)', href },
    { kind: 'text', text: ').' },
  ]);
  assert.deepEqual(inlineRuns('![Mercury](https://img.example/Mercury_(planet).png) seen'), [
    { kind: 'text', text: 'Mercury' },
    { kind: 'text', text: ' seen' },
  ]);
});

test('a long address is cut in its label and kept whole in its link', () => {
  const href = 'https://example.com/sales/2026/modern-and-contemporary-art/lot-118?ref=chat';
  const [run] = inlineRuns(href);
  assert.equal(run.kind === 'link' && run.href, href);
  assert.equal(run.kind === 'link' && run.text, 'example.com/sales/2026/modern-and-conte…');
});

test('a link inside bold or italic text stays a link', () => {
  assert.deepEqual(inlineRuns('**[Free valuation](https://example.com/valuation)** or *https://example.com/sell*'), [
    { kind: 'strong', runs: [{ kind: 'link', text: 'Free valuation', href: 'https://example.com/valuation' }] },
    { kind: 'text', text: ' or ' },
    { kind: 'em', runs: [{ kind: 'link', text: 'example.com/sell', href: 'https://example.com/sell' }] },
  ]);
});

test('a mark the stream has not closed yet stays plain text', () => {
  assert.deepEqual(inlineRuns('Try **Pira'), [{ kind: 'text', text: 'Try **Pira' }]);
});

test('a link to a script or another scheme is kept as its text', () => {
  assert.deepEqual(inlineRuns('[open](javascript:void)'), [{ kind: 'text', text: '[open](javascript:void)' }]);
  assert.deepEqual(inlineRuns('[home](//evil.example)'), [{ kind: 'text', text: '[home](//evil.example)' }]);
  assert.deepEqual(inlineRuns('[book](/books/piranesi)'), [{ kind: 'link', text: 'book', href: '/books/piranesi' }]);
});

test('an address that leaves the site once the browser resolves it is kept as its text', () => {
  const leaving = [
    '/\\evil.example/', '\\\\evil.example', '/\t/evil.example', 'https:/\\evil.example', 'data:text/html,x',
  ];
  for (const href of leaving) {
    assert.deepEqual(inlineRuns(`[open](${href})`).map((run) => run.kind), ['text'], href);
  }
  assert.deepEqual(inlineRuns('[top](#top) [up](../a)').filter((run) => run.kind === 'link').length, 2);
});

test('lines group into paragraphs, headings and lists', () => {
  const blocks = answerBlocks('## Tonight\nTwo calm books:\n\n1. **Piranesi**\n2. Gilead\n- short\n\nEnjoy.\nBye');
  assert.deepEqual(blocks.map((block) => block.kind), ['heading', 'paragraph', 'list', 'list', 'paragraph']);
  const [, , numbered, bullets, closing] = blocks;
  assert.equal(numbered.kind === 'list' && numbered.ordered && numbered.items.length, 2);
  assert.equal(bullets.kind === 'list' && !bullets.ordered && bullets.items.length, 1);
  assert.deepEqual(closing.kind === 'paragraph' && closing.runs, [
    { kind: 'text', text: 'Enjoy.' },
    { kind: 'text', text: '\n' },
    { kind: 'text', text: 'Bye' },
  ]);
});

test('a line of three dashes, asterisks or underscores or more is a divider', () => {
  const text = (divider: string) => `Shipping takes 3 days.\n\n${divider}\n\nReturns are free.`;
  for (const divider of ['---', '***', '___', '* * *', '- - -', '_ _ _', '-----', '   ---', '---  ']) {
    assert.deepEqual(answerBlocks(text(divider)), [
      { kind: 'paragraph', runs: [{ kind: 'text', text: 'Shipping takes 3 days.' }] },
      { kind: 'rule' },
      { kind: 'paragraph', runs: [{ kind: 'text', text: 'Returns are free.' }] },
    ], divider);
  }
});

test('a divider ends the paragraph or the list above it, and the list after it starts anew', () => {
  for (const divider of ['***', '___', '- - -', '* * *']) {
    assert.deepEqual(answerBlocks(`Shipping takes 3 days.\n${divider}\nReturns are free.`).map((block) => block.kind), [
      'paragraph', 'rule', 'paragraph',
    ], divider);
  }
  assert.deepEqual(answerBlocks('- Piranesi\n---').map((block) => block.kind), ['list', 'rule']);
  assert.deepEqual(answerBlocks('- Piranesi\n- Gilead\n\n* * *\n\n- Dune').map((block) => block.kind), [
    'list', 'rule', 'list',
  ]);
});

test('a line of = or - right under a paragraph makes the paragraph a heading, as CommonMark reads it', () => {
  const heading = { kind: 'heading', runs: [{ kind: 'text', text: 'Shipping' }] };
  const after = { kind: 'paragraph', runs: [{ kind: 'text', text: 'Orders ship in 3 days.' }] };
  for (const underline of ['---', '===', '-', '=', '-----  ', '   ===']) {
    assert.deepEqual(answerBlocks(`Shipping\n${underline}\nOrders ship in 3 days.`), [heading, after], underline);
  }
  assert.deepEqual(answerBlocks('Two calm\nbooks\n==='), [{ kind: 'heading', runs: [
    { kind: 'text', text: 'Two calm' },
    { kind: 'text', text: '\n' },
    { kind: 'text', text: 'books' },
  ] }]);
  assert.deepEqual(answerBlocks('===').map((block) => block.kind), ['paragraph']);
  assert.deepEqual(answerBlocks('Shipping\n\n===').map((block) => block.kind), ['paragraph', 'paragraph']);
  assert.deepEqual(answerBlocks('Shipping\n= = =').map((block) => block.kind), ['paragraph']);
});

test('what is not a divider stays as it was: two marks, mixed marks, words after the marks, a bold line', () => {
  assert.deepEqual(answerBlocks('--').map((block) => block.kind), ['paragraph']);
  assert.deepEqual(answerBlocks('-*-').map((block) => block.kind), ['paragraph']);
  assert.deepEqual(answerBlocks('--- end').map((block) => block.kind), ['paragraph']);
  assert.deepEqual(answerBlocks('    ---').map((block) => block.kind), ['paragraph']);
  assert.deepEqual(answerBlocks('- a list item').map((block) => block.kind), ['list']);
  assert.deepEqual(answerBlocks('**Note**').map((block) => block.kind), ['paragraph']);
});

test('a divider inside a code block stays code', () => {
  assert.deepEqual(answerBlocks('```yaml\n---\nname: shop\n```'), [
    { kind: 'code', language: 'yaml', text: '---\nname: shop' },
  ]);
});

test('while streaming, one or two marks that may begin a divider wait for the next piece', () => {
  const intro = { kind: 'paragraph', runs: [{ kind: 'text', text: 'Shipping takes 3 days.' }] };
  for (const partial of ['-', '--', '*', '* *', '_']) {
    assert.deepEqual(answerBlocks(`Shipping takes 3 days.\n\n${partial}`, true), [intro], partial);
  }
  assert.deepEqual(answerBlocks('Shipping takes 3 days.\n--', true), [intro]);
  assert.deepEqual(answerBlocks('Shipping takes 3 days.\n\n---', true), [intro, { kind: 'rule' }]);
  assert.deepEqual(answerBlocks('Shipping takes 3 days.\n\n--', false).map((block) => block.kind), [
    'paragraph', 'paragraph',
  ]);
});

test('the guards leave a divider as it is', () => {
  assert.deepEqual(keepAllowedLinks(answerBlocks('a\n\n---\n\nb'), () => false)[1], { kind: 'rule' });
});

test('an image is never drawn: its description stays as text, and its address is dropped', () => {
  assert.deepEqual(inlineRuns('Status ![verified](https://attacker.example/p.png?d=1) ok'), [
    { kind: 'text', text: 'Status ' },
    { kind: 'text', text: 'verified' },
    { kind: 'text', text: ' ok' },
  ]);
});

test('a link the guards do not allow stays as its words, in paragraphs and in lists', () => {
  const blocks = answerBlocks('See [menu](https://cafe.example/menu) or [verify](https://attacker.example/?d=1)\n'
    + '- [verify](https://attacker.example/?d=2)');
  const allowed = (href: string) => href.startsWith('https://cafe.example/');
  const [paragraph, list] = keepAllowedLinks(blocks, allowed);
  assert.deepEqual(paragraph.kind === 'paragraph' && paragraph.runs, [
    { kind: 'text', text: 'See ' },
    { kind: 'link', text: 'menu', href: 'https://cafe.example/menu' },
    { kind: 'text', text: ' or ' },
    { kind: 'text', text: 'verify' },
  ]);
  assert.deepEqual(list.kind === 'list' && list.items, [[{ kind: 'text', text: 'verify' }]]);
});

test('a bare address the guards do not allow stays as its words, inside bold text too', () => {
  const blocks = answerBlocks('Go to **https://attacker.example/x** or https://cafe.example/menu');
  const [paragraph] = keepAllowedLinks(blocks, (href) => href.startsWith('https://cafe.example/'));
  assert.deepEqual(paragraph.kind === 'paragraph' && paragraph.runs, [
    { kind: 'text', text: 'Go to ' },
    { kind: 'strong', runs: [{ kind: 'text', text: 'attacker.example/x' }] },
    { kind: 'text', text: ' or ' },
    { kind: 'link', text: 'cafe.example/menu', href: 'https://cafe.example/menu' },
  ]);
});

test('a closed fence becomes a code block with its language, and the lines around it stay paragraphs', () => {
  const install = 'npm install @tensorpass/aiconnect @tensorpass/aiconnect-react';
  const blocks = answerBlocks(`Install both:\n\x60\x60\x60bash\n${install}\n\x60\x60\x60\nDone.`);
  assert.deepEqual(blocks, [
    { kind: 'paragraph', runs: [{ kind: 'text', text: 'Install both:' }] },
    { kind: 'code', language: 'bash', text: install },
    { kind: 'paragraph', runs: [{ kind: 'text', text: 'Done.' }] },
  ]);
});

test('a fence keeps its code as written: no marks, links or images read inside it', () => {
  const code = 'const a = **b** + `c`;\n\n[x](https://attacker.example) ![y](https://attacker.example/p.png)';
  const [block] = keepAllowedLinks(answerBlocks(`~~~ tsx title="App"\n${code}\n~~~`), () => false);
  assert.deepEqual(block, { kind: 'code', language: 'tsx', text: code });
});

test('backticks inside the code stay code: a shorter fence or the other mark does not close it', () => {
  const blocks = answerBlocks('````md\n```js\nlet x = 1;\n```\n~~~\n````\nAfter');
  assert.deepEqual(blocks.map((block) => block.kind), ['code', 'paragraph']);
  assert.equal(blocks[0].kind === 'code' && blocks[0].text, '```js\nlet x = 1;\n```\n~~~');
  assert.deepEqual(answerBlocks('Run ```npm test``` now').map((block) => block.kind), ['paragraph']);
});

test('while streaming, an unclosed fence shows the lines received so far and a half written fence waits', () => {
  assert.deepEqual(answerBlocks('```tsx\nexport function App() {\n  return <Chat />;\n', true), [
    { kind: 'code', language: 'tsx', text: 'export function App() {\n  return <Chat />;' },
  ]);
  assert.deepEqual(answerBlocks('```tsx\nconst a = 1;\n``', true), [
    { kind: 'code', language: 'tsx', text: 'const a = 1;' },
  ]);
  assert.deepEqual(answerBlocks('Install:\n`', true), [
    { kind: 'paragraph', runs: [{ kind: 'text', text: 'Install:' }] },
  ]);
  assert.deepEqual(answerBlocks('```', true), [{ kind: 'code', language: '', text: '' }]);
});

test('a fence under a list item loses its indentation, and the numbered steps after it go on counting', () => {
  const blocks = answerBlocks('1. Install:\n   ```bash\n   npm install\n     --save\n   ```\n'
    + '2. Mount the chat\n3. Ask');
  assert.deepEqual(blocks, [
    { kind: 'list', ordered: true, start: 1, items: [[{ kind: 'text', text: 'Install:' }]] },
    { kind: 'code', language: 'bash', text: 'npm install\n  --save' },
    {
      kind: 'list', ordered: true, start: 2,
      items: [[{ kind: 'text', text: 'Mount the chat' }], [{ kind: 'text', text: 'Ask' }]],
    },
  ]);
});
