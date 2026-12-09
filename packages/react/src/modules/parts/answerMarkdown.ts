// The answer's text as the blocks a module draws: paragraphs, headings, bulleted or numbered lists,
// each made of inline runs (plain, bold, italic, code, link), fenced code blocks and dividers. Models write
// light Markdown even when asked for plain text, so the module shows it as formatting. A line of three
// dashes, asterisks or underscores or more, spaced or not, is the divider a model writes between sections,
// and a line of `=` or `-` right under a paragraph turns that paragraph into a heading, as CommonMark reads
// both. A mark the stream has not closed yet stays plain text until its closing half arrives, while a code
// block shows the lines received so far as soon as its fence opens. An image is never drawn, since it would
// load by itself: its description stays as text. A bare web address becomes a link labelled with its
// host and path, and a link inside bold or italic text stays a link. A link the conversation's guards
// do not allow stays as its words.

import { leadsToSitePage } from '@tensorpass/aiconnect';

export type InlineRun =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; runs: InlineRun[] }
  | { kind: 'em'; runs: InlineRun[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

export type AnswerBlock =
  | { kind: 'paragraph'; runs: InlineRun[] }
  | { kind: 'heading'; runs: InlineRun[] }
  | { kind: 'list'; ordered: boolean; start?: number; items: InlineRun[][] }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'rule' };

// A bare address ends before a space, a closing bracket, a quote or an asterisk, and never on the
// punctuation that closes a sentence: the same address the answer guard reads (LINK_TARGET in core). Its
// parentheses come in pairs, as in Wikipedia's `/wiki/Mercury_(planet)`, so a closing parenthesis with no
// opening one ends it. The address is read in pieces that each end on a letter or a pair, so the pair is
// tried as the address's end before its opening parenthesis is.
const ADDRESS_PAIR = String.raw`\([^\s()\]>"'\x60*]*\)`;
const BARE_ADDRESS = String.raw`(?:[^\s()\]>"'\x60*]*(?:${ADDRESS_PAIR}|[^\s)\]>"'\x60*.,;:!?]))+`;
// A link's address holds its parentheses in pairs too, and the first one left unpaired closes the link.
const LINK_DESTINATION = String.raw`(?:[^()\s]|\([^()\s]*\)|\()+`;
const INLINE = new RegExp([
  String.raw`\*\*([^*\n]+)\*\*`,
  String.raw`\x60([^\x60\n]+)\x60`,
  String.raw`!\[([^\]\n]*)\]\(${LINK_DESTINATION}\)`,
  String.raw`\[([^\]\n]+)\]\((${LINK_DESTINATION})\)`,
  String.raw`\b((?:https?:\/\/|www\.)${BARE_ADDRESS})`,
  String.raw`\*([^*\s][^*\n]*?)\*`,
].join('|'), 'gi');
const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;
// A divider, as CommonMark reads one (a thematic break): three or more of the same mark, with spaces between
// them or not, indented by three spaces at most. It is read before a list item, since `* * *` and `- - -`
// start as bullets.
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
// A line of `=` or of `-` with no space between them, right under a paragraph, makes that paragraph a
// heading (a setext heading in CommonMark). It is read before the divider, since CommonMark gives `---`
// under a paragraph to the heading.
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
// A fence of three backticks or tildes or more opens a code block, the first word after it naming the
// code's language. A backtick fence's line holds no other backtick, as in CommonMark.
const FENCE = /^([ \t]*)(\x60{3,}|~{3,})(.*)$/;
const PARTIAL_FENCE = /^[ \t]*(\x60{1,2}|~{1,2})$/;
const PARTIAL_RULE = /^ {0,3}([-*_])(?:[ \t]*\1)?[ \t]*$/;
const WEB_OR_MAIL = /^(https?:\/\/|mailto:)/i;
const SCHEME = /^https?:\/\//i;
const LABEL_LENGTH = 40;

// Whether `href` stays on the page's own site, read as the conversation's guards read it.
export function onSite(href: string): boolean {
  return leadsToSitePage(href, globalThis.location?.origin);
}

// Links open only to the web, to mail, or to a page of the site itself.
function opensSafely(href: string): boolean {
  return WEB_OR_MAIL.test(href) || onSite(href);
}

// A bare address as a reader scans it: the host without www and the path, cut at LABEL_LENGTH.
function addressLabel(href: string): string {
  const url = new URL(href);
  const label = `${url.host.replace(/^www\./i, '')}${url.pathname.replace(/\/$/, '')}`;
  return label.length > LABEL_LENGTH ? `${label.slice(0, LABEL_LENGTH - 1)}…` : label;
}

function addressRun(address: string): InlineRun {
  const href = SCHEME.test(address) ? address : `https://${address}`;
  return URL.canParse(href) ? { kind: 'link', text: addressLabel(href), href } : { kind: 'text', text: address };
}

function markRun(match: RegExpExecArray): InlineRun {
  const [whole, strong, code, imageText, linkText, href, address, em] = match;
  if (strong !== undefined) {
    return { kind: 'strong', runs: inlineRuns(strong) };
  }
  if (code !== undefined) {
    return { kind: 'code', text: code };
  }
  if (imageText !== undefined) {
    return { kind: 'text', text: imageText };
  }
  if (linkText !== undefined) {
    return opensSafely(href) ? { kind: 'link', text: linkText, href } : { kind: 'text', text: whole };
  }
  if (address !== undefined) {
    return addressRun(address);
  }
  return { kind: 'em', runs: inlineRuns(em) };
}

export function inlineRuns(text: string): InlineRun[] {
  const runs: InlineRun[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > cursor) {
      runs.push({ kind: 'text', text: text.slice(cursor, match.index) });
    }
    runs.push(markRun(match));
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    runs.push({ kind: 'text', text: text.slice(cursor) });
  }
  return runs;
}

interface ListItemLine {
  ordered: boolean;
  number: number;
  text: string;
}

function listItem(line: string): ListItemLine | null {
  const bullet = BULLET.exec(line);
  if (bullet) {
    return { ordered: false, number: 1, text: bullet[1] };
  }
  const numbered = NUMBERED.exec(line);
  return numbered ? { ordered: true, number: Number(numbered[1]), text: numbered[2] } : null;
}

// Adds a list item to the list above it when that list has the same kind, else starts a list. A numbered
// list keeps the number of its first item, so the steps a code block splits go on counting.
function addListItem(blocks: AnswerBlock[], item: ListItemLine): void {
  const last = blocks.at(-1);
  if (last?.kind === 'list' && last.ordered === item.ordered) {
    last.items.push(inlineRuns(item.text));
    return;
  }
  const start = item.ordered ? { start: item.number } : {};
  blocks.push({ kind: 'list', ordered: item.ordered, ...start, items: [inlineRuns(item.text)] });
}

// Adds a line to the blocks read so far: an underline turns the paragraph right above it into a heading,
// a list item joins the list above it, a heading and a divider stand alone, and other lines join the
// paragraph above them until a blank line ends it.
function addLine(blocks: AnswerBlock[], line: string, afterBlank: boolean): void {
  const last = blocks.at(-1);
  const inParagraph = last?.kind === 'paragraph' && !afterBlank;
  if (inParagraph && UNDERLINE.test(line)) {
    blocks[blocks.length - 1] = { kind: 'heading', runs: last.runs };
    return;
  }
  if (RULE.test(line)) {
    blocks.push({ kind: 'rule' });
    return;
  }
  const item = listItem(line);
  if (item) {
    addListItem(blocks, item);
    return;
  }
  const heading = HEADING.exec(line);
  if (heading) {
    blocks.push({ kind: 'heading', runs: inlineRuns(heading[1]) });
    return;
  }
  if (inParagraph) {
    last.runs.push({ kind: 'text', text: '\n' }, ...inlineRuns(line));
    return;
  }
  blocks.push({ kind: 'paragraph', runs: inlineRuns(line) });
}

// The blocks with every link the guards do not allow turned back into its words, inside bold and
// italic text too.
export function keepAllowedLinks(blocks: AnswerBlock[], allowed: (href: string) => boolean): AnswerBlock[] {
  const runs = (items: InlineRun[]): InlineRun[] => items.map((run): InlineRun => {
    if (run.kind === 'strong' || run.kind === 'em') {
      return { ...run, runs: runs(run.runs) };
    }
    return run.kind === 'link' && !allowed(run.href) ? { kind: 'text', text: run.text } : run;
  });
  return blocks.map((block) => {
    if (block.kind === 'code' || block.kind === 'rule') {
      return block;
    }
    return block.kind === 'list' ? { ...block, items: block.items.map(runs) } : { ...block, runs: runs(block.runs) };
  });
}

type CodeBlock = Extract<AnswerBlock, { kind: 'code' }>;

interface OpenCode {
  block: CodeBlock;
  marks: string;
  indent: number;
  lines: string[];
}

// Opens a code block on a fence line, after the blocks read so far.
function openCode(line: string, blocks: AnswerBlock[]): OpenCode | null {
  const fence = FENCE.exec(line);
  if (!fence) {
    return null;
  }
  const [, indent, marks, info] = fence;
  if (marks.startsWith('\x60') && info.includes('\x60')) {
    return null;
  }
  const block: CodeBlock = { kind: 'code', language: info.trim().split(/\s+/)[0], text: '' };
  blocks.push(block);
  return { block, marks, indent: indent.length, lines: [] };
}

// Adds a line to an open code block, or closes it on a fence of the same mark at least as long. Each
// line loses the fence's own indentation, so a block written under a list item keeps only its own.
function addCodeLine(code: OpenCode, line: string): OpenCode | null {
  const mark = line.trim();
  if (mark.length >= code.marks.length && [...mark].every((char) => char === code.marks[0])) {
    return null;
  }
  const indent = Math.min(line.length - line.trimStart().length, code.indent);
  code.lines.push(line.slice(indent));
  code.block.text = code.lines.join('\n').trimEnd();
  return code;
}

// The blocks of an answer. While it streams, a last line that may be the start of a fence (one or two
// backticks or tildes) or of a divider or a heading's underline (one or two dashes, asterisks or
// underscores) waits for the next piece, so the visitor never sees the marks themselves.
export function answerBlocks(text: string, streaming = false): AnswerBlock[] {
  const lines = text.split('\n');
  const last = lines.at(-1) ?? '';
  if (streaming && (PARTIAL_FENCE.test(last) || PARTIAL_RULE.test(last))) {
    lines.pop();
  }
  const blocks: AnswerBlock[] = [];
  let afterBlank = true;
  let code: OpenCode | null = null;
  for (const line of lines) {
    if (code) {
      code = addCodeLine(code, line);
      continue;
    }
    code = openCode(line, blocks);
    if (code) {
      continue;
    }
    if (!line.trim()) {
      afterBlank = true;
      continue;
    }
    addLine(blocks, line, afterBlank);
    afterBlank = false;
  }
  return blocks;
}
