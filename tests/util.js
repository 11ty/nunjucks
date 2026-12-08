import nunjucks from '../index.js';

const {Environment, Template} = nunjucks;

export const isBrowser = typeof window !== 'undefined';
export const Loader = isBrowser ? nunjucks.WebLoader : nunjucks.FileSystemLoader;
export const templatesPath = isBrowser ? '/test-templates' : 'tests/templates';

// Assertions from equal() and render callbacks; afterEach awaits them, so a test can start several renders without awaiting each one.
let pending = [];

beforeEach(function() {
  pending = [];
});

afterEach(async function() {
  const ps = pending;
  pending = [];
  await Promise.all(ps);
});

export function equal(str, ctx, opts, str2, env) {
  if (typeof ctx === 'string') {
    env = opts;
    str2 = ctx;
    ctx = null;
    opts = {};
  }
  if (typeof opts === 'string') {
    env = str2;
    str2 = opts;
    opts = {};
  }
  opts = opts || {};
  const p = Promise.resolve(render(str, ctx, opts, env)).then((res) => {
    expect(res).toBe(str2);
  });
  pending.push(p);
  return p;
}

export function jinjaEqual(str, ctx, str2, env) {
  const jinjaUninstall = nunjucks.installJinjaCompat();
  // Swap the pending entry for one that uninstalls jinja compat after it settles, so it doesn't leak into the next test.
  const inner = equal(str, ctx, str2, env);
  pending.pop();
  const p = inner.finally(() => jinjaUninstall());
  pending.push(p);
  return p;
}

export function normEOL(str) {
  if (!str) {
    return str;
  }
  return str.replace(/\r\n|\r/g, '\n');
}

export function render(str, ctx, opts, env, cb) {
  if (typeof ctx === 'function') {
    cb = ctx;
    ctx = null;
    opts = null;
    env = null;
  } else if (typeof opts === 'function') {
    cb = opts;
    opts = null;
    env = null;
  } else if (typeof env === 'function') {
    cb = env;
    env = null;
  }

  opts = opts || {};
  opts.dev = true;

  const e = env || new Environment(new Loader(templatesPath), opts);

  for (const [name, filter] of Object.entries(opts.filters || {})) {
    e.addFilter(name, filter);
  }
  for (const [name, filter] of Object.entries(opts.asyncFilters || {})) {
    e.addFilter(name, filter, true);
  }
  for (const [name, extension] of Object.entries(opts.extensions || {})) {
    e.addExtension(name, extension);
  }

  const t = new Template(str, e);

  if (!cb) {
    return t.render(ctx || {});
  }

  const p = new Promise((resolve, reject) => {
    t.render(ctx || {}, function(err, res) {
      if (err && !opts.noThrow) {
        reject(err);
        return;
      }
      try {
        cb(err, normEOL(res));
        resolve();
      } catch (error) {
        reject(error);
      }
    });
  });
  pending.push(p);
  return undefined;
}
