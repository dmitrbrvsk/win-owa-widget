import baseConfig from 'arui-presets-lint/knip';
import { type KnipConfig } from 'knip';

export default {
    ...baseConfig,
    entry: [
        ...baseConfig.entry,
        // Invoked from CI and tests by path, so knip cannot see these calls.
        'scripts/build-mcp-sea.mjs',
        'scripts/check-mcp-sea.mjs',
    ],
    ignoreDependencies: [
        ...baseConfig.ignoreDependencies,
        // Resolved from scripts/build-mcp-sea.mjs at runtime for the SEA postject step.
        'postject',
    ],
    ignoreBinaries: ['pwsh'],
} satisfies KnipConfig;
