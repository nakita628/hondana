import starlight from '@astrojs/starlight'
import mermaid from 'astro-mermaid'
import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://nakita628.github.io',
  base: '/hondana',
  server: { host: true },
  integrations: [
    mermaid(),
    starlight({
      title: 'Hondana',
      customCss: ['./src/styles/custom.css'],
      locales: {
        root: { label: '日本語', lang: 'ja' },
      },
      sidebar: [
        {
          label: 'Web API の設計',
          items: [
            'web-api-design',
            {
              label: '第1部',
              collapsed: true,
              items: [{ autogenerate: { directory: 'web-api-design/part1' } }],
            },
            {
              label: '第2部 ユーザブルな API の設計',
              collapsed: true,
              items: [{ autogenerate: { directory: 'web-api-design/part2' } }],
            },
            {
              label: '第3部 コンテキストに応じた API デザイン',
              collapsed: true,
              items: [{ autogenerate: { directory: 'web-api-design/part3' } }],
            },
          ],
        },
        {
          label: 'Web API テスト技法（TypeScript 版）',
          items: [
            'web-api-testing-typescript',
            {
              label: '第1部 テスト戦略の確立',
              collapsed: true,
              items: [{ autogenerate: { directory: 'web-api-testing-typescript/part1' } }],
            },
            {
              label: '第2部 テスト戦略立案のための基礎知識',
              collapsed: true,
              items: [{ autogenerate: { directory: 'web-api-testing-typescript/part2' } }],
            },
            {
              label: '第3部 テスト戦略の拡充',
              collapsed: true,
              items: [{ autogenerate: { directory: 'web-api-testing-typescript/part3' } }],
            },
          ],
        },
      ],
    }),
  ],
})
