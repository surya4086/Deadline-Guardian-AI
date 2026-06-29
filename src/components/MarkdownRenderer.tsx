import React from 'react';

interface MarkdownRendererProps {
  content: string;
}

export default function MarkdownRenderer({ content }: MarkdownRendererProps) {
  if (!content) return null;

  // Split into lines
  const lines = content.split('\n');

  return (
    <div className="space-y-4 text-slate-700 leading-relaxed font-sans text-sm md:text-base">
      {lines.map((line, idx) => {
        const trimmed = line.trim();

        // Empty line
        if (trimmed === '') {
          return <div key={idx} className="h-2" />;
        }

        // Headings
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="text-base font-bold text-slate-900 mt-6 mb-2 tracking-tight flex items-center gap-2">
              <span className="w-1.5 h-4 bg-slate-800 rounded-full inline-block"></span>
              {parseInlineMarkdown(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-lg font-bold text-slate-900 mt-8 mb-3 tracking-tight border-b border-slate-100 pb-1 flex items-center gap-2">
              <span className="w-2 h-5 bg-slate-900 rounded-full inline-block"></span>
              {parseInlineMarkdown(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={idx} className="text-xl font-bold text-slate-900 mt-8 mb-4 tracking-tight flex items-center gap-2">
              <span className="w-2.5 h-6 bg-slate-950 rounded-full inline-block"></span>
              {parseInlineMarkdown(trimmed.slice(2))}
            </h2>
          );
        }

        // Bullet points
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-3 py-0.5">
              <span className="text-slate-400 mt-1.5 text-xs select-none">•</span>
              <p className="text-slate-700 flex-1">{parseInlineMarkdown(trimmed.slice(2))}</p>
            </div>
          );
        }

        // Numbered list items
        const numMatch = trimmed.match(/^(\d+)\.\s(.*)/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-3 py-0.5">
              <span className="text-slate-500 font-mono text-xs mt-1 font-semibold select-none">{numMatch[1]}.</span>
              <p className="text-slate-700 flex-1">{parseInlineMarkdown(numMatch[2])}</p>
            </div>
          );
        }

        // Standard paragraph
        return (
          <p key={idx} className="text-slate-700">
            {parseInlineMarkdown(trimmed)}
          </p>
        );
      })}
    </div>
  );
}

// Simple helper to parse inline **bold**
function parseInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*.*?\*\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={index} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}
