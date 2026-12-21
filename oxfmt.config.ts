import { defineConfig } from 'oxfmt'

export default defineConfig({
  ignorePatterns: ['**/node_modules/**', '**/dist/**', '**/.astro/**'],
  printWidth: 100,
  singleQuote: true,
  semi: false,
  overrides: [
    {
      // 『Web API の設計』の要約は、oxfmt の既定値で整形されている。コード例の引用符を変えない。
      files: ['src/content/docs/web-api-design/**'],
      options: { singleQuote: false, semi: true },
    },
  ],
})
