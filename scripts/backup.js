require('dotenv').config();
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const output = path.resolve(process.argv[2] || `backup-${new Date().toISOString().replace(/[:.]/g,'-')}.dump`);
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is required'); process.exit(1); }
fs.mkdirSync(path.dirname(output), { recursive: true });
const child = spawn('pg_dump', ['--format=custom', '--file', output, process.env.DATABASE_URL], { stdio: 'inherit' });
child.on('error', error => { console.error(`pg_dump failed: ${error.message}`); process.exit(1); });
child.on('exit', code => { if (code === 0) console.log(`Backup created: ${output}`); process.exit(code ?? 1); });
