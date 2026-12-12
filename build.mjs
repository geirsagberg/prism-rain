import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

const license = await readFile('node_modules/three/LICENSE', 'utf8')
const bundle = await build({
  banner: {js: `/*! ${license} */`},
  entryPoints: ['src/main.ts'],
  bundle: true,
  minify: true,
  write: false,
  legalComments: 'inline',
  target: 'es2022'
})
const html = await readFile('src/index.html', 'utf8')
await writeFile('Prism.html', html.replace('/* bundle */', () => bundle.outputFiles[0].text))
