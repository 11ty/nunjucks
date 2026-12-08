#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { precompileString } from '../../index.js';


var out = 'window.baseTmpl = ' +
precompileString(
  fs.readFileSync(path.join(import.meta.dirname, 'views/base.html'), 'utf-8'), {
    name: 'base.html',
    asFunction: true
  });

out += 'window.aboutTmpl = ' +
precompileString(
  fs.readFileSync(path.join(import.meta.dirname, 'views/about.html'), 'utf-8'), {
    name: 'about.html',
    asFunction: true
  });

fs.writeFileSync(path.join(import.meta.dirname, 'js/templates.js'), out, 'utf-8');
