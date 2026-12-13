'use strict';
/* Captura cada pantalla con datos de ejemplo: node tools/preview.js [carpeta] (necesita Python + Playwright). */
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const out = path.resolve(process.argv[2] || 'docs/img');
execFileSync('python3', [path.join(__dirname, 'shots.py'), path.resolve(__dirname, '..'), out], { stdio: 'inherit' });
