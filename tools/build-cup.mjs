import { build } from 'esbuild';
if (!process.argv[2]) throw Error('Expected a path for the server bundle');
await build({entryPoints:['server/cup.mjs'], outfile:process.argv[2],platform:'node',target:'node22',format:'esm',bundle:true});
