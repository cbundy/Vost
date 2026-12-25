/** A reply's text cut into plain text and fenced code blocks, so that drafted Pine can be opened or copied. */
export type TextPart =
  | { type: 'text'; text: string }
  /** `pine` is set only for a finished block marked exactly `pine`: half a script is not offered to the editor. */
  | { type: 'code'; lang: string; code: string; pine: boolean };

const OPEN = /^([ \t]*)(`{3,})[ \t]*([^`]*)$/;
const CLOSE = /^[ \t]*(`{3,})[ \t]*$/;

export function splitReply(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let plain: string[] = [];
  let block: { indent: string; fence: number; lang: string; lines: string[] } | null = null;

  const flushText = (): void => {
    const joined = plain.join('\n').replace(/^\n+|\n+$/g, '');
    if (joined.trim()) parts.push({ type: 'text', text: joined });
    plain = [];
  };
  const flushCode = (closed: boolean): void => {
    const { lang, lines } = block!;
    parts.push({ type: 'code', lang, code: lines.join('\n'), pine: closed && lang === 'pine' });
    block = null;
  };

  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (block) {
      const close = CLOSE.exec(line);
      if (close && close[1].length >= block.fence) flushCode(true);
      else block.lines.push(line.startsWith(block.indent) ? line.slice(block.indent.length) : line);
      continue;
    }
    const open = OPEN.exec(line);
    if (open) {
      flushText();
      block = { indent: open[1], fence: open[2].length, lang: open[3].trim().split(/\s+/)[0], lines: [] };
    } else plain.push(line);
  }
  if (block) flushCode(false);
  else flushText();
  return parts;
}
