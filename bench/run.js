import fs from 'node:fs';
import nunjucks from '../index.js';

const src = fs.readFileSync(new URL('./case.html', import.meta.url), 'utf-8');
const runs = 2000;

const ctx = {
    items: [
        {
            current: true,
            name: 'James'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        },
        {
            name: 'Foo',
            url: 'http://example.com'
        }
    ]
};

async function time(name, render) {
  const start = performance.now();
  for (let i = 0; i < runs; i++) {
    await render();
  }
  console.log(`${name}: ${((performance.now() - start) / runs).toFixed(3)}ms per render`);
}

const env = new nunjucks.Environment(null);
const tmpl = new nunjucks.Template(src, env, null, true);
await time('@11ty/nunjucks', () => tmpl.render(ctx));

// Compares with upstream `nunjucks` when it is installed.
try {
  const { default: oldNunjucks } = await import('nunjucks');
  const oldTmpl = new oldNunjucks.Template(src, new oldNunjucks.Environment(null), null, true);
  await time('nunjucks', () => oldTmpl.render(ctx));
} catch {
  console.log('Install `nunjucks` to compare with upstream.');
}
