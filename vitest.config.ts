import { defineConfig } from 'vitest/config';

const minimumCoverage = { statements: 90, branches: 90, functions: 90, lines: 90 };

export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
        environment: 'node',
        // Keep explicitly requested CSS text available for layout regression tests.
        css: { include: [/\.css\?raw$/] },
        globalSetup: ['test/globalSetup.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text-summary'],
            include: ['src/**/*.{ts,tsx}'],
            thresholds: {
                ...minimumCoverage,
                'src/main/**': minimumCoverage,
                'src/renderer/**': minimumCoverage,
                'src/shared/**': minimumCoverage,
                'src/preload/**': minimumCoverage,
                'src/mcp/**': minimumCoverage,
            },
        },
    },
});
