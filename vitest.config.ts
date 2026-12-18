import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
        environment: 'node',
        globalSetup: ['test/globalSetup.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text-summary'],
            include: ['src/**/*.{ts,tsx}'],
            thresholds: {
                statements: 50,
                branches: 46,
                functions: 37,
                lines: 50,
            },
        },
    },
});
