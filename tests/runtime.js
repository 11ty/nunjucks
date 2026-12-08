import nunjucks from '../index.js';
import { render } from './util.js';

describe('runtime', function() {
  it('should report the failed function calls to symbols', function() {
    render('{{ foo("cvan") }}', {}, {
      noThrow: true
    }, function(err) {
      expect(String(err)).toMatch(/Unable to call `foo`, which is undefined/);
    });

  });

  it('should report the failed function calls to lookups', function() {
    render('{{ foo["bar"]("cvan") }}', {}, {
      noThrow: true
    }, function(err) {
      expect(String(err)).toMatch(/foo\["bar"\]/);
    });

  });

  it('should report the failed function calls to calls', function() {
    render('{{ foo.bar("second call") }}', {}, {
      noThrow: true
    }, function(err) {
      expect(String(err)).toMatch(/foo\["bar"\]/);
    });

  });

  it('should report full function name in error', function() {
    render('{{ foo.barThatIsLongerThanTen() }}', {}, {
      noThrow: true
    }, function(err) {
      expect(String(err)).toMatch(/foo\["barThatIsLongerThanTen"\]/);
    });

  });

  it('should report the failed function calls w/multiple args', function() {
    render('{{ foo.bar("multiple", "args") }}', {}, {
      noThrow: true
    }, function(err) {
      expect(String(err)).toMatch(/foo\["bar"\]/);
    });

    render('{{ foo["bar"]["zip"]("multiple", "args") }}',
      {},
      {
        noThrow: true
      },
      function(err) {
        expect(String(err)).toMatch(/foo\["bar"\]\["zip"\]/);
      });

  });

  it('should allow for undefined macro arguments in the last position', function() {
    render('{% macro foo(bar, baz) %}' +
      '{{ bar }} {{ baz }}{% endmacro %}' +
      '{{ foo("hello", nosuchvar) }}',
    {},
    {
      noThrow: true
    },
    function(err, res) {
      expect(err).toBe(null);
      expect(typeof res).toBe('string');
    });

  });

  it('should allow for objects without a prototype macro arguments in the last position', function() {
    var noProto = Object.create(null);
    noProto.qux = 'world';

    render('{% macro foo(bar, baz) %}' +
    '{{ bar }} {{ baz.qux }}{% endmacro %}' +
    '{{ foo("hello", noProto) }}',
    {
      noProto: noProto
    },
    {
      noThrow: true
    },
    function(err, res) {
      expect(err).toBe(null);
      expect(res).toBe('hello world');
    });

  });

  it('should not read variables property from Object.prototype', function() {
    var payload = 'function(){ return 1+2; }()';
    var data = {};
    Object.getPrototypeOf(data).payload = payload;

    render('{{ payload }}', data, {
      noThrow: true
    }, function(err, res) {
      expect(err).toBe(null);
      expect(res).toBe('');
    });
    delete Object.getPrototypeOf(data).payload;

  });

  it('should not escape a SafeString from another copy of nunjucks', function() {
    function OtherSafeString(val) {
      this.val = val;
      this.length = val.length;
    }
    OtherSafeString.prototype = Object.create(String.prototype, {
      length: {writable: true, configurable: true, value: 0}
    });
    OtherSafeString.prototype.toString = OtherSafeString.prototype.valueOf = function() {
      return this.val;
    };

    render('{{ foo }}|{{ foo | replace("hi", "yo") }}|{{ foo is escaped }}|{{ bar }}', {
      foo: new OtherSafeString('<b>hi</b>'),
      // eslint-disable-next-line no-new-wrappers
      bar: new String('<i>')
    }, {
      autoescape: true
    }, function(err, res) {
      expect(err).toBe(null);
      expect(res).toBe('<b>hi</b>|<b>yo</b>|true|&lt;i&gt;');
    });

  });

  describe('prototype and constructor access', function() {
    var P = '"return (globalThis.__njkPwned = true, \'PWNED\')"';

    async function expectNoEscape(tpl, ctx, opts) {
      delete globalThis.__njkPwned;
      const res = await render(tpl, ctx || {}, opts || {}).catch((err) => String(err));
      expect(globalThis.__njkPwned).toBe(undefined);
      expect(res).not.toContain('PWNED');
      return res;
    }

    async function renderOrError(tpl, ctx, opts) {
      return render(tpl, ctx || {}, opts || {}).catch((err) => 'ERROR: ' + err.message);
    }

    [
      '{{ range.constructor(' + P + ')() }}',
      '{{ cycler.constructor(' + P + ')() }}',
      '{{ joiner.constructor(' + P + ')() }}',
      '{{ "".constructor.constructor(' + P + ')() }}',
      '{{ (1).constructor.constructor(' + P + ')() }}',
      '{{ [].constructor.constructor(' + P + ')() }}',
      '{% set o = {} %}{{ o.constructor.constructor(' + P + ')() }}',
      '{{ foo["constructor"]["constructor"](' + P + ')() }}',
      '{{ range["const" ~ "ructor"](' + P + ')() }}',
      '{% set k = "constructor" %}{{ range[k](' + P + ')() }}',
      '{% set k = "constructor" | safe %}{{ range[k](' + P + ')() }}',
      '{{ range[["constructor"]](' + P + ')() }}',
      '{{ range[key](' + P + ')() }}',
      '{{ foo.__proto__.constructor.constructor(' + P + ')() }}',
      '{{ foo["__proto__"]["constructor"]["constructor"](' + P + ')() }}',
      '{{ range.prototype.constructor.constructor(' + P + ')() }}',
      '{% set c = range.constructor %}{{ c(' + P + ')() }}',
      '{% set c = range.constructor(' + P + ') %}{{ c() }}',
      '{% macro m() %}{% endmacro %}{{ m.constructor(' + P + ')() }}',
      '{{ asyncFn.constructor(' + P + ')() }}',
      '{{ constructor.constructor(' + P + ')() }}',
      '{% set __proto__ = range %}{{ constructor(' + P + ')() }}',
      '{{ (foo | asyncIdentity).constructor.constructor(' + P + ')() }}',
      '{{ (range | asyncIdentity).constructor(' + P + ')() }}',
      '{% set f = range | asyncIdentity %}{{ f.constructor(' + P + ')() }}',
    ].forEach(function(tpl) {
      it('should not reach the Function constructor: ' + tpl, async function() {
        await expectNoEscape(tpl, {
          foo: {},
          key: 'constructor',
          asyncFn: async function() {},
        }, {
          asyncFilters: {
            asyncIdentity: (val, cb) => setTimeout(() => cb(null, val), 1),
          },
        });
      });
    });

    it('should not reach the Function constructor with jinja compat', async function() {
      var uninstall = nunjucks.installJinjaCompat();
      try {
        await expectNoEscape('{{ range.constructor(' + P + ')() }}');
        await expectNoEscape('{{ foo[1:2].constructor.constructor(' + P + ')() }}', {foo: [1, 2]});
        await expectNoEscape('{{ foo.items().constructor.constructor(' + P + ')() }}', {foo: {a: 1}});
      } finally {
        uninstall();
      }
    });

    [
      'constructor',
      '__proto__',
      'prototype',
      '__defineGetter__',
      '__defineSetter__',
      '__lookupGetter__',
      '__lookupSetter__',
    ].forEach(function(name) {
      it('should render nothing for ' + name + ' on any value', async function() {
        var tpl = [
          '{{ range.' + name + ' }}',
          '{{ cycler.' + name + ' }}',
          '{{ joiner.' + name + ' }}',
          '{{ "".' + name + ' }}',
          '{{ (1).' + name + ' }}',
          '{{ [].' + name + ' }}',
          '{{ foo.' + name + ' }}',
          '{{ foo["' + name + '"] }}',
          '{{ foo[key] }}',
          '{{ ' + name + ' }}',
        ].join('|');
        expect(await renderOrError(tpl, {foo: {}, key: name})).toBe('|||||||||');
      });
    });

    it('should not let __defineGetter__ redefine data', async function() {
      expect(await renderOrError(
        '{{ foo.__defineGetter__("bar", range) }}{{ foo.bar }}',
        {foo: {bar: 'ok'}}
      )).toMatch(/^ERROR: [\s\S]*Unable to call/);
    });

    it('should not expose inherited Object.prototype names as top-level variables', async function() {
      expect(await renderOrError('{{ valueOf }}|{{ hasOwnProperty }}|{{ toString }}|{{ isPrototypeOf }}'))
        .toBe('|||');
      expect(await renderOrError('{{ valueOf().env }}')).toMatch(/^ERROR: [\s\S]*Unable to call `valueOf`/);
    });

    it('should not let a JSON `__proto__` key replace the context prototype', async function() {
      var ctx = JSON.parse('{"__proto__": {"isAdmin": true}, "username": "bob"}');
      var env = new nunjucks.Environment();
      env.addGlobal('check', function() {
        return [Object.getPrototypeOf(this.ctx) === Object.prototype, this.ctx.isAdmin, this.getVariables().isAdmin].join(',');
      });
      expect(await env.renderString('{% if isAdmin %}ADMIN{% endif %}{{ username }} {{ check() }}', ctx))
        .toBe('bob true,,');
    });

    it('should not resolve filters or tests through Object.prototype', async function() {
      expect(await renderOrError('{{ (1 | valueOf).env }}')).toMatch(/^ERROR: [\s\S]*filter not found: valueOf/);
      expect(await renderOrError('{{ 1 | constructor }}')).toMatch(/^ERROR: [\s\S]*filter not found: constructor/);
      expect(await renderOrError('{{ 1 is constructor }}')).toMatch(/^ERROR: [\s\S]*test not found: constructor/);
    });

    it('should not let a dict literal set its own prototype', async function() {
      expect(await renderOrError('{% set o = {"__proto__": {"a": "leak"} } %}{{ o.a }}')).toBe('');
      expect(await renderOrError('{% set o = {__proto__: {"a": "leak"} } %}{{ o.a }}')).toBe('');
    });

    it('should not read constructor through attribute filters', async function() {
      var ctx = {items: [{a: 1}, {a: 2}]};
      expect(await renderOrError('{{ items | join(",", "constructor") }}', ctx)).toBe(',');
      expect(await renderOrError('{{ items | sum("constructor") }}', ctx)).not.toContain('function');
      expect(await renderOrError('{{ items | selectattr("constructor") | length }}', ctx)).toBe('0');
      expect(await renderOrError('{{ items | rejectattr("constructor") | length }}', ctx)).toBe('2');
      expect(await renderOrError('{% for k, v in items | groupby("constructor") %}{{ k }}{% endfor %}', ctx))
        .toBe('undefined');
      expect(await renderOrError('{% for k, v in items | groupby("__proto__.constructor") %}{{ k }}{% endfor %}', ctx))
        .toBe('undefined');
      expect(await renderOrError('{{ (items | sort(attribute="constructor") | first).a }}', ctx)).toBe('1');
      expect(await renderOrError('{{ items | map("constructor") | length }}', ctx))
        .toMatch(/^ERROR: [\s\S]*filter not found: map/);
    });

    it('should keep legitimate property and method access working', async function() {
      expect(await renderOrError(
        '{{ "a,b".split(",") | join("|") }}|{{ items.length }}|{{ str.toUpperCase() }}|' +
        '{{ "abc".length }}|{{ items.indexOf(2) }}|{{ items.slice(1) | join }}|{{ obj.method() }}|' +
        '{{ inst.getter }}|{{ inst.protoMethod() }}|{{ cycler(1, 2).next() }}|{{ range.length }}|{{ fn.name }}|' +
        '{{ fn.custom }}|{{ obj.toString() }}',
        {
          items: [1, 2, 3],
          str: 'hi',
          obj: {method() {
            return 'm';
          }},
          inst: new (class {
            get getter() {
              return 'g';
            }
            protoMethod() {
              return 'p';
            }
          })(),
          fn: Object.assign(function named() {}, {custom: 'c'}),
        }
      )).toBe('a|b|3|HI|3|1|23|m|g|p|1|3|named|c|[object Object]');
    });

    it('should not read inherited properties of functions', async function() {
      expect(await renderOrError('{{ range.call }}|{{ range.apply }}|{{ range.bind }}|{{ range.caller }}'))
        .toBe('|||');
      expect(await renderOrError('{{ range.toString() }}')).toMatch(/^ERROR: [\s\S]*Unable to call/);
    });
  });

  it('should escape special characters at any position', function() {
    var escape = nunjucks.lib.escape;
    expect(escape('plain text')).toBe('plain text');
    expect(escape('')).toBe('');
    expect(escape('<a>')).toBe('&lt;a&gt;');
    expect(escape('a & b')).toBe('a &amp; b');
    expect(escape('"\'\\')).toBe('&quot;&#39;&#92;');
    expect(escape('x<<y')).toBe('x&lt;&lt;y');
  });

  it('should not mutate the data passed to render', async function() {
    var data = {a: 1};
    var env = new nunjucks.Environment();
    expect(await env.renderString('{% set a = 2 %}{% set b = 3 %}{{ a }}{{ b }}', data)).toBe('23');
    expect(data).toEqual({a: 1});
  });

  it('should await thenables returned from sync filters and functions', async function() {
    var env = new nunjucks.Environment();
    env.addFilter('later', (v) => Promise.resolve(v + '!'));
    expect(await env.renderString('{{ "a" | later | upper }}{{ fn() }}', {
      fn: () => Promise.resolve('b'),
    })).toBe('A!b');
  });
});
