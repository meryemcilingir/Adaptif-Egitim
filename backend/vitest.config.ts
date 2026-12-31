import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    // prisma/*.spec.ts: seed denetimleri (frontend demo verisini kullanır).
    include: ['src/**/*.spec.ts', 'prisma/**/*.spec.ts'],
  },
});
