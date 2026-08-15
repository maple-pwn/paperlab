// 把 pdfjs-dist 的 CMap 与标准字体复制到 public/，供 PDF.js 渲染 CJK 字体使用。
import { cpSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

for (const [srcName, dstName] of [
  ['node_modules/pdfjs-dist/cmaps', 'public/cmaps'],
  ['node_modules/pdfjs-dist/standard_fonts', 'public/standard_fonts'],
]) {
  const src = new URL(`../${srcName}/`, import.meta.url)
  const dst = `${root}${dstName}`
  if (!existsSync(fileURLToPath(src))) {
    console.error(`[paperlab] 缺少 ${srcName}，请先 pnpm install`)
    process.exit(1)
  }
  mkdirSync(dst, { recursive: true })
  cpSync(fileURLToPath(src), dst, { recursive: true })
  console.log(`[paperlab] 已复制 ${srcName} -> ${dstName}`)
}
