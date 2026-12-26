// One toolbox that hands each tool name to the first child that knows it.
import { type Toolbox, type ToolContext } from './toolbox';

export function compositeToolbox(...parts: readonly Toolbox[]): Toolbox {
    return {
        close() {
            for (const part of parts) part.close?.();
        },
        async handle(tool: string, args: unknown, ctx: ToolContext) {
            for (const part of parts) {
                // eslint-disable-next-line no-await-in-loop -- The first matching part handles the call; unknown names fall through.
                const result = await part.handle(tool, args, ctx);
                if (result !== undefined) return result;
            }
        },
    };
}
