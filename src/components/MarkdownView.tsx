import { Fragment, type ReactNode } from 'react';

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<Fragment key={keyIdx++}>{text.slice(lastIndex, match.index)}</Fragment>);
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={keyIdx++} className="font-semibold text-[#f3f5f8]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={keyIdx++}
          className="font-mono text-[0.86em] px-1.5 py-0.5 rounded bg-[#1b2029] text-[#c5d0e6] border border-[#272e3a]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch && isSafeExternalUrl(linkMatch[2])) {
        parts.push(
          <a
            key={keyIdx++}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#748ffc] hover:text-[#91a7ff] underline underline-offset-2"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        parts.push(<Fragment key={keyIdx++}>{token}</Fragment>);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(<Fragment key={keyIdx++}>{text.slice(lastIndex)}</Fragment>);
  }
  return parts;
}

export function MarkdownView({
  content,
  className = '',
  compact = false,
}: {
  content: string;
  className?: string;
  compact?: boolean;
}) {
  if (!content.trim()) return null;

  const lines = content.split('\n');
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let keyIdx = 0;

  const bodyClass = compact
    ? 'text-sm leading-relaxed text-[#d3d9e3]'
    : 'text-[15.5px] leading-[1.75] text-[#dde3ed] tracking-[0.005em]';

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul
        key={keyIdx++}
        className={`${compact ? 'space-y-1.5 my-2.5' : 'space-y-2.5 my-3.5'} pl-5 list-disc ${bodyClass}`}
      >
        {listItems.map((item, i) => (
          <li key={i}>{renderInline(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.startsWith('```')) {
      flushList();
      if (inCodeBlock) {
        blocks.push(
          <pre
            key={keyIdx++}
            className="my-4 p-4 rounded-lg bg-[#0d1015] border border-[#222731] overflow-x-auto font-mono text-xs text-[#cbd5e1]"
          >
            <code>{codeLines.join('\n')}</code>
          </pre>,
        );
        codeLines = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(rawLine);
      continue;
    }

    if (/^#{1,3}\s+/.test(line)) {
      flushList();
      const level = line.match(/^(#{1,3})\s+/)?.[1].length ?? 2;
      const text = line.replace(/^#{1,3}\s+/, '');
      if (level === 1) {
        blocks.push(
          <h2
            key={keyIdx++}
            className={`font-editorial ${compact ? 'text-xl mt-5 mb-2' : 'text-2xl mt-7 mb-3'} font-medium text-white`}
          >
            {renderInline(text)}
          </h2>,
        );
      } else if (level === 2) {
        blocks.push(
          <h3
            key={keyIdx++}
            className={`font-editorial ${compact ? 'text-lg mt-4 mb-1.5' : 'text-[20px] mt-6 mb-2.5'} font-medium text-[#f4f6fa]`}
          >
            {renderInline(text)}
          </h3>,
        );
      } else {
        blocks.push(
          <h4
            key={keyIdx++}
            className={`${compact ? 'text-sm mt-3.5 mb-1' : 'text-base mt-5 mb-2'} font-semibold text-[#e6ebf5]`}
          >
            {renderInline(text)}
          </h4>,
        );
      }
      continue;
    }

    if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      listItems.push(line.replace(/^([-*]|\d+\.)\s+/, ''));
      continue;
    }

    if (line.startsWith('> ')) {
      flushList();
      blocks.push(
        <blockquote
          key={keyIdx++}
          className={`my-4 py-2.5 px-4 border-y border-[#252b36] text-[#c7d0dd] italic ${compact ? 'text-sm' : 'text-[15px] leading-relaxed'}`}
        >
          {renderInline(line.slice(2))}
        </blockquote>,
      );
      continue;
    }

    if (line.trim() === '') {
      flushList();
      continue;
    }

    flushList();
    blocks.push(
      <p key={keyIdx++} className={`${bodyClass} ${compact ? 'my-2' : 'my-3'}`}>
        {renderInline(line)}
      </p>,
    );
  }

  flushList();

  return <div className={`${compact ? 'max-w-prose' : 'max-w-[68ch]'} ${className}`}>{blocks}</div>;
}
