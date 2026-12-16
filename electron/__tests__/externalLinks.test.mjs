import { describe, it, expect } from 'vitest';
import externalLinks from '../externalLinks.cjs';
const { externalLinkHandler } = externalLinks;

const fakeShell = (opened) => ({ openExternal: (url) => { opened.push(url); return Promise.resolve(); } });

describe('externalLinkHandler', () => {
  it('opens web links in the system browser and never in an app window', () => {
    const opened = [];
    const handle = externalLinkHandler(fakeShell(opened));
    expect(handle({ url: 'https://openenergyplatform.org/scenario-bundles/id/x' })).toEqual({ action: 'deny' });
    expect(handle({ url: 'http://example.org/' })).toEqual({ action: 'deny' });
    expect(opened).toEqual(['https://openenergyplatform.org/scenario-bundles/id/x', 'http://example.org/']);
  });

  it('opens nothing for other schemes', () => {
    const opened = [];
    const handle = externalLinkHandler(fakeShell(opened));
    for (const url of ['file:///C:/Windows/system32/calc.exe', 'javascript:alert(1)', 'data:text/html,x', 'blob:null/1', 'not a url']) {
      expect(handle({ url })).toEqual({ action: 'deny' });
    }
    expect(opened).toEqual([]);
  });
});
