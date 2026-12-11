import { defineConfig } from 'vitest/config';

// Test-only config: `vite build` keeps using vite.config.ts.
export default defineConfig({
    test: {
        setupFiles: ['./src/test/setup-web-storage.ts'],
    },
});
