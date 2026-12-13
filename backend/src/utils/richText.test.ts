import { describe, expect, it } from 'vitest';
import { descriptionToPlain } from './richText';

describe('descriptionToPlain', () => {
  it('leaves older plain descriptions unchanged', () => {
    expect(descriptionToPlain('Ship the homepage')).toBe('Ship the homepage');
  });

  it('flattens a rich task description for email', () => {
    const stored =
      '<!--sdx--><h2>Brief</h2><ul data-type="todo"><li data-checked="true">Done</li><li data-checked="false">Left</li></ul><pre><code>a &lt; b</code></pre>';
    const plain = descriptionToPlain(stored);
    expect(plain).toContain('Brief');
    expect(plain).toContain('☑ Done');
    expect(plain).toContain('☐ Left');
    expect(plain).toContain('a < b');
    expect(plain).not.toContain('<h2');
  });
});
