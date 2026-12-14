// Reads a wrangler.jsonc and exits 1 if it could run code or change where wrangler sends the token:
// a build command, an env block, or a different entry point. Used by the branch-preview workflow on an untrusted file.
import { readFileSync } from 'node:fs'

function parseJsonc(text) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      let j = i + 1
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1
      if (i === 0) throw new Error('unterminated comment')
    } else if (c === ',' && /^\s*[}\]]/.test(text.slice(i + 1))) {
      // trailing comma
    } else out += c
  }
  return JSON.parse(out)
}

try {
  const config = parseJsonc(readFileSync(process.argv[2], 'utf8'))
  if (config.build || config.env || config.main !== 'worker/index.ts') throw new Error('build, env or main not allowed')
} catch (e) {
  console.error(`${process.argv[2]} refused: ${e.message}`)
  process.exit(1)
}
