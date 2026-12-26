import { statSync } from 'node:fs';
import nodePath from 'node:path';

import { type McpUiState } from '../../shared/mcp';

export function connectionText(
    { standalone, cliPath }: AdapterOptions,
    connectionFile: string,
    adapterInstalled: boolean,
): string {
    if (!adapterInstalled) return '';

    return JSON.stringify(
        {
            mcpServers: {
                'owa-widget': {
                    command: standalone ? cliPath : 'node',
                    args: [...(standalone ? [] : [cliPath]), '--connection-file', connectionFile],
                },
            },
        },
        null,
        2,
    );
}

export function standaloneAdapter(options: AdapterOptions): McpUiState['adapter'] {
    if (!options.standalone) return;
    const { cliPath } = options;
    const directory = nodePath.dirname(cliPath);
    try {
        return {
            directory,
            installed: statSync(cliPath, { throwIfNoEntry: false })?.isFile() ?? false,
        };
    } catch {
        return { directory, installed: false };
    }
}

interface AdapterOptions {
    standalone?: boolean;
    cliPath: string;
}
