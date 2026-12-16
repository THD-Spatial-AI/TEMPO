// Links that would open a new window (target="_blank", window.open) go to the
// system browser instead of a bare Electron window; other schemes open nothing.
// No electron dependency, so it is unit-tested with a fake shell.

function externalLinkHandler(shell) {
  return ({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  };
}

module.exports = { externalLinkHandler };
