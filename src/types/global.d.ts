declare namespace NodeJS {
	interface Process {
		env: Record<string, string>;
	}
}

declare const process: NodeJS.Process;

declare module '@spicemod/creator';

// Set by spice.config.ts from package.json.
declare const __SPICY_CARD_VERSION__: string;
