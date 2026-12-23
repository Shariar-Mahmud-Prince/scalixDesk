import { ChevronRight } from 'lucide-react';
import { isBlankParagraph, isRichDescription, markerFor, parseDescription, sanitizeInline, type EditorBlock } from './model';
import { resolveMediaUrl } from '../../lib/api';

function InlineHtml({ html }: { html: string }) {
  const safe = sanitizeInline(html);
  if (!safe) return <br />;
  return <span dangerouslySetInnerHTML={{ __html: safe }} />;
}

function ReadBlock({ block, marker }: { block: EditorBlock; marker: string | null }) {
  if (block.type === 'divider') return <hr className="notion-hr" />;

  const colorProps = {
    'data-color': block.color || undefined,
    'data-bg': block.bg || undefined,
  };

  if (block.type === 'code') {
    return (
      <div className="notion-code-block">
        {block.lang && <div className="notion-code-lang">{block.lang}</div>}
        <pre>
          <code>{block.html}</code>
        </pre>
      </div>
    );
  }

  if (block.type === 'table' && block.rows.length > 0) {
    const [head, ...body] = block.rows;
    return (
      <div className="notion-table-wrap my-2 overflow-x-auto">
        <table className="notion-table">
          <thead>
            <tr>
              {head.map((cell, ci) => (
                <th key={ci}>{cell}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, ri) => (
              <tr key={ri}>
                {row.map((cell, ci) => (
                  <td key={ci}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (block.type === 'image' && block.src) {
    const resolved = block.src.startsWith('/uploads/') ? resolveMediaUrl(block.src) ?? block.src : block.src;
    return (
      <figure className="notion-image-block my-3">
        <img src={resolved} alt={block.caption || 'Embedded image'} className="max-h-[420px] rounded-lg border border-slate-200 object-contain dark:border-slate-700" />
        {block.caption && <figcaption className="mt-1.5 text-xs text-slate-500">{block.caption}</figcaption>}
      </figure>
    );
  }

  if (block.type === 'toggle') {
    return (
      <details className="notion-toggle" open={block.open} {...colorProps}>
        <summary>
          <ChevronRight className="notion-toggle-chevron" aria-hidden />
          <span>
            <InlineHtml html={block.html} />
          </span>
        </summary>
        <div className="notion-toggle-body">
          <InlineHtml html={block.body} />
        </div>
      </details>
    );
  }

  const indent = { marginLeft: block.indent ? `${block.indent * 1.25}rem` : undefined };

  return (
    <div className="notion-read-line" data-type={block.type} style={indent} {...colorProps}>
      {block.type === 'callout' && (
        <span className="notion-emoji" aria-hidden>
          {block.emoji}
        </span>
      )}
      {block.type === 'todo' && (
        <span className={`notion-check ${block.checked ? 'is-on' : ''}`} aria-hidden />
      )}
      {marker && <span className="notion-marker">{marker}</span>}
      <span className={block.checked ? 'notion-struck' : undefined}>
        <InlineHtml html={block.html} />
      </span>
    </div>
  );
}

export function RichDescription({ value }: { value: string | null | undefined }) {
  if (!value?.trim()) {
    return <span className="text-slate-400 italic">No description provided.</span>;
  }
  if (!isRichDescription(value)) {
    return <div className="text-sm leading-6 whitespace-pre-wrap">{value}</div>;
  }

  const blocks = parseDescription(value);
  if (blocks.every(isBlankParagraph)) {
    return <span className="text-slate-400 italic">No description provided.</span>;
  }

  return (
    <div className="notion-surface notion-readonly text-sm leading-6 text-slate-700 dark:text-slate-200">
      {blocks.map((block, index) => (
        <ReadBlock key={block.id} block={block} marker={markerFor(blocks, index)} />
      ))}
    </div>
  );
}
