import path from 'node:path';
import nunjucks from '../index.js';
import { normEOL, Loader, templatesPath, isBrowser } from './util.js';

const {Environment} = nunjucks;

describe('api', function() {
  // Build Awesome walks parsed templates with these base classes.
  it('should export the base node classes', function() {
    const root = nunjucks.parser.parse('{{ a.b + 1 }}');
    expect(root.findAll(nunjucks.nodes.Value).length).toBeGreaterThan(0);
    expect(root.findAll(nunjucks.nodes.BinOp).length).toBe(1);
    expect(nunjucks.nodes.FilterAsync).toBe(nunjucks.nodes.Filter);
  });

  it('should keep the upstream lib helpers', function() {
    const {lib} = nunjucks;
    expect(lib.keys(null)).toEqual([]);
    expect(lib._entries({ a: 1 })).toEqual([['a', 1]]);
    expect(lib._values({ a: 1 })).toEqual([1]);
    expect(lib._assign).toBe(lib.extend);
    expect(lib.extend({ a: 1 }, { b: 2 })).toEqual({ a: 1, b: 2 });
    expect(lib.isArray([])).toBe(true);
    expect(lib.isFunction(async () => {})).toBe(true);
    expect(lib.indexOf(null, 1)).toBe(-1);
    expect(lib.toArray('ab')).toEqual(['a', 'b']);
    expect(lib.without([1, 2, 3, 1], 1, 3)).toEqual([2]);
    expect(lib.map({ length: 2, 0: 'a', 1: 'b' }, (v, i) => v + i)).toEqual(['a0', 'b1']);

    const seen = [];
    lib.each([1, 2], (v) => seen.push(v));
    lib.asyncFor({ x: 1 }, (k, v, i, len, next) => {
      seen.push(k + v);
      next();
    }, () => seen.push('done'));
    expect(seen).toEqual([1, 2, 'x1', 'done']);
  });

  it('should support the upstream extend() API for nodes', function() {
    const {nodes} = nunjucks;
    const Shout = nodes.Node.extend('Shout', { fields: ['body'] });
    const node = new Shout(1, 2, new nodes.Symbol(1, 2, 'x'));
    expect(node.typename).toBe('Shout');
    expect(node.fields).toEqual(['body']);
    expect(node.findAll(nodes.Symbol).length).toBe(1);

    const MySymbol = nodes.Symbol.extend('MySymbol');
    expect(new MySymbol(0, 0, 'v').value).toBe('v');
  });

  it('should support the upstream extend() API for Template, Parser and Compiler', async function() {
    const Shouty = nunjucks.Template.extend('Shouty', {
      init(src, env, name) {
        this.parent(src, env, name);
        this.tagged = true;
      },
      render(ctx) {
        return this.parent(ctx).then((res) => res + '!');
      },
    });
    const tmpl = new Shouty('Hi {{ a }}', new Environment([]));
    expect(tmpl.tagged).toBe(true);
    expect(await tmpl.render({ a: 1 })).toBe('Hi 1!');

    expect(new (nunjucks.parser.Parser.extend({}))([])).toBeInstanceOf(nunjucks.parser.Parser);
    expect(new (nunjucks.compiler.Compiler.extend('C', {}))('x')).toBeInstanceOf(nunjucks.compiler.Compiler);
  });

  it('should always force compilation of parent template', async function() {
    var env = new Environment(new Loader(templatesPath));

    var child = env.getTemplate('base-inherit.njk');
    expect(await child.render()).toBe('Foo*Bar*BazFizzle');
  });

  it('should only call the callback once when conditional import fails', async function() {
    var env = new Environment(new Loader(templatesPath));
    var called = 0;
    env.render('broken-conditional-include.njk',
      function() {
        expect(++called).toBe(1);
      }
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });


  it.skipIf(isBrowser)('should handle correctly relative paths', async function() {
    var env;
    var child1;
    var child2;
    env = new Environment(new Loader(templatesPath));
    child1 = env.getTemplate('relative/test1.njk');
    child2 = env.getTemplate('relative/test2.njk');

    expect(await child1.render()).toBe('FooTest1BazFizzle');
    expect(await child2.render()).toBe('FooTest2BazFizzle');
  });

  it.skipIf(isBrowser)('should handle correctly cache for relative paths', async function() {
    var env;
    var test;
    env = new Environment(new Loader(templatesPath));
    test = env.getTemplate('relative/test-cache.njk');

    expect(normEOL(await test.render())).toBe('Test1\nTest2');
  });

  it.skipIf(isBrowser)('should handle correctly relative paths in renderString', async function() {
    var env;
    env = new Environment(new Loader(templatesPath));
    expect(await env.renderString('{% extends "./relative/test1.njk" %}{% block block1 %}Test3{% endblock %}', {}, {
      path: path.resolve(templatesPath, 'string.njk')
    })).toBe('FooTest3BazFizzle');
  });

  describe('error cause', function() {
    class CustomError extends Error {
      constructor(message) {
        super(message);
        this.name = 'CustomError';
      }
    }

    function createEnv(dev) {
      var env = new Environment(new Loader(templatesPath), { dev: dev });
      env.addFilter('boom', function() {
        throw new CustomError('sync boom');
      });
      env.addFilter('asyncBoom', function(val, cb) {
        setTimeout(function() {
          cb(new CustomError('async boom'));
        }, 0);
      }, true);
      return env;
    }

    async function catchError(env, src) {
      try {
        await env.renderString(src, {});
      } catch (e) {
        return e;
      }
      throw new Error('Expected render to throw');
    }

    [['filter', '{{ "x" | boom }}', 'sync boom'], ['async filter', '{{ "x" | asyncBoom }}', 'async boom']].forEach(function([label, src, message]) {
      it(`should keep the cause of an error thrown by a ${label} when dev is false`, async function() {
        var err = await catchError(createEnv(false), src);
        var devErr = await catchError(createEnv(true), src);

        expect(err.cause).toBeInstanceOf(CustomError);
        expect(err.cause.message).toBe(message);
        expect(err.name).toBe('Template render error');
        expect(err.message).toBe(devErr.message);
        expect(err.message).toContain(`CustomError: ${message}`);
      });

      it(`should keep the cause of an error thrown by a ${label} when dev is true`, async function() {
        var err = await catchError(createEnv(true), src);

        expect(err.name).toBe('Template render error');
        expect(err.cause).toBeInstanceOf(CustomError);
        expect(err.cause.message).toBe(message);
      });
    });

    it('should not add a cause when there is none', async function() {
      var err = await catchError(createEnv(false), '{% if %}');

      expect(err.name).toBe('Template render error');
      expect('cause' in err).toBe(false);
    });
  });

  it('should emit "load" event on Environment instance', async function() {
    var env = new Environment(new Loader(templatesPath));
    var loaded = new Promise((resolve) => {
      env.on('load', function(name) {
        resolve(name);
      });
    });
    env.render('item.njk', {});
    expect(await loaded).toBe('item.njk');
  });
});
