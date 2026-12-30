import page from './src/index.html';

const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 5173,
    routes: { '/': page },
    development: false
});
console.log(`VSWork ${server.url}`);
