// The socket and restart scenarios under tests/ run a real server and can pass 5 s under load.
export default [
	{
		extends: './vite.config.js',
		test: { name: 'unit', include: ['src/**/*.test.ts'] }
	},
	{
		extends: './vite.config.js',
		test: {
			name: 'server',
			include: ['tests/**/*.test.ts'],
			testTimeout: 20_000,
			hookTimeout: 20_000
		}
	}
];
