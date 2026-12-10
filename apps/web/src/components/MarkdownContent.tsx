import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownContentProps {
  content: string;
  compact?: boolean;
}

function CodeBlock({ language, code }: { language?: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission failures
    }
  };

  return (
    <div className="my-2.5 rounded-lg bg-[#111110] border border-white/[0.08] overflow-hidden">
      <div className="px-3 py-1 bg-white/[0.03] border-b border-white/[0.06] flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-mono text-[#8a867e]">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-[10.5px] text-[#8a867e] hover:text-[#eceae4] transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#6bb88b]" />
              Kopiert
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              Kopieren
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[12px] font-mono text-[#dcd9d0] leading-relaxed m-0">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownContent({ content, compact = false }: MarkdownContentProps) {
  const baseText = compact ? 'text-[13px]' : 'text-[13.5px]';

  return (
    <div className={`${baseText} leading-relaxed text-[#eceae4] break-words space-y-2.5`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="text-[17px] font-semibold text-[#f7f5ef] tracking-tight pt-2 pb-1 border-b border-white/[0.08] first:pt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-[15px] font-semibold text-[#f5f3ed] tracking-tight pt-2 first:pt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-[13.5px] font-semibold text-[#f0ede6] pt-1.5 first:pt-0">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="leading-relaxed text-[#e6e3dc]">{children}</p>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#faf8f3]">{children}</strong>
          ),
          em: ({ children }) => <em className="italic text-[#dfdCD4]">{children}</em>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1 text-[#e6e3dc] marker:text-[#d97757]/70">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1 text-[#e6e3dc] marker:text-[#a8a49b]">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[#d97757]/60 pl-3.5 py-0.5 my-2 text-[#c4c0b7] bg-white/[0.02] rounded-r-md">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="border-white/[0.08] my-3" />,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#e68a6b] hover:text-[#f2a286] underline underline-offset-2"
            >
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="my-2.5 overflow-x-auto rounded-lg border border-white/[0.09]">
              <table className="w-full text-left border-collapse text-[12px]">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-white/[0.04] text-[#f2f0ea] font-semibold">{children}</thead>
          ),
          tbody: ({ children }) => <tbody className="divide-y divide-white/[0.06]">{children}</tbody>,
          tr: ({ children }) => <tr className="hover:bg-white/[0.02]">{children}</tr>,
          th: ({ children }) => (
            <th className="px-3 py-2 border-b border-white/[0.09] font-medium">{children}</th>
          ),
          td: ({ children }) => <td className="px-3 py-1.5 text-[#d8d5ce]">{children}</td>,
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }: { className?: string; children?: ReactNode }) => {
            const raw = String(children ?? '');
            const match = /language-([a-zA-Z0-9_+-]+)/.exec(className || '');
            const isBlock = Boolean(match) || raw.includes('\n');

            if (isBlock) {
              return <CodeBlock language={match?.[1]} code={raw.replace(/\n$/, '')} />;
            }

            return (
              <code className="px-1.5 py-0.5 rounded bg-[#2a2925] border border-white/[0.07] font-mono text-[0.88em] text-[#f0c7b4]">
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
