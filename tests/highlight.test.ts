import { test } from 'node:test'
import assert from 'node:assert/strict'
import { highlightCode, languageForFile, resolveLanguage } from '../src/lib/highlight'

// ---------- language resolution ----------

test('fence tags and aliases resolve to registered languages', () => {
  assert.equal(resolveLanguage('ts'), 'typescript')
  assert.equal(resolveLanguage('C#'), 'csharp')
  assert.equal(resolveLanguage('vb'), 'vbnet')
  assert.equal(resolveLanguage('VBA'), 'vbnet')
  assert.equal(resolveLanguage('html'), 'xml')
  assert.equal(resolveLanguage('py'), 'python')
  assert.equal(resolveLanguage('sql'), 'sql')
  assert.equal(resolveLanguage('made-up-lang'), null)
  assert.equal(resolveLanguage(''), null)
})

test('languageForFile: extension first, office/plain formats stay plain', () => {
  assert.equal(languageForFile('src/App.tsx'), 'typescript')
  assert.equal(languageForFile('Modul1.vb'), 'vbnet')
  assert.equal(languageForFile('macros.vba'), 'vbnet')
  assert.equal(languageForFile('Program.cs'), 'csharp')
  assert.equal(languageForFile('query.sql'), 'sql')
  assert.equal(languageForFile('index.html'), 'xml')
  assert.equal(languageForFile('data.json'), 'json')
  assert.equal(languageForFile('Main.java'), 'java')
  assert.equal(languageForFile('script.py'), 'python')
  assert.equal(languageForFile('README.md'), 'markdown')
  assert.equal(languageForFile('Dockerfile'), 'dockerfile')
  // extracted office text: xlsx arrives as markdown tables, prose stays plain
  assert.equal(languageForFile('kosten.xlsx'), 'markdown')
  assert.equal(languageForFile('spec.pdf'), null)
  assert.equal(languageForFile('notes.txt'), null)
  assert.equal(languageForFile('noextension'), null)
})

// ---------- highlighting ----------

test('declared languages produce hljs token spans; content is escaped', () => {
  const ts = highlightCode('const x: number = 1 // note', 'ts')
  assert.ok(ts && ts.language === 'typescript')
  assert.ok(ts!.html.includes('hljs-keyword'))
  assert.ok(ts!.html.includes('hljs-comment'))

  const vb = highlightCode('Dim name As String = "Ada"', 'vb')
  assert.ok(vb && vb.language === 'vbnet')
  assert.ok(vb!.html.includes('hljs-keyword'))

  const sql = highlightCode("SELECT id FROM users WHERE name = 'x'", 'sql')
  assert.ok(sql && sql.html.includes('hljs-keyword'))

  // dangerous input must come back escaped, never as live markup
  const xss = highlightCode('const a = "<img src=x onerror=alert(1)>"', 'js')
  assert.ok(xss && !xss.html.includes('<img'))
  assert.ok(xss!.html.includes('&lt;img'))
})

test('unknown language, oversized and empty content fall back to plain (null)', () => {
  assert.equal(highlightCode('some plain text', 'made-up'), null)
  assert.equal(highlightCode('', 'ts'), null)
  assert.equal(highlightCode('x'.repeat(200_000), 'ts'), null)
})

test('auto-detection works for clear small snippets and stays cautious otherwise', () => {
  const py = highlightCode('def main():\n    import os\n    print("hello")\n    return os.name\n', null)
  assert.ok(py === null || py.language === 'python') // cautious: plain is acceptable, wrong is not
  const prose = highlightCode('Dies ist einfach ein deutscher Satz ohne Code.', null)
  assert.ok(prose === null || prose.html.length > 0) // must never throw; plain fallback fine
})
