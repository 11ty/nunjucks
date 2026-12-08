import * as lib from './lib.js';
import { Environment, Template, runtime } from './environment.js';
import * as compiler from './compiler.js';
import * as parser from './parser.js';
import * as lexer from './lexer.js';
import * as nodes from './nodes.js';
import { installCompat } from './jinja-compat.js';

// Builds the public API from the loaders (and Node-only extras) of one entry point.
export function createApi(loaders, extras = {}) {
  // A single instance of an environment, since this is so commonly used
  let e;

  function configure(templatesPath, opts) {
    opts = opts || {};
    if (lib.isObject(templatesPath)) {
      opts = templatesPath;
      templatesPath = null;
    }

    let TemplateLoader;
    if (loaders.FileSystemLoader) {
      TemplateLoader = new loaders.FileSystemLoader(templatesPath, {
        watch: opts.watch,
        noCache: opts.noCache
      });
    } else if (loaders.WebLoader) {
      TemplateLoader = new loaders.WebLoader(templatesPath, {
        useCache: opts.web && opts.web.useCache,
        async: opts.web && opts.web.async
      });
    }

    e = new Environment(TemplateLoader, opts);

    if (opts && opts.express) {
      e.express(opts.express);
    }

    return e;
  }

  const api = {
    Environment: Environment,
    Template: Template,
    Loader: loaders.Loader,
    FileSystemLoader: loaders.FileSystemLoader,
    NodeResolveLoader: loaders.NodeResolveLoader,
    PrecompiledLoader: loaders.PrecompiledLoader,
    WebLoader: loaders.WebLoader,
    compiler: compiler,
    parser: parser,
    lexer: lexer,
    runtime: runtime,
    lib: lib,
    nodes: nodes,
    // Bound so a named import works too; jinja-compat reads the modules it patches from `this`.
    installJinjaCompat: () => installCompat.call(api),
    configure: configure,
    reset() {
      e = undefined;
    },
    compile(src, env, path, eagerCompile) {
      if (!e) {
        configure();
      }
      return new Template(src, env, path, eagerCompile);
    },
    render(name, ctx, cb) {
      if (!e) {
        configure();
      }

      return e.render(name, ctx, cb);
    },
    renderString(src, ctx, cb) {
      if (!e) {
        configure();
      }

      return e.renderString(src, ctx, cb);
    },
    precompile: extras.precompile,
    precompileString: extras.precompileString,
  };

  return api;
}
