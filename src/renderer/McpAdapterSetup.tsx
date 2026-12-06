import { type McpUiState } from '../shared/mcp';

export function McpAdapterSetup({
    state,
    label,
    hint,
}: {
    state: McpUiState | null;
    label: string;
    hint: string;
}) {
    const adapter = state?.adapter;
    if (!adapter || adapter.installed) return null;

    return (
        <div className='setting-row'>
            <label className='label'>
                <div>{label}</div>
                <input
                    className='field'
                    style={{ width: '100%' }}
                    value={adapter.directory}
                    readOnly={true}
                    onFocus={(event) => event.currentTarget.select()}
                />
                <div className='hint'>{hint}</div>
            </label>
        </div>
    );
}
