import * as lib from './lib.js';
import * as compiler from './compiler.js';
import * as filters from './filters.js';
import { PrecompiledLoader } from './precompiled-loader.js';
import * as tests from './tests.js';
import { globals } from './globals.js';
import { EmitterObj, legacyExtend } from './object.js';
import * as runtimeExports from './runtime.js';

// A mutable copy, because jinja-compat patches the lookups that compiled templates read from it.
const globalRuntime = {...runtimeExports};
const {Frame} = globalRuntime;

// Set by the entry point (index.js or browser.js), so this module has no Node-only imports.
const platform = {
  createDefaultLoader: null,
  express: null,
};

/**
 * A no-op template, for use with {% include ignore missing %}
 */
const noopTmplSrc = {
  type: 'code',
  obj: {
    async root(env, context, frame, runtime) {
      return '';
    }
  }
};

class Environment extends EmitterObj {
  init(loaders, opts) {
    // The dev flag determines the trace that'll be shown on errors.
    // If set to true, returns the full trace from the error point,
    // otherwise will return trace starting from Template.render
    // (the full trace from within nunjucks may confuse developers using
    //  the library)
    // defaults to false
    opts = this.opts = opts || {};
    this.opts.dev = !!opts.dev;

    // The autoescape flag sets global autoescaping. If true,
    // every string variable will be escaped by default.
    // If false, strings can be manually escaped using the `escape` filter.
    // defaults to true
    this.opts.autoescape = opts.autoescape != null ? opts.autoescape : true;

    // If true, this will make the system throw errors if trying
    // to output a null or undefined value
    this.opts.throwOnUndefined = !!opts.throwOnUndefined;
    this.opts.trimBlocks = !!opts.trimBlocks;
    this.opts.lstripBlocks = !!opts.lstripBlocks;

    this.loaders = [];

    if (!loaders) {
      if (platform.createDefaultLoader) {
        this.loaders = [platform.createDefaultLoader()];
      }
    } else {
      this.loaders = Array.isArray(loaders) ? loaders : [loaders];
    }

    // It's easy to use precompiled templates: just include them
    // before you configure nunjucks and this will automatically
    // pick it up and use it
    if (typeof window !== 'undefined' && window.nunjucksPrecompiled) {
      this.loaders.unshift(
        new PrecompiledLoader(window.nunjucksPrecompiled)
      );
    }

    this._initLoaders();

    this.globals = globals();
    this.filters = {};
    this.tests = {};
    this.asyncFilters = [];
    this.extensions = {};
    this.extensionsList = [];

    Object.entries(filters).forEach(([name, filter]) => this.addFilter(name, filter));
    Object.entries(tests).forEach(([name, test]) => this.addTest(name, test));
  }

  _initLoaders() {
    this.loaders.forEach((loader) => {
      // Caching and cache busting
      loader.cache = {};
      if (typeof loader.on === 'function') {
        loader.on('update', (name, fullname) => {
          loader.cache[name] = null;
          this.emit('update', name, fullname, loader);
        });
        loader.on('load', (name, source) => {
          this.emit('load', name, source, loader);
        });
      }
    });
  }

  invalidateCache() {
    this.loaders.forEach((loader) => {
      loader.cache = {};
    });
  }

  addExtension(name, extension) {
    extension.__name = name;
    this.extensions[name] = extension;
    this.extensionsList.push(extension);
    return this;
  }

  removeExtension(name) {
    var extension = this.getExtension(name);
    if (!extension) {
      return;
    }

    this.extensionsList = this.extensionsList.filter((ext) => ext !== extension);
    delete this.extensions[name];
  }

  getExtension(name) {
    return this.extensions[name];
  }

  hasExtension(name) {
    return !!this.extensions[name];
  }

  addGlobal(name, value) {
    this.globals[name] = value;
    return this;
  }

  getGlobal(name) {
    if (typeof this.globals[name] === 'undefined') {
      throw new Error('global not found: ' + name);
    }
    return this.globals[name];
  }

  addFilter(name, func, async) {
    var wrapped = func;

    if (async) {
      this.asyncFilters.push(name);
      // Wrap callback-style async filters so they return a Promise. Compiled
      // templates then `await` every filter uniformly — sync or async — with
      // no special-casing in the compiler.
      wrapped = function asyncFilterWrapper(...args) {
        return new Promise((resolve, reject) => {
          func.apply(this, args.concat([(err, res) => {
            if (err) {
              reject(err);
            } else {
              resolve(res);
            }
          }]));
        });
      };
    }
    this.filters[name] = wrapped;
    return this;
  }

  getFilter(name) {
    if (!lib.hasOwnProp(this.filters, name) || !this.filters[name]) {
      throw new Error('filter not found: ' + name);
    }
    return this.filters[name];
  }

  addTest(name, func) {
    this.tests[name] = func;
    return this;
  }

  getTest(name) {
    if (!lib.hasOwnProp(this.tests, name) || !this.tests[name]) {
      throw new Error('test not found: ' + name);
    }
    return this.tests[name];
  }

  resolveTemplate(loader, parentName, filename) {
    var isRelative = (loader.isRelative && parentName) ? loader.isRelative(filename) : false;
    return (isRelative && loader.resolve) ? loader.resolve(parentName, filename) : filename;
  }

  getTemplate(name, eagerCompile, parentName, ignoreMissing, cb) {
    var that = this;
    var tmpl = null;
    if (name && name.raw) {
      // this fixes autoescape for templates referenced in symbols
      name = name.raw;
    }

    if (typeof parentName === 'function') {
      cb = parentName;
      parentName = null;
      eagerCompile = eagerCompile || false;
    }

    if (typeof eagerCompile === 'function') {
      cb = eagerCompile;
      eagerCompile = false;
    }

    if (name instanceof Template) {
      tmpl = name;
    } else if (typeof name !== 'string') {
      throw new Error('template names must be a string: ' + name);
    } else {
      for (let i = 0; i < this.loaders.length; i++) {
        const loader = this.loaders[i];
        tmpl = loader.cache[this.resolveTemplate(loader, parentName, name)];
        if (tmpl) {
          break;
        }
      }
    }

    if (tmpl) {
      if (eagerCompile) {
        tmpl.compile();
      }

      if (cb) {
        cb(null, tmpl);
        return undefined;
      } else {
        return tmpl;
      }
    }
    let syncResult;

    const createTemplate = (err, info) => {
      if (!info && !err && !ignoreMissing) {
        err = new Error('template not found: ' + name);
      }

      if (err) {
        if (cb) {
          cb(err);
          return;
        } else {
          throw err;
        }
      }
      let newTmpl;
      if (!info) {
        newTmpl = new Template(noopTmplSrc, this, '', eagerCompile);
      } else {
        newTmpl = new Template(info.src, this, info.path, eagerCompile);
        if (!info.noCache) {
          info.loader.cache[name] = newTmpl;
        }
      }
      if (cb) {
        cb(null, newTmpl);
      } else {
        syncResult = newTmpl;
      }
    };

    lib.asyncIter(this.loaders, (loader, i, next, done) => {
      function handle(err, src) {
        if (err) {
          done(err);
        } else if (src) {
          src.loader = loader;
          done(null, src);
        } else {
          next();
        }
      }

      // Resolve name relative to parentName
      name = that.resolveTemplate(loader, parentName, name);

      if (loader.async) {
        loader.getSource(name, handle);
      } else {
        handle(null, loader.getSource(name));
      }
    }, createTemplate);

    return syncResult;
  }

  express(app) {
    if (!platform.express) {
      throw new Error('env.express() is only available in Node.js');
    }
    return platform.express(this, app);
  }

  render(name, ctx, cb) {
    if (typeof ctx === 'function') {
      cb = ctx;
      ctx = null;
    }

    const promise = new Promise((resolve, reject) => {
      this.getTemplate(name, (err, tmpl) => (err ? reject(err) : resolve(tmpl)));
    }).then((tmpl) => tmpl.render(ctx));

    if (cb) {
      promise.then((res) => cb(null, res), (err) => cb(err));
      return undefined;
    }
    return promise;
  }

  renderString(src, ctx, opts, cb) {
    if (typeof opts === 'function') {
      cb = opts;
      opts = {};
    }
    opts = opts || {};

    const tmpl = new Template(src, this, opts.path);
    return tmpl.render(ctx, cb);
  }
}

class Context {
  constructor(ctx, blocks, env) {
    // Has to be tied to an environment so we can tap into its globals.
    this.env = env || new Environment();

    // Copied on first write, so renders and includes of large data objects don't pay for a copy up front.
    this.ctx = ctx;
    this.ownsCtx = false;

    this.blocks = {};
    this.exported = [];

    Object.keys(blocks).forEach(name => {
      this.addBlock(name, blocks[name]);
    });
  }

  lookup(name) {
    // Own properties only, so `valueOf`, `constructor` etc. don't resolve through Object.prototype.
    if (lib.hasOwnProp(this.ctx, name)) {
      return this.ctx[name];
    }
    if (lib.hasOwnProp(this.env.globals, name)) {
      return this.env.globals[name];
    }
    return undefined;
  }

  setVariable(name, val) {
    // `{% set __proto__ = … %}` would otherwise swap the context's prototype.
    if (lib.isUnsafeKey(name)) {
      return;
    }
    if (!this.ownsCtx) {
      // Spread defines properties, so a `__proto__` key from `JSON.parse` stays an own key instead of replacing the prototype.
      this.ctx = { ...this.ctx };
      this.ownsCtx = true;
    }
    this.ctx[name] = val;
  }

  getVariables() {
    return this.ctx;
  }

  addBlock(name, block) {
    this.blocks[name] = this.blocks[name] || [];
    this.blocks[name].push(block);
    return this;
  }

  getBlock(name) {
    if (!this.blocks[name]) {
      throw new Error('unknown block "' + name + '"');
    }

    return this.blocks[name][0];
  }

  getSuper(env, name, block, frame, runtime) {
    var idx = (this.blocks[name] || []).indexOf(block);
    var blk = this.blocks[name][idx + 1];
    var context = this;

    if (idx === -1 || !blk) {
      throw new Error('no super block available for "' + name + '"');
    }

    // Block render functions are async; return the promise to be awaited.
    return blk(env, context, frame, runtime);
  }

  addExport(name) {
    this.exported.push(name);
  }

  getExported() {
    var exported = {};
    this.exported.forEach((name) => {
      exported[name] = this.ctx[name];
    });
    return exported;
  }
}

class Template {
  static extend(name, props) {
    return legacyExtend(this, name, props);
  }

  constructor(src, env, path, eagerCompile) {
    this.env = env || new Environment();

    if (lib.isObject(src)) {
      switch (src.type) {
        case 'code':
          this.tmplProps = src.obj;
          break;
        case 'string':
          this.tmplStr = src.obj;
          break;
        default:
          throw new Error(
            `Unexpected template object type ${src.type}; expected 'code', or 'string'`);
      }
    } else if (lib.isString(src)) {
      this.tmplStr = src;
    } else {
      throw new Error('src must be a string or an object describing the source');
    }

    this.path = path;

    if (eagerCompile) {
      try {
        this._compile();
      } catch (err) {
        throw lib._prettifyError(this.path, this.env.opts.dev, err);
      }
    } else {
      this.compiled = false;
    }
  }

  // The compiled root render function is async (returns a Promise). render
  // therefore returns a Promise; a callback, if given, is bridged from it.
  // NOTE: the historical synchronous return value is gone — render() now
  // resolves asynchronously even for fully-synchronous templates.
  render(ctx, parentFrame, cb) {
    if (typeof ctx === 'function') {
      cb = ctx;
      ctx = {};
    } else if (typeof parentFrame === 'function') {
      cb = parentFrame;
      parentFrame = null;
    }

    const promise = this._render(ctx, parentFrame).catch((e) => {
      throw lib._prettifyError(this.path, this.env.opts.dev, e);
    });

    if (cb) {
      promise.then((res) => cb(null, res), (err) => cb(err));
      return undefined;
    }
    return promise;
  }

  // Renders without formatting errors, so `{% include %}` can add its own position as an outer frame.
  async _render(ctx, parentFrame) {
    try {
      this.compile();
    } catch (e) {
      throw globalRuntime.handleError(e, undefined, undefined, this.path);
    }
    const context = new Context(ctx || {}, this.blocks, this.env);
    const frame = parentFrame ? parentFrame.push(true) : new Frame();
    frame.topLevel = true;
    return this.rootRenderFunc(this.env, context, frame, globalRuntime);
  }

  getExported(ctx, parentFrame, cb) {
    if (typeof ctx === 'function') {
      cb = ctx;
      ctx = {};
    }

    if (typeof parentFrame === 'function') {
      cb = parentFrame;
      parentFrame = null;
    }

    const promise = (async () => {
      try {
        this.compile();
      } catch (e) {
        throw globalRuntime.handleError(e, undefined, undefined, this.path);
      }
      const frame = parentFrame ? parentFrame.push() : new Frame();
      frame.topLevel = true;

      // Run the rootRenderFunc to populate the context with exported vars
      const context = new Context(ctx || {}, this.blocks, this.env);
      await this.rootRenderFunc(this.env, context, frame, globalRuntime);
      return context.getExported();
    })();

    if (cb) {
      promise.then((res) => cb(null, res), (err) => cb(err));
      return undefined;
    }
    return promise;
  }

  compile() {
    if (!this.compiled) {
      this._compile();
    }
  }

  _compile() {
    var props;

    if (this.tmplProps) {
      props = this.tmplProps;
    } else {
      const source = compiler.compile(this.tmplStr,
        this.env.asyncFilters,
        this.env.extensionsList,
        this.path,
        this.env.opts);

      const func = new Function(source);
      props = func();
    }

    this.blocks = this._getBlocks(props);
    this.rootRenderFunc = props.root;
    this.compiled = true;
  }

  _getBlocks(props) {
    var blocks = {};

    Object.keys(props).forEach((k) => {
      if (k.slice(0, 2) === 'b_') {
        blocks[k.slice(2)] = props[k];
      }
    });

    return blocks;
  }
}

export {
  Environment,
  Template,
  platform,
  globalRuntime as runtime,
};
