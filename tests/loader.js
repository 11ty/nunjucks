import nunjucks from '../index.js';
import { WebLoader } from '../src/web-loaders.js';
import { templatesPath, isBrowser } from './util.js';

const {Environment, FileSystemLoader, NodeResolveLoader} = nunjucks;

describe('loader', function() {
  it('should allow a simple loader to be created', async function() {
    // From Docs: http://mozilla.github.io/nunjucks/api.html#writing-a-loader
    // We should be able to create a loader that only exposes getSource
    var env, parent;

    function MyLoader() {
      // configuration
    }

    MyLoader.prototype.getSource = function() {
      return {
        src: 'Hello World',
        path: '/tmp/somewhere'
      };
    };

    env = new Environment(new MyLoader(templatesPath));
    parent = env.getTemplate('fake.njk');
    expect(await parent.render()).toBe('Hello World');
  });

  it('should catch loader error', async function() {
    // From Docs: http://mozilla.github.io/nunjucks/api.html#writing-a-loader
    // We should be able to create a loader that only exposes getSource
    var env;

    function MyLoader() {
      // configuration
      this.async = true;
    }

    MyLoader.prototype.getSource = function(s, cb) {
      setTimeout(function() {
        cb(new Error('test'));
      }, 1);
    };

    env = new Environment(new MyLoader(templatesPath));
    const [err, parent] = await new Promise((resolve) => {
      env.getTemplate('fake.njk', (...args) => resolve(args));
    });
    expect(err).toBeInstanceOf(Error);
    expect(parent).toBe(undefined);
  });

  describe('WebLoader', function() {
    it('should have default opts for WebLoader', function() {
      var webLoader = new WebLoader(templatesPath);
      expect(webLoader).toBeInstanceOf(WebLoader);
      expect(webLoader.useCache).toBe(false);
      expect(webLoader.async).toBe(false);
    });

    it.skipIf(!isBrowser)('should emit a "load" event', function() {
      var loader = new WebLoader(templatesPath);
      var loaded;
      loader.on('load', function(name) {
        loaded = name;
      });
      loader.getSource('simple-base.njk');
      expect(loaded).toBe('simple-base.njk');
    });
  });

  if (typeof FileSystemLoader !== 'undefined') {
    describe('FileSystemLoader', function() {
      it('should have default opts', function() {
        var loader = new FileSystemLoader(templatesPath);
        expect(loader).toBeInstanceOf(FileSystemLoader);
        expect(loader.noCache).toBe(false);
      });

      it('should emit a "load" event', function() {
        var loader = new FileSystemLoader(templatesPath);
        var loaded;
        loader.on('load', function(name) {
          loaded = name;
        });
        loader.getSource('simple-base.njk');
        expect(loaded).toBe('simple-base.njk');
      });

      it('should not load templates outside the search path', function() {
        var loader = new FileSystemLoader(templatesPath);
        expect(loader.getSource('../templates-sibling/leak.njk')).toBe(null);
        expect(loader.getSource('../loader.js')).toBe(null);
        expect(loader.getSource(process.cwd() + '/tests/templates-sibling/leak.njk')).toBe(null);
        expect(new FileSystemLoader('tests/templates-sibling').getSource('leak.njk').src).toBe('SIBLING\n');
      });

      it('should load templates in nested directories and from a root search path', function() {
        var loader = new FileSystemLoader(templatesPath);
        expect(loader.getSource('relative/../simple-base.njk')).not.toBe(null);
        expect(new FileSystemLoader('/').getSource(process.cwd() + '/tests/templates/simple-base.njk')).not.toBe(null);
      });
    });
  }

  if (typeof NodeResolveLoader !== 'undefined') {
    describe('NodeResolveLoader', function() {
      it('should have default opts', function() {
        var loader = new NodeResolveLoader();
        expect(loader).toBeInstanceOf(NodeResolveLoader);
        expect(loader.noCache).toBe(false);
      });

      it('should emit a "load" event', function() {
        var loader = new NodeResolveLoader();
        var loaded;
        loader.on('load', function(name) {
          loaded = name;
        });
        loader.getSource('dummy-pkg/simple-template.html');
        expect(loaded).toBe('dummy-pkg/simple-template.html');
      });

      it('should render templates', async function() {
        var env = new Environment(new NodeResolveLoader());
        var tmpl = env.getTemplate('dummy-pkg/simple-template.html');
        expect(await tmpl.render({foo: 'foo'})).toBe('foo');
      });

      it('should not allow directory traversal', function() {
        var loader = new NodeResolveLoader();
        var dummyPkgPath = require.resolve('dummy-pkg/simple-template.html');
        expect(loader.getSource(dummyPkgPath)).toBe(null);
      });

      it('should return null if no match', function() {
        var loader = new NodeResolveLoader();
        var tmplName = 'dummy-pkg/does-not-exist.html';
        expect(loader.getSource(tmplName)).toBe(null);
      });
    });
  }
});
