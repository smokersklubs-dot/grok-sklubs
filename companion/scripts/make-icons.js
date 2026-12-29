'use strict';
/** Rebuild the approved mascot icons for all platforms (Python 3 + Pillow). */
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const result = spawnSync(process.env.PYTHON || 'python3', [path.resolve(__dirname, '../../scripts/ollobu-icons.py')], {stdio:'inherit'});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
