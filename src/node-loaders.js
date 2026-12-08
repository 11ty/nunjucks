import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Loader } from './loader.js';
import { PrecompiledLoader } from './precompiled-loader.js';

const nodeRequire = createRequire(import.meta.url);

// Resolves relative template names as file paths, matching the behavior before the ESM conversion.
class NodeLoader extends Loader {
  resolve(from, to) {
    return path.resolve(path.dirname(from), to);
  }
}

class FileSystemLoader extends NodeLoader {
  constructor(searchPaths, opts) {
    super();
    if (typeof opts === 'boolean') {
      console.log(
        '[nunjucks] Warning: you passed a boolean as the second ' +
        'argument to FileSystemLoader, but it now takes an options ' +
        'object. See http://mozilla.github.io/nunjucks/api.html#filesystemloader'
      );
    }

    opts = opts || {};
    this.pathsToNames = {};
    this.noCache = !!opts.noCache;

    if (searchPaths) {
      searchPaths = Array.isArray(searchPaths) ? searchPaths : [searchPaths];
      // For windows, convert to forward slashes
      this.searchPaths = searchPaths.map(path.normalize);
    } else {
      this.searchPaths = ['.'];
    }

    if (opts.watch) {
      throw new Error('watch option is no longer supported, optional chokidar dependency was removed.');
    }
  }

  getSource(name) {
    var fullpath = null;
    var paths = this.searchPaths;

    for (let i = 0; i < paths.length; i++) {
      const basePath = path.resolve(paths[i]);
      const p = path.resolve(paths[i], name);
      // A string prefix check would also match sibling directories like `_includes-secret`.
      const rel = path.relative(basePath, p);

      if (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel) && fs.existsSync(p)) {
        fullpath = p;
        break;
      }
    }

    if (!fullpath) {
      return null;
    }

    this.pathsToNames[fullpath] = name;

    const source = {
      src: fs.readFileSync(fullpath, 'utf-8'),
      path: fullpath,
      noCache: this.noCache
    };
    this.emit('load', name, source);
    return source;
  }
}

class NodeResolveLoader extends NodeLoader {
  constructor(opts) {
    super();
    opts = opts || {};
    this.pathsToNames = {};
    this.noCache = !!opts.noCache;

    if (opts.watch) {
      throw new Error('watch option is no longer supported internally, optional chokidar dependency was removed.');
    }
  }

  getSource(name) {
    // Don't allow file-system traversal
    if ((/^\.?\.?(\/|\\)/).test(name)) {
      return null;
    }
    if ((/^[A-Z]:/).test(name)) {
      return null;
    }

    let fullpath;

    try {
      fullpath = nodeRequire.resolve(name);
    } catch (e) {
      return null;
    }

    this.pathsToNames[fullpath] = name;

    const source = {
      src: fs.readFileSync(fullpath, 'utf-8'),
      path: fullpath,
      noCache: this.noCache,
    };

    this.emit('load', name, source);
    return source;
  }
}

export {
  NodeLoader,
  FileSystemLoader,
  PrecompiledLoader,
  NodeResolveLoader,
};
