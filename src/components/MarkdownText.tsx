import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownTextProps {
  text: string;
  className?: string;
}

function isSafeHttpUrl(raw: string): boolean {
  return /^https?:\/\/[^\s<>"']+$/i.test(raw.trim());
}

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      nodes.push(
        <code
          key={key}
          dir="ltr"
          className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90 font-mono text-[0.86em] text-slate-900 dark:text-slate-100"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-slate-950 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:text-blue-700 dark:hover:text-blue-300"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (isSafeHttpUrl(token)) {
      const cleanedUrl = token.replace(/[.,;:!?]+$/, '');
      const trailing = token.slice(cleanedUrl.length);
      nodes.push(
        <React.Fragment key={key}>
          <a
            href={cleanedUrl}
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            className="text-blue-600 dark:text-blue-400 underline underline-offset-2 break-all hover:text-blue-700 dark:hover:text-blue-300"
          >
            {cleanedUrl}
          </a>
          {trailing}
        </React.Fragment>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

const CodeBlock: React.FC<{ code: string; lang: string }> = ({ code, lang }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      dir="ltr"
      className="my-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-800 bg-slate-900/90 text-[11px] font-mono text-slate-400">
        <span>{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-xs font-mono leading-relaxed whitespace-pre-wrap break-words">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function splitTableRow(row: string): string[] {
  const trimmed = row.trim();
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return stripped.split('|').map((cell) => cell.trim());
}

function isTableSeparatorRow(row: string): boolean {
  const trimmed = row.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isSpecialLineStart(line: string): boolean {
  return (
    line.trim() === '' ||
    line.trimStart().startsWith('```') ||
    /^(#{1,4})\s+/.test(line) ||
    /^\s*[-*•]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line) ||
    /^\s*>\s?/.test(line) ||
    /^\s*([-*_]){3,}\s*$/.test(line)
  );
}

export const MarkdownText: React.FC<MarkdownTextProps> = ({ text, className = '' }) => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(<CodeBlock key={`code-${i}`} code={codeLines.join('\n')} lang={lang} />);
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_]){3,}\s*$/.test(line)) {
      blocks.push(
        <hr
          key={`hr-${i}`}
          className="my-4 border-t border-slate-200 dark:border-slate-800"
        />
      );
      i++;
      continue;
    }

    // Markdown Table (header + separator + body rows)
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorRow(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const startIdx = i;
      i += 2; // skip header and separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`tbl-${startIdx}`}
          className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <table className="w-full text-xs sm:text-sm border-collapse text-start">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
              <tr>
                {headers.map((h, hIdx) => (
                  <th
                    key={`th-${startIdx}-${hIdx}`}
                    dir="auto"
                    className="px-3.5 py-2.5 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
                  >
                    {renderInline(h, `th-${startIdx}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {rows.map((r, rIdx) => (
                <tr
                  key={`tr-${startIdx}-${rIdx}`}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  {headers.map((_, cIdx) => (
                    <td
                      key={`td-${startIdx}-${rIdx}-${cIdx}`}
                      dir="auto"
                      className="px-3.5 py-2.5 text-slate-700 dark:text-slate-200 align-top tabular-nums"
                    >
                      {renderInline(r[cIdx] ?? '', `td-${startIdx}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings (h1 - h4)
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      blocks.push(
        <div
          key={`h-${i}`}
          dir="auto"
          className={`font-display font-bold text-slate-950 dark:text-slate-50 ${
            level === 1
              ? 'text-lg sm:text-xl mt-4 mb-1.5'
              : level === 2
                ? 'text-base sm:text-lg mt-3.5 mb-1'
                : level === 3
                  ? 'text-sm sm:text-base mt-3 mb-1'
                  : 'text-sm mt-2.5 mb-0.5'
          }`}
        >
          {renderInline(content, `h-${i}`)}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      const startIdx = i;
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${startIdx}`}
          dir="auto"
          className="my-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 px-4 py-3 text-slate-700 dark:text-slate-200 leading-relaxed"
        >
          {quoteLines.map((qLine, qIdx) => (
            <React.Fragment key={`ql-${startIdx}-${qIdx}`}>
              {qIdx > 0 && <br />}
              {renderInline(qLine, `bq-${startIdx}-${qIdx}`)}
            </React.Fragment>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const listItems: string[] = [];
      const startIdx = i;
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul
          key={`ul-${startIdx}`}
          className="my-2 space-y-1.5 ps-5 list-disc marker:text-blue-600 dark:marker:text-blue-400"
        >
          {listItems.map((item, idx) => (
            <li key={`li-${startIdx}-${idx}`} dir="auto" className="leading-relaxed">
              {renderInline(item, `ul-${startIdx}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const listItems: string[] = [];
      const startIdx = i;
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      blocks.push(
        <ol
          key={`ol-${startIdx}`}
          className="my-2 space-y-1.5 ps-5 list-decimal marker:font-semibold marker:text-blue-600 dark:marker:text-blue-400"
        >
          {listItems.map((item, idx) => (
            <li key={`oli-${startIdx}-${idx}`} dir="auto" className="leading-relaxed">
              {renderInline(item, `ol-${startIdx}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (group consecutive plain lines, stopping before tables/special blocks)
    const paraLines: string[] = [];
    const startIdx = i;
    while (
      i < lines.length &&
      !isSpecialLineStart(lines[i]) &&
      !(
        lines[i].includes('|') &&
        i + 1 < lines.length &&
        isTableSeparatorRow(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i]);
      i++;
    }

    blocks.push(
      <p key={`p-${startIdx}`} dir="auto" className="leading-relaxed my-1.5 first:mt-0 last:mb-0">
        {paraLines.map((pLine, pIdx) => (
          <React.Fragment key={`pl-${startIdx}-${pIdx}`}>
            {pIdx > 0 && <br />}
            {renderInline(pLine, `p-${startIdx}-${pIdx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className={`space-y-1.5 break-words ${className}`}>{blocks}</div>;
};
