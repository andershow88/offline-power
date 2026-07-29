// Applies the saved theme before first paint to avoid a flash of the wrong theme.
// Kept as a file (not an inline script) so the app can run under a strict CSP.
try {
  var t = localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  if (t === 'dark') document.documentElement.classList.add('dark')
} catch (e) {}
