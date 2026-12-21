import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://nakita628.github.io',
  base: '/hondana',
  integrations: [
    starlight({
      title: 'hondana',
    }),
  ],
});
