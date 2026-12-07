import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';

export default defineConfig({
  site: 'https://g2agentlab.dev',
  integrations: [mdx()],
});
