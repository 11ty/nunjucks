// Type-checked by `npm run test:types`; never executed.
import nunjucks, { Environment, FileSystemLoader, renderString, type Context, type SafeString, type TemplateError } from '../index.js';

const env = new Environment(new FileSystemLoader(['views']), { autoescape: true, tags: { variableStart: '${' } });
env.addFilter('up', function(this: Context, v: string) { return v.toUpperCase(); })
  .addFilter('later', (v: string, cb: (err: Error | null, r?: string) => void) => cb(null, v), true)
  .addFilter('promised', async (v: string) => v)
  .addGlobal('x', 1)
  .addExtension('t', { tags: ['t'], parse: () => null, run: () => 'ok' });

const rendered: Promise<string> = env.render('page.njk', { a: 1 });
env.render('page.njk', {}, (err, res) => res?.trim());
const fromString: Promise<string> = env.renderString('{{ a }}', {}, { path: 'x.njk' });
const tmpl = env.getTemplate('page.njk', true);
const fromTemplate: Promise<string> = tmpl.render({});
const fromApi: Promise<string> = renderString('x');
const safe: SafeString = nunjucks.runtime.markSafe('<b>');
const compiled = new nunjucks.Template('x', env, 'x.njk');
const custom = new Environment({ getSource: (name: string) => ({ src: name, path: name, noCache: true }) });
const asyncLoader = new Environment({ async: true, getSource: (name: string, cb) => cb(null, null) });
nunjucks.configure('views', { noCache: true });
const precompiled: string = nunjucks.precompileString('x', { name: 'x.njk' });
fromTemplate.catch((err: TemplateError) => err.frames.map((f) => f.path));

// @ts-expect-error render returns a Promise, not a string
const notString: string = env.render('x');
