require('dotenv').config();
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const input = path.resolve(process.argv[2] || '');
if (!process.env.DATABASE_URL || !input || !fs.existsSync(input)) { console.error('DATABASE_URL and an existing backup file are required'); process.exit(1); }
if (process.env.CONFIRM_RESTORE !== 'true') { console.error('Restore is destructive. Set CONFIRM_RESTORE=true to continue.'); process.exit(1); }
const child = spawn('pg_restore', ['--clean', '--if-exists', '--no-owner', '--dbname', process.env.DATABASE_URL, input], { stdio: 'inherit' });
child.on('error', error => { console.error(`pg_restore failed: ${error.message}`); process.exit(1); });
child.on('exit', code => { if (code === 0) console.log(`Backup restored: ${input}`); process.exit(code ?? 1); });
