const DOC_MARKER = '<!--sdx-->';

/** Flatten a task description for plain-text surfaces such as email quotes. */
export function descriptionToPlain(value: string | null | undefined): string {
  if (!value) return '';
  if (!value.startsWith(DOC_MARKER)) return value;
  return value
    .slice(DOC_MARKER.length)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n')
    .replace(/<li\b([^>]*)>/gi, (_match, attrs: string) => {
      if (/data-checked="true"/.test(attrs)) return '\n☑ ';
      if (/data-checked="false"/.test(attrs)) return '\n☐ ';
      return '\n• ';
    })
    .replace(/<\/(p|h1|h2|h3|li|blockquote|div|summary|pre|aside|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
