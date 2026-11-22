export type ExportFormat = 'pdf' | 'png' | 'ink';
export type ExportTarget = 'vault' | 'clipboard' | 'share';

/** Last export sheet choice; module-level and mutated in place so it survives across page-mode sessions. */
export const exportChoice: { format: ExportFormat; to: ExportTarget } = { format: 'pdf', to: 'vault' };
