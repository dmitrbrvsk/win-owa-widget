import baseConfig from 'arui-presets-lint/knip';
import { type KnipConfig } from 'knip';

export default {
    ...baseConfig,
    entry: [
        ...baseConfig.entry,
        // Invoked from CI and tests by path, so knip cannot see these calls.
        'scripts/build-mcp-sea.mjs',
        'scripts/check-mcp-sea.mjs',
        'scripts/check-update-metadata.mjs',
        'test/electronCertificate.ts',
        'test/electronUpdates.ts',
        'test/ipcTestEntry.ts',
    ],
    ignoreDependencies: [
        ...baseConfig.ignoreDependencies,
        // Resolved from scripts/build-mcp-sea.mjs at runtime for the SEA postject step.
        'postject',
    ],
    ignoreBinaries: ['pwsh', 'openssl'],
} satisfies KnipConfig;
