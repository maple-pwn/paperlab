import { defineConfig } from 'tsup'

// dsh-* 运行时包保持 external（由 dsh profile 的 peerDependencies 提供），
// 其余开发期依赖（如 schemastery）打进产物，保证插件零额外运行时依赖。
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  outDir: '../lib',
  external: [/^@deepseek-ai\/cordis/, /^@deepseek-ai\/dsh-/],
})
