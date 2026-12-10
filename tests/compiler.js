import fs from 'node:fs';
import nunjucks from '../index.js';
import { render, equal, Loader, isBrowser, templatesPath } from './util.js';

const {Template, Environment} = nunjucks;

describe('compiler', function() {
  it('should compile templates', function() {
    equal('Hello world', 'Hello world');
    equal('Hello world, {{ name }}',
      {
        name: 'James'
      },
      'Hello world, James');

    equal('Hello world, {{name}}{{suffix}}, how are you',
      {
        name: 'James',
        suffix: ' Long'
      },
      'Hello world, James Long, how are you');

  });

  it('should escape newlines', function() {
    equal('foo\\nbar', 'foo\\nbar');
  });

  it('should escape Unicode line seperators', function() {
    equal('\u2028', '\u2028');
  });

  it('should compile references', function() {
    equal('{{ foo.bar }}',
      {
        foo: {
          bar: 'baz'
        }
      },
      'baz');

    equal('{{ foo["bar"] }}',
      {
        foo: {
          bar: 'baz'
        }
      },
      'baz');

  });

  it('should compile references - object without prototype', function() {
    var context = Object.create(null);
    context.foo = Object.create(null);
    context.foo.bar = 'baz';

    equal('{{ foo.bar }}',
      context,
      'baz');

    equal('{{ foo["bar"] }}',
      context,
      'baz');

  });

  it('should fail silently on undefined values', function() {
    equal('{{ foo }}', '');
    equal('{{ foo.bar }}', '');
    equal('{{ foo.bar.baz }}', '');
    equal('{{ foo.bar.baz["biz"].mumble }}', '');
  });

  it('should not treat falsy values the same as undefined', function() {
    equal('{{ foo }}', {
      foo: 0
    }, '0');
    equal('{{ foo }}', {
      foo: false
    }, 'false');
  });

  it('should display none as empty string', function() {
    equal('{{ none }}', '');
  });

  it('should compile none as falsy', function() {
    equal('{% if not none %}yes{% endif %}', 'yes');
  });

  it('should compile none as null, not undefined', function() {
    equal('{{ none|default("d", false) }}', '');
  });

  it('should compile function calls', function() {
    equal('{{ foo("msg") }}',
      {
        foo: function(str) {
          return str + 'hi';
        }
      },
      'msghi');
  });

  it('should compile function calls with correct scope', function() {
    equal('{{ foo.bar() }}', {
      foo: {
        bar: function() {
          return this.baz;
        },
        baz: 'hello'
      }
    }, 'hello');

  });

  it('should compile switch statements', function() {
    // standard switches
    var tpl1 = '{% switch foo %}{% case "bar" %}BAR{% case "baz" %}BAZ{% default %}NEITHER FOO NOR BAR{% endswitch %}';
    // test no-default switches
    var tpl2 = '{% switch foo %}{% case "bar" %}BAR{% case "baz" %}BAZ{% endswitch %}';
    // test fall-through cases
    var tpl3 = '{% switch foo %}{% case "bar" %}{% case "baz" %}BAR{% endswitch %}';
    equal(tpl1, 'NEITHER FOO NOR BAR');
    equal(tpl1, {
      foo: 'bar'
    }, 'BAR');
    equal(tpl1, {
      foo: 'baz'
    }, 'BAZ');
    equal(tpl2, '');
    equal(tpl3, {
      foo: 'bar'
    }, 'BAR');
    equal(tpl3, {
      foo: 'baz'
    }, 'BAR');
  });

  it('should compile if blocks', function() {
    var tmpl = ('Give me some {% if hungry %}pizza' +
      '{% else %}water{% endif %}');

    equal(tmpl, {
      hungry: true
    }, 'Give me some pizza');
    equal(tmpl, {
      hungry: false
    }, 'Give me some water');
    equal('{% if not hungry %}good{% endif %}',
      {
        hungry: false
      },
      'good');

    equal('{% if hungry and like_pizza %}good{% endif %}',
      {
        hungry: true,
        like_pizza: true
      },
      'good');

    equal('{% if hungry or like_pizza %}good{% endif %}',
      {
        hungry: false,
        like_pizza: true
      },
      'good');

    equal('{% if (hungry or like_pizza) and anchovies %}good{% endif %}',
      {
        hungry: false,
        like_pizza: true,
        anchovies: true
      },
      'good');

    equal(
      '{% if food == "pizza" %}pizza{% endif %}' +
      '{% if food =="beer" %}beer{% endif %}',
      {
        food: 'beer'
      },
      'beer');

    equal('{% if "pizza" in food %}yum{% endif %}',
      {
        food: {
          pizza: true
        }
      },
      'yum');

    equal('{% if pizza %}yum{% elif anchovies %}yuck{% endif %}',
      {
        pizza: true
      },
      'yum');

    equal('{% if pizza %}yum{% elseif anchovies %}yuck{% endif %}',
      {
        pizza: true
      },
      'yum');

    equal('{% if pizza %}yum{% elif anchovies %}yuck{% endif %}',
      {
        anchovies: true
      },
      'yuck');

    equal('{% if pizza %}yum{% elseif anchovies %}yuck{% endif %}',
      {
        anchovies: true
      },
      'yuck');

    equal(
      '{% if topping == "pepperoni" %}yum{% elseif topping == "anchovies" %}' +
      'yuck{% else %}hmmm{% endif %}',
      {
        topping: 'sausage'
      },
      'hmmm');

  });

  it('should compile the ternary operator', function() {
    equal('{{ "foo" if bar else "baz" }}', 'baz');
    equal('{{ "foo" if bar else "baz" }}', {
      bar: true
    }, 'foo');

  });

  it('should compile inline conditionals', function() {
    var tmpl = 'Give me some {{ "pizza" if hungry else "water" }}';

    equal(tmpl, {
      hungry: true
    }, 'Give me some pizza');
    equal(tmpl, {
      hungry: false
    }, 'Give me some water');
    equal('{{ "good" if not hungry }}',
      {
        hungry: false
      }, 'good');
    equal('{{ "good" if hungry and like_pizza }}',
      {
        hungry: true,
        like_pizza: true
      }, 'good');
    equal('{{ "good" if hungry or like_pizza }}',
      {
        hungry: false,
        like_pizza: true
      }, 'good');
    equal('{{ "good" if (hungry or like_pizza) and anchovies }}',
      {
        hungry: false,
        like_pizza: true,
        anchovies: true
      }, 'good');
    equal(
      '{{ "pizza" if food == "pizza" }}' +
      '{{ "beer" if food == "beer" }}',
      {
        food: 'beer'
      }, 'beer');

  });

  function runLoopTests(block) {
    var end = {
      asyncAll: 'endall',
      asyncEach: 'endeach',
      for: 'endfor'
    }[block];

    describe('the ' + block + ' tag', function() {
      it('should loop over simple arrays', function() {
        equal(
          '{% ' + block + ' i in arr %}{{ i }}{% ' + end + ' %}',
          { arr: [1, 2, 3, 4, 5] },
          '12345');
      });
      it('should loop normally with an {% else %} tag and non-empty array', function() {
        equal(
          '{% ' + block + ' i in arr %}{{ i }}{% else %}empty{% ' + end + ' %}',
          { arr: [1, 2, 3, 4, 5] },
          '12345');
      });
      it('should execute the {% else %} block when looping over an empty array', function() {
        equal(
          '{% ' + block + ' i in arr %}{{ i }}{% else %}empty{% ' + end + ' %}',
          { arr: [] },
          'empty');
      });
      it('should support destructured looping', function() {
        equal(
          '{% ' + block + ' a, b, c in arr %}' +
          '{{ a }},{{ b }},{{ c }}.{% ' + end + ' %}',
          { arr: [['x', 'y', 'z'], ['1', '2', '3']] },
          'x,y,z.1,2,3.');
      });
      it('should do loop over key-values of a literal in-template Object', function() {
        equal(
          '{% ' + block + ' k, v in { one: 1, two: 2 } %}' +
          '-{{ k }}:{{ v }}-{% ' + end + ' %}', '-one:1--two:2-');
      });
      it('should support loop.index', function() {
        equal('{% ' + block + ' i in [7,3,6] %}{{ loop.index }}{% ' + end + ' %}', '123');
      });
      it('should support loop.index0', function() {
        equal('{% ' + block + ' i in [7,3,6] %}{{ loop.index0 }}{% ' + end + ' %}', '012');
      });
      it('should support loop.revindex', function() {
        equal('{% ' + block + ' i in [7,3,6] %}{{ loop.revindex }}{% ' + end + ' %}', '321');
      });
      it('should support loop.revindex0', function() {
        equal('{% ' + block + ' i in [7,3,6] %}{{ loop.revindex0 }}{% ' + end + ' %}', '210');
      });
      it('should support loop.first', function() {
        equal(
          '{% ' + block + ' i in [7,3,6] %}' +
          '{% if loop.first %}{{ i }}{% endif %}' +
          '{% ' + end + ' %}',
          '7');
      });
      it('should support loop.last', function() {
        equal(
          '{% ' + block + ' i in [7,3,6] %}' +
          '{% if loop.last %}{{ i }}{% endif %}' +
          '{% ' + end + ' %}',
          '6');
      });
      it('should support loop.length', function() {
        equal('{% ' + block + ' i in [7,3,6] %}{{ loop.length }}{% ' + end + ' %}', '333');
      });
      it('should fail silently when looping over an undefined variable', function() {
        equal('{% ' + block + ' i in foo %}{{ i }}{% ' + end + ' %}', '');
      });
      it('should fail silently when looping over an undefined property', function() {
        equal(
          '{% ' + block + ' i in foo.bar %}{{ i }}{% ' + end + ' %}',
          { foo: {} },
          '');
      });
      // TODO: this behavior differs from jinja2
      it('should fail silently when looping over a null variable', function() {
        equal(
          '{% ' + block + ' i in foo %}{{ i }}{% ' + end + ' %}',
          { foo: null },
          '');
      });
      it('should loop over two-dimensional arrays', function() {
        equal('{% ' + block + ' x, y in points %}[{{ x }},{{ y }}]{% ' + end + ' %}',
          { points: [[1, 2], [3, 4], [5, 6]] },
          '[1,2][3,4][5,6]');
      });
      it('should loop over four-dimensional arrays', function() {
        equal(
          '{% ' + block + ' a, b, c, d in arr %}[{{ a }},{{ b }},{{ c }},{{ d }}]{% ' + end + '%}',
          { arr: [[1, 2, 3, 4], [5, 6, 7, 8]] },
          '[1,2,3,4][5,6,7,8]');
      });
      it('should support loop.index with two-dimensional loops', function() {
        equal('{% ' + block + ' x, y in points %}{{ loop.index }}{% ' + end + ' %}',
          {
            points: [[1, 2], [3, 4], [5, 6]]
          },
          '123');
      });
      it('should support loop.revindex with two-dimensional loops', function() {
        equal('{% ' + block + ' x, y in points %}{{ loop.revindex }}{% ' + end + ' %}',
          {
            points: [[1, 2], [3, 4], [5, 6]]
          },
          '321');
      });
      it('should support key-value looping over an Object variable', function() {
        equal('{% ' + block + ' k, v in items %}({{ k }},{{ v }}){% ' + end + ' %}',
          {
            items: {
              foo: 1,
              bar: 2
            }
          },
          '(foo,1)(bar,2)');
      });
      it('should support loop.index when looping over an Object\'s key-value pairs', function() {
        equal('{% ' + block + ' k, v in items %}{{ loop.index }}{% ' + end + ' %}',
          {
            items: {
              foo: 1,
              bar: 2
            }
          },
          '12');
      });
      it('should support loop.revindex when looping over an Object\'s key-value pairs', function() {
        equal('{% ' + block + ' k, v in items %}{{ loop.revindex }}{% ' + end + ' %}',
          {
            items: {
              foo: 1,
              bar: 2
            }
          },
          '21');
      });
      it('should support loop.length when looping over an Object\'s key-value pairs', function() {
        equal('{% ' + block + ' k, v in items %}{{ loop.length }}{% ' + end + ' %}',
          {
            items: {
              foo: 1,
              bar: 2
            }
          },
          '22');
      });
      it('should support include tags in the body of the loop', function() {
        equal('{% ' + block + ' item, v in items %}{% include "item.njk" %}{% ' + end + ' %}',
          {
            items: {
              foo: 1,
              bar: 2
            }
          },
          'showing fooshowing bar');
      });
      it('should work with {% set %} and {% include %} tags', function() {
        equal(
          '{% set item = passed_var %}' +
          '{% include "item.njk" %}\n' +
          '{% ' + block + ' i in passed_iter %}' +
          '{% set item = i %}' +
          '{% include "item.njk" %}\n' +
          '{% ' + end + ' %}',
          {
            passed_var: 'test',
            passed_iter: ['1', '2', '3']
          },
          'showing test\nshowing 1\nshowing 2\nshowing 3\n');
      });
      it('should work with Set builtin', function() {
        equal('{% ' + block + ' i in set %}{{ i }}{% ' + end + ' %}',
          { set: new Set([1, 2, 3, 4, 5]) },
          '12345');

        equal('{% ' + block + ' i in set %}{{ i }}{% else %}empty{% ' + end + ' %}',
          { set: new Set([1, 2, 3, 4, 5]) },
          '12345');

        equal('{% ' + block + ' i in set %}{{ i }}{% else %}empty{% ' + end + ' %}',
          { set: new Set() },
          'empty');
      });
      it('should work with Map builtin', function() {
        equal('{% ' + block + ' k, v in map %}[{{ k }},{{ v }}]{% ' + end + ' %}',
          { map: new Map([[1, 2], [3, 4], [5, 6]]) },
          '[1,2][3,4][5,6]');

        equal('{% ' + block + ' k, v in map %}[{{ k }},{{ v }}]{% else %}empty{% ' + end + ' %}',
          { map: new Map([[1, 2], [3, 4], [5, 6]]) },
          '[1,2][3,4][5,6]');

        equal('{% ' + block + ' k, v in map %}[{{ k }},{{ v }}]{% else %}empty{% ' + end + ' %}',
          { map: new Map() },
          'empty');
      });
    });
  }

  runLoopTests('for');
  runLoopTests('asyncEach');
  runLoopTests('asyncAll');

  it('should run asyncAll iterations in parallel and keep output order', async function() {
    const started = [];
    let active = 0;
    let maxActive = 0;
    const opts = {
      asyncFilters: {
        delay: function(val, ms, cb) {
          started.push(val);
          active++;
          maxActive = Math.max(maxActive, active);
          setTimeout(() => {
            active--;
            cb(null, val);
          }, ms);
        }
      }
    };

    const res = await render(
      '{% asyncAll i in [3, 1, 2] %}{% set x = i | delay(i * 5) %}{{ loop.index }}:{{ x }}{% if loop.last %}!{% endif %} {% endall %}',
      {}, opts);
    expect(res).toBe('1:3 2:1 3:2! ');
    expect(started).toEqual([3, 1, 2]);
    expect(maxActive).toBe(3);

    const res2 = await render(
      '{% asyncAll k, v in obj %}{{ k }}={{ v | delay(1) }};{% endall %}',
      { obj: { a: 1, b: 2 } }, opts);
    expect(res2).toBe('a=1;b=2;');

    const res3 = await render(
      '{% asyncAll a, b in [[1, 2], [3, 4]] %}{{ a | delay(2) }}{{ b }},{% endall %}',
      {}, opts);
    expect(res3).toBe('12,34,');
  });

  it('should allow overriding var with none inside nested scope', function() {
    equal(
      '{% set var = "foo" %}' +
      '{% for i in [1] %}{% set var = none %}{{ var }}{% endfor %}',
      '');

  });

  it.skipIf(isBrowser)('should compile async control', function() {
    var opts;
    opts = {
      asyncFilters: {
        getContents: function(tmpl, cb) {
          fs.readFile(tmpl, cb);
        },

        getContentsArr: function(arr, cb) {
          fs.readFile(arr[0], function(err, res) {
            cb(err, [res]);
          });
        }
      }
    };

    render('{{ tmpl | getContents }}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere');
      });

    render('{% if tmpl %}{{ tmpl | getContents }}{% endif %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere');
      });

    render('{% if tmpl | getContents %}yes{% endif %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('yes');
      });

    render('{% for t in [tmpl, tmpl] %}{{ t | getContents }}*{% endfor %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere*somecontenthere*');
      });

    render('{% for t in [tmpl, tmpl] | getContentsArr %}{{ t }}{% endfor %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere');
      });

    render('{% if test %}{{ tmpl | getContents }}{% endif %}oof',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('oof');
      });

    render(
      '{% if tmpl %}' +
      '{% for i in [0, 1] %}{{ tmpl | getContents }}*{% endfor %}' +
      '{% endif %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere*somecontenthere*');
      });

    render('{% block content %}{{ tmpl | getContents }}{% endblock %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere');
      });

    render('{% block content %}hello{% endblock %} {{ tmpl | getContents }}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('hello somecontenthere');
      });

    render('{% block content %}{% set foo = tmpl | getContents %}{{ foo }}{% endblock %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere');
      });

    render('{% block content %}{% include "async.njk" %}{% endblock %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere\n');
      });

    render('{% asyncEach i in [0, 1] %}{% include "async.njk" %}{% endeach %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('somecontenthere\nsomecontenthere\n');
      });

    render('{% asyncAll i in [0, 1, 2, 3, 4] %}-{{ i }}:{% include "async.njk" %}-{% endall %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('-0:somecontenthere\n-' +
          '-1:somecontenthere\n-' +
          '-2:somecontenthere\n-' +
          '-3:somecontenthere\n-' +
          '-4:somecontenthere\n-');
      });

    // Async work inside a {% set %} capture block resolves before the
    // captured value is consumed, and the value can be reused.
    render('{% set x %}{{ tmpl | getContents }}{% endset %}[{{ x }}{{ x }}]',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('[somecontentheresomecontenthere]');
      });

    // Async work inside a {% filter %} block resolves before the
    // (synchronous) filter runs over the captured body.
    render('{% filter upper %}{{ tmpl | getContents }}{% endfilter %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('SOMECONTENTHERE');
      });

    // Nested {% filter %} blocks, async in the innermost body.
    render('{% filter upper %}a{% filter trim %}{{ tmpl | getContents }} {% endfilter %}b{% endfilter %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('ASOMECONTENTHEREB');
      });

    // {% filter %} block nested inside an {% if %}.
    render('{% if tmpl %}{% filter upper %}{{ tmpl | getContents }}{% endfilter %}{% endif %}',
      {
        tmpl: 'tests/templates/for-async-content.njk'
      },
      opts,
      function(err, res) {
        expect(res).toBe('SOMECONTENTHERE');
      });

  });

  it('should compile basic arithmetic operators', function() {
    equal('{{ 3 + 4 - 5 * 6 / 10 }}', '4');
  });

  it('should compile the exponentiation (**) operator', function() {
    equal('{{ 4**5 }}', '1024');
  });

  it('should compile the integer division (//) operator', function() {
    equal('{{ 9//5 }}', '1');
  });

  it('should compile the modulus operator', function() {
    equal('{{ 9%5 }}', '4');
  });

  it('should compile numeric negation operator', function() {
    equal('{{ -5 }}', '-5');
  });

  it('should compile comparison operators', function() {
    equal('{% if 3 < 4 %}yes{% endif %}', 'yes');
    equal('{% if 3 > 4 %}yes{% endif %}', '');
    equal('{% if 9 >= 10 %}yes{% endif %}', '');
    equal('{% if 10 >= 10 %}yes{% endif %}', 'yes');
    equal('{% if 9 <= 10 %}yes{% endif %}', 'yes');
    equal('{% if 10 <= 10 %}yes{% endif %}', 'yes');
    equal('{% if 11 <= 10 %}yes{% endif %}', '');

    equal('{% if 10 != 10 %}yes{% endif %}', '');
    equal('{% if 10 == 10 %}yes{% endif %}', 'yes');

    equal('{% if "0" == 0 %}yes{% endif %}', 'yes');
    equal('{% if "0" === 0 %}yes{% endif %}', '');
    equal('{% if "0" !== 0 %}yes{% endif %}', 'yes');
    equal('{% if 0 == false %}yes{% endif %}', 'yes');
    equal('{% if 0 === false %}yes{% endif %}', '');

    equal('{% if foo(20) > bar %}yes{% endif %}',
      {
        foo: function(n) {
          return n - 1;
        },
        bar: 15
      },
      'yes');
  });

  it('should compile python-style ternary operators', function() {
    equal('{{ "yes" if 1 is odd else "no"  }}', 'yes');
    equal('{{ "yes" if 2 is even else "no"  }}', 'yes');
    equal('{{ "yes" if 2 is odd else "no"  }}', 'no');
    equal('{{ "yes" if 1 is even else "no"  }}', 'no');
  });

  it('should compile the "in" operator for Arrays', function() {
    equal('{% if 1 in [1, 2] %}yes{% endif %}', 'yes');
    equal('{% if 1 in [2, 3] %}yes{% endif %}', '');
    equal('{% if 1 not in [1, 2] %}yes{% endif %}', '');
    equal('{% if 1 not in [2, 3] %}yes{% endif %}', 'yes');
    equal('{% if "a" in vals %}yes{% endif %}',
      { vals: ['a', 'b'] },
      'yes');
  });

  it('should compile the "in" operator for objects', function() {
    equal('{% if "a" in obj %}yes{% endif %}',
      { obj: { a: true } },
      'yes');
    equal('{% if "a" in obj %}yes{% endif %}',
      { obj: { b: true } },
      '');
  });

  it('should compile the "in" operator for strings', function() {
    equal('{% if "foo" in "foobar" %}yes{% endif %}', 'yes');
  });

  it('should throw an error when using the "in" operator on unexpected types', function() {
    render(
      '{% if "a" in 1 %}yes{% endif %}',
      {},
      {
        noThrow: true
      },
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(
          /Cannot use "in" operator to search for "a" in unexpected types\./
        );
      }
    );

    render(
      '{% if "a" in obj %}yes{% endif %}',
      {},
      {
        noThrow: true
      },
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(
          /Cannot use "in" operator to search for "a" in unexpected types\./
        );
      }
    );

  });

  it('should throw exceptions when called synchronously', async function() {
    // Rendering is now Promise-based: errors surface as a rejected promise.
    var tmpl = new Template('{% from "doesnotexist" import foo %}');
    await expect(tmpl.render()).rejects.toThrow(/template not found: doesnotexist/);
  });

  it('should include error line in raised TemplateError', async function() {
    var tmplStr = [
      '{% set items = ["a", "b",, "c"] %}',
      '{{ items | join(",") }}',
    ].join('\n');

    var loader = new Loader('tests/templates');
    var env = new Environment(loader);
    var tmpl = new Template(tmplStr, env, 'parse-error.njk');

    var err = await tmpl.render({}).catch((e) => e);
    expect(err.toString()).toBe([
      'Template render error: (parse-error.njk) [Line 1, Column 26]',
      '  unexpected token: ,',
    ].join('\n'));
  });

  it('should include error line for template lookups', async function() {
    var env = new Environment(new Loader(templatesPath));
    for (const tag of ['include foo.njk', 'import foo as x', 'from foo import x', 'extends foo']) {
      const err = await new Template('a\nb\n  {% ' + tag + ' %}', env, 'lookup-error.njk').render({}).catch((e) => e);
      expect(err.message).toBe([
        '(lookup-error.njk) [Line 3, Column 6]',
        '  Error: template names must be a string: undefined',
      ].join('\n'));
    }
  });

  it('should include error line when exception raised in a filter', async function() {
    var env = new Environment(new Loader(templatesPath));
    env.addFilter('boom', function() {
      throw new Error('boom');
    });
    const err = await new Template('a\n{{ 1 | boom }}', env, 'filter-error.njk').render({}).catch((e) => e);
    expect(err.message).toBe([
      '(filter-error.njk) [Line 2, Column 8]',
      '  Error: boom',
    ].join('\n'));
  });

  it('should include error line when exception raised in user function', async function() {
    var tmplStr = [
      '{% block content %}',
      '<div>{{ foo() }}</div>',
      '{% endblock %}',
    ].join('\n');
    var env = new Environment(new Loader('tests/templates'));
    var tmpl = new Template(tmplStr, env, 'user-error.njk');

    function foo() {
      throw new Error('ERROR');
    }

    const err = await tmpl.render({foo: foo}).catch((e) => e);
    expect(err.toString()).toBe([
      'Template render error: (user-error.njk) [Line 2, Column 12]',
      '  Error: ERROR',
    ].join('\n'));
  });

  describe('error locations across templates', function() {
    function createEnv(templates, opts) {
      const env = new Environment({
        getSource: (name) => (name in templates ? { src: templates[name], path: name, noCache: true } : null),
      }, opts);
      env.addFilter('boom', function() {
        throw new Error('boom');
      });
      return env;
    }

    async function errorMessage(env, name) {
      const err = await env.render(name, {}).catch((e) => e);
      return err.message;
    }

    it('should point at the included template, then the include tag', async function() {
      const env = createEnv({
        'parent.njk': 'a\n  {% include "child.njk" %}',
        'child.njk': 'b\n{{ 1 | boom }}',
      });
      expect(await errorMessage(env, 'parent.njk')).toBe([
        '(child.njk) [Line 2, Column 8]',
        '  Error: boom',
        '  from (parent.njk) [Line 2, Column 6]',
      ].join('\n'));
    });

    it('should point at a syntax error in an included template', async function() {
      const env = createEnv({
        'parent.njk': '{% include "child.njk" %}',
        'child.njk': '{% if %}{% endif %}',
      });
      expect(await errorMessage(env, 'parent.njk')).toBe([
        '(child.njk) [Line 1, Column 7]',
        '  unexpected token: %}',
        '  from (parent.njk) [Line 1, Column 4]',
      ].join('\n'));
    });

    it('should point inside an imported macro, then at its call site', async function() {
      const env = createEnv({
        'page.njk': '{% import "macros.njk" as m %}\n{{ m.run() }}',
        'macros.njk': '{% macro run() %}\n\n{{ 1 | boom }}{% endmacro %}',
      });
      expect(await errorMessage(env, 'page.njk')).toBe([
        '(macros.njk) [Line 3, Column 8]',
        '  Error: boom',
        '  from (page.njk) [Line 2, Column 9]',
      ].join('\n'));
    });

    it('should point inside a child block, then at the parent and extends tag', async function() {
      const env = createEnv({
        'child.njk': '{% extends "base.njk" %}{% block b %}\n{{ 1 | boom }}{% endblock %}',
        'base.njk': 'x\n{% block b %}{% endblock %}',
      });
      expect(await errorMessage(env, 'child.njk')).toBe([
        '(child.njk) [Line 2, Column 8]',
        '  Error: boom',
        '  from (base.njk) [Line 2, Column 4]',
        '  from (child.njk) [Line 1, Column 4]',
      ].join('\n'));
    });

    it('should name the unclosed tag at the end of the file', async function() {
      const env = createEnv({
        'for.njk': 'a\n{% for x in y %}{% if x %}{% endif %}',
        'output.njk': 'a\n {{ x ',
      });
      expect(await errorMessage(env, 'for.njk')).toBe([
        '(for.njk) [Line 2, Column 4]',
        '  unexpected end of file (unclosed {% for %})',
      ].join('\n'));
      expect(await errorMessage(env, 'output.njk')).toBe([
        '(output.njk) [Line 2, Column 2]',
        '  expected variable end (unclosed {{)',
      ].join('\n'));
    });

    it('should name the undefined value with throwOnUndefined', async function() {
      const env = createEnv({
        'page.njk': 'a\n  {{ foo.bar[x]() }}',
      }, { throwOnUndefined: true });
      const err = await env.render('page.njk', { foo: { bar: { k: () => null } }, x: 'k' }).catch((e) => e);
      expect(err.message).toBe([
        '(page.njk) [Line 2, Column 6]',
        '  attempted to output null or undefined value: foo.bar[x]()',
      ].join('\n'));
    });
  });

  it('should throw exceptions from included templates when called synchronously', async function() {
    await expect(render('{% include "broken-import.njk" %}', {str: 'abc'}))
      .rejects.toThrow(/template not found: doesnotexist/);
  });

  it('should pass errors from included templates to callback when async', function() {
    render(
      '{% include "broken-import.njk" %}',
      {str: 'abc'},
      {noThrow: true},
      function(err, res) {
        expect(String(err)).toMatch(/template not found: doesnotexist/);
        expect(res).toBe(undefined);
      });
  });

  it('should compile string concatenations with tilde', function() {
    equal('{{ 4 ~ \'hello\' }}', '4hello');
    equal('{{ 4 ~ 5 }}', '45');
    equal('{{ \'a\' ~ \'b\' ~ 5 }}', 'ab5');
  });

  it('should compile macros', function() {
    equal(
      '{% macro foo() %}This is a macro{% endmacro %}' +
      '{{ foo() }}',
      'This is a macro');
  });

  it('should compile macros with optional args', function() {
    equal(
      '{% macro foo(x, y) %}{{ y }}{% endmacro %}' +
      '{{ foo(1) }}',
      '');
  });

  it('should compile macros with args that can be passed to filters', function() {
    equal(
      '{% macro foo(x) %}{{ x|title }}{% endmacro %}' +
      '{{ foo("foo") }}',
      'Foo');
  });

  it('should compile macros with positional args', function() {
    equal(
      '{% macro foo(x, y) %}{{ y }}{% endmacro %}' +
      '{{ foo(1, 2) }}',
      '2');
  });

  it('should compile macros with arg defaults', function() {
    equal(
      '{% macro foo(x, y, z=5) %}{{ y }}{% endmacro %}' +
      '{{ foo(1, 2) }}',
      '2');
    equal(
      '{% macro foo(x, y, z=5) %}{{ z }}{% endmacro %}' +
      '{{ foo(1, 2) }}',
      '5');
  });

  it('should compile macros with keyword args', function() {
    equal(
      '{% macro foo(x, y, z=5) %}{{ y }}{% endmacro %}' +
      '{{ foo(1, y=2) }}',
      '2');
  });

  it('should compile macros with only keyword args', function() {
    equal(
      '{% macro foo(x, y, z=5) %}{{ x }}{{ y }}{{ z }}' +
      '{% endmacro %}' +
      '{{ foo(x=1, y=2) }}',
      '125');
  });

  it('should compile macros with keyword args overriding defaults', function() {
    equal(
      '{% macro foo(x, y, z=5) %}{{ x }}{{ y }}{{ z }}' +
      '{% endmacro %}' +
      '{{ foo(x=1, y=2, z=3) }}',
      '123');
  });

  it('should compile macros with out-of-order keyword args', function() {
    equal(
      '{% macro foo(x, y=2, z=5) %}{{ x }}{{ y }}{{ z }}' +
      '{% endmacro %}' +
      '{{ foo(1, z=3) }}',
      '123');
  });

  it('should compile macros', function() {
    equal(
      '{% macro foo(x, y=2, z=5) %}{{ x }}{{ y }}{{ z }}' +
      '{% endmacro %}' +
      '{{ foo(1) }}',
      '125');
  });

  it('should compile macros with multiple overridden arg defaults', function() {
    equal(
      '{% macro foo(x, y=2, z=5) %}{{ x }}{{ y }}{{ z }}' +
      '{% endmacro %}' +
      '{{ foo(1, 10, 20) }}',
      '11020');
  });

  it('should compile macro calls inside blocks', function() {
    equal(
      '{% extends "base.njk" %}' +
      '{% macro foo(x, y=2, z=5) %}{{ x }}{{ y }}{{ z }}' +
      '{% endmacro %}' +
      '{% block block1 %}' +
      '{{ foo(1) }}' +
      '{% endblock %}',
      'Foo125BazFizzle');
  });

  it('should compile macros defined in one block and called in another', function() {
    equal(
      '{% block bar %}' +
      '{% macro foo(x, y=2, z=5) %}{{ x }}{{ y }}{{ z }}' +
      '{% endmacro %}' +
      '{% endblock %}' +
      '{% block baz %}' +
      '{{ foo(1) }}' +
      '{% endblock %}',
      '125');
  });

  it('should compile macros that include other templates', function() {
    equal(
      '{% macro foo() %}{% include "include.njk" %}{% endmacro %}' +
      '{{ foo() }}',
      {
        name: 'james'
      },
      'FooInclude james');
  });

  it('should compile macros that set vars', function() {
    equal(
      '{% macro foo() %}{% set x = "foo"%}{{ x }}{% endmacro %}' +
      '{% set x = "bar" %}' +
      '{{ x }}' +
      '{{ foo() }}' +
      '{{ x }}',
      'barfoobar');

  });

  it('should not leak variables set in macro to calling scope', function() {
    equal(
      '{% macro setFoo() %}' +
      '{% set x = "foo" %}' +
      '{{ x }}' +
      '{% endmacro %}' +
      '{% macro display() %}' +
      '{% set x = "bar" %}' +
      '{{ setFoo() }}' +
      '{{ x }}' +
      '{% endmacro %}' +
      '{{ display() }}',
      'foobar');

  });

  it('should not leak variables set in nested scope within macro out to calling scope', function() {
    equal(
      '{% macro setFoo() %}' +
      '{% for y in [1] %}{% set x = "foo" %}{{ x }}{% endfor %}' +
      '{% endmacro %}' +
      '{% macro display() %}' +
      '{% set x = "bar" %}' +
      '{{ setFoo() }}' +
      '{{ x }}' +
      '{% endmacro %}' +
      '{{ display() }}',
      'foobar');

  });

  it('should compile macros without leaking set to calling scope', function() {
    // This test checks that the issue #577 is resolved.
    // If the bug is not fixed, and set variables leak into the
    // caller scope, there will be too many "foo"s here ("foofoofoo"),
    // because each recursive call will append a "foo" to the
    // variable x in its caller's scope, instead of just its own.
    equal(
      '{% macro foo(topLevel, prefix="") %}' +
      '{% if topLevel %}' +
      '{% set x = "" %}' +
      '{% for i in [1,2] %}' +
      '{{ foo(false, x) }}' +
      '{% endfor %}' +
      '{% else %}' +
      '{% set x = prefix + "foo" %}' +
      '{{ x }}' +
      '{% endif %}' +
      '{% endmacro %}' +
      '{{ foo(true) }}',
      'foofoo');

  });

  it('should compile macros that cannot see variables in caller scope', function() {
    equal(
      '{% macro one(var) %}{{ two() }}{% endmacro %}' +
      '{% macro two() %}{{ var }}{% endmacro %}' +
      '{{ one("foo") }}',
      '');
  });

  it('should compile call blocks', function() {
    equal(
      '{% macro wrap(el) %}' +
      '<{{ el }}>{{ caller() }}</{{ el }}>' +
      '{% endmacro %}' +
      '{% call wrap("div") %}Hello{% endcall %}',
      '<div>Hello</div>');

  });

  it('should compile call blocks with args', function() {
    equal(
      '{% macro list(items) %}' +
      '<ul>{% for i in items %}' +
      '<li>{{ caller(i) }}</li>' +
      '{% endfor %}</ul>' +
      '{% endmacro %}' +
      '{% call(item) list(["a", "b"]) %}{{ item }}{% endcall %}',
      '<ul><li>a</li><li>b</li></ul>');

  });

  it('should compile call blocks using imported macros', function() {
    equal(
      '{% import "import.njk" as imp %}' +
      '{% call imp.wrap("span") %}Hey{% endcall %}',
      '<span>Hey</span>');
  });

  it('should import templates', function() {
    equal(
      '{% import "import.njk" as imp %}' +
      '{{ imp.foo() }} {{ imp.bar }}',
      'Here\'s a macro baz');

    equal(
      '{% from "import.njk" import foo as baz, bar %}' +
      '{{ bar }} {{ baz() }}',
      'baz Here\'s a macro');

    // TODO: Should the for loop create a new frame for each
    // iteration? As it is, `num` is set on all iterations after
    // the first one sets it
    equal(
      '{% for i in [1,2] %}' +
      'start: {{ num }}' +
      '{% from "import.njk" import bar as num %}' +
      'end: {{ num }}' +
      '{% endfor %}' +
      'final: {{ num }}',
      'start: end: bazstart: bazend: bazfinal: ');

  });

  it('should import templates with context', function() {
    equal(
      '{% set bar = "BAR" %}' +
      '{% import "import-context.njk" as imp with context %}' +
      '{{ imp.foo() }}',
      'Here\'s BAR');

    equal(
      '{% set bar = "BAR" %}' +
      '{% from "import-context.njk" import foo with context %}' +
      '{{ foo() }}',
      'Here\'s BAR');

    equal(
      '{% set bar = "BAR" %}' +
      '{% import "import-context-set.njk" as imp %}' +
      '{{ bar }}',
      'BAR');

    equal(
      '{% set bar = "BAR" %}' +
      '{% import "import-context-set.njk" as imp %}' +
      '{{ imp.bar }}',
      'FOO');

    equal(
      '{% set bar = "BAR" %}' +
      '{% import "import-context-set.njk" as imp with context %}' +
      '{{ bar }}{{ buzz }}',
      'FOO');

    equal(
      '{% set bar = "BAR" %}' +
      '{% import "import-context-set.njk" as imp with context %}' +
      '{{ imp.bar }}{{ buzz }}',
      'FOO');

  });

  it('should import templates without context', function() {
    equal(
      '{% set bar = "BAR" %}' +
      '{% import "import-context.njk" as imp without context %}' +
      '{{ imp.foo() }}',
      'Here\'s ');

    equal(
      '{% set bar = "BAR" %}' +
      '{% from "import-context.njk" import foo without context %}' +
      '{{ foo() }}',
      'Here\'s ');

  });

  it('should default to importing without context', function() {
    equal(
      '{% set bar = "BAR" %}' +
      '{% import "import-context.njk" as imp %}' +
      '{{ imp.foo() }}',
      'Here\'s ');

    equal(
      '{% set bar = "BAR" %}' +
      '{% from "import-context.njk" import foo %}' +
      '{{ foo() }}',
      'Here\'s ');

  });

  it('should inherit templates', function() {
    equal('{% extends "base.njk" %}', 'FooBarBazFizzle');
    equal('hola {% extends "base.njk" %} hizzle mumble', 'FooBarBazFizzle');

    equal('{% extends "base.njk" %}{% block block1 %}BAR{% endblock %}',
      'FooBARBazFizzle');

    equal(
      '{% extends "base.njk" %}' +
      '{% block block1 %}BAR{% endblock %}' +
      '{% block block2 %}BAZ{% endblock %}',
      'FooBARBAZFizzle');

    equal('hola {% extends tmpl %} hizzle mumble',
      { tmpl: 'base.njk' },
      'FooBarBazFizzle');

  });
  it('should not call blocks not defined from template inheritance', function() {
    var count = 0;
    render(
      '{% extends "base.njk" %}' +
      '{% block notReal %}{{ foo() }}{% endblock %}',
      { foo: function() { count++; } },
      function() {
        expect(count).toBe(0);
      });

  });

  it('should conditionally inherit templates', function() {
    equal(
      '{% if false %}{% extends "base.njk" %}{% endif %}' +
      '{% block block1 %}BAR{% endblock %}',
      'BAR');

    equal(
      '{% if true %}{% extends "base.njk" %}{% endif %}' +
      '{% block block1 %}BAR{% endblock %}',
      'FooBARBazFizzle');

    equal(
      '{% if true %}' +
      '{% extends "base.njk" %}' +
      '{% else %}' +
      '{% extends "base2.njk" %}' +
      '{% endif %}' +
      '{% block block1 %}HELLO{% endblock %}',
      'FooHELLOBazFizzle');

    equal(
      '{% if false %}' +
      '{% extends "base.njk" %}' +
      '{% else %}' +
      '{% extends "base2.njk" %}' +
      '{% endif %}' +
      '{% block item %}hello{{ item }}{% endblock %}',
      'hello1hello2');

  });

  it('should error if same block is defined multiple times', async function() {
    await expect(render(
      '{% extends "simple-base.njk" %}' +
      '{% block test %}{% endblock %}' +
      '{% block test %}{% endblock %}'))
      .rejects.toThrow(/Block "test" defined more than once./);
  });

  it('should render nested blocks in child template', function() {
    equal(
      '{% extends "base.njk" %}' +
      '{% block block1 %}{% block nested %}BAR{% endblock %}{% endblock %}',
      'FooBARBazFizzle');

  });

  it('should render parent blocks with super()', function() {
    equal(
      '{% extends "base.njk" %}' +
      '{% block block1 %}{{ super() }}BAR{% endblock %}',
      'FooBarBARBazFizzle');

    // two levels of `super` should work
    equal(
      '{% extends "base-inherit.njk" %}' +
      '{% block block1 %}*{{ super() }}*{% endblock %}',
      'Foo**Bar**BazFizzle');

  });

  it('should let super() see global vars from child template', function() {
    equal(
      '{% extends "base-show.njk" %}{% set var = "child" %}' +
      '{% block main %}{{ super() }}{% endblock %}',
      'child');

  });

  it('should not let super() see vars from child block', function() {
    equal(
      '{% extends "base-show.njk" %}' +
      '{% block main %}{% set var = "child" %}{{ super() }}{% endblock %}',
      '');

  });

  it('should let child templates access parent global scope', function() {
    equal(
      '{% extends "base-set.njk" %}' +
      '{% block main %}{{ var }}{% endblock %}',
      'parent');

  });

  it('should not let super() modify calling scope', function() {
    equal(
      '{% extends "base-set-inside-block.njk" %}' +
      '{% block main %}{{ super() }}{{ var }}{% endblock %}',
      '');

  });

  it('should not let child templates set vars in parent scope', function() {
    equal(
      '{% extends "base-set-and-show.njk" %}' +
      '{% block main %}{% set var = "child" %}{% endblock %}',
      'parent');

  });

  it('should render blocks in their own scope', function() {
    equal(
      '{% set var = "parent" %}' +
      '{% block main %}{% set var = "inner" %}{% endblock %}' +
      '{{ var }}',
      'parent');

  });

  it('should include templates', function() {
    equal('hello world {% include "include.njk" %}',
      'hello world FooInclude ');
  });

  it('should include 130 templates without call stack size exceed', function() {
    equal('{% include "includeMany.njk" %}',
      new Array(131).join('FooInclude \n'));
  });

  it('should include templates with context', function() {
    equal('hello world {% include "include.njk" %}',
      {
        name: 'james'
      },
      'hello world FooInclude james');
  });

  it('should include templates with custom variables', function() {
    equal('hello world {% include "include.njk" with { "name": "james" } %}',
      'hello world FooInclude james');
    equal('{% set vars = { name: "james" } %}{% include "include.njk" with vars %}',
      'FooInclude james');
    equal('{% include "missing.njk" ignore missing with { name: "james" } %}{% include "include.njk" ignore missing with { name: "james" } %}',
      'FooInclude james');
  });

  it('should let include variables override context and loop variables', function() {
    equal('{% for name in ["a"] %}{% include "include.njk" with { name: "james" } %}{{ name }}{% endfor %}',
      { name: 'thedude' },
      'FooInclude jamesa');
  });

  it('should not leak include variables into the including template', function() {
    equal('{% include "include.njk" with { name: "james" } %}{{ name }}',
      { name: 'thedude' },
      'FooInclude jamesthedude');
  });

  it('should compile dict shorthand keys', function() {
    equal('{% set foo = 1 %}{% for k, v in { foo, bar: 2 } %}{{ k }}={{ v }};{% endfor %}', 'foo=1;bar=2;');
  });

  it('should include templates with shorthand variables', function() {
    equal('{% set name = "james" %}{% include "include.njk" with { name } only %}', { name: 'thedude' }, 'FooInclude james');
  });

  it('should include templates with only', function() {
    equal('{% set name = "james" %}{% include "include.njk" only %}', { name: 'thedude' }, 'FooInclude ');
    equal('{% for name in ["a"] %}{% include "include.njk" ignore missing only %}{% endfor %}', 'FooInclude ');
  });

  it('should include templates with only and custom variables', function() {
    equal('{% include "include-set.njk" with { var: 5 } only %}{{ name }}', { name: 'thedude' }, '52\nthedude');
    equal('{% include "include.njk" ignore missing with { name: "james" } only %}', { other: 1 }, 'FooInclude james');
  });

  it('should include templates with only that can still see globals', function() {
    var env = new Environment(new Loader(templatesPath));
    env.addGlobal('name', 'global');
    equal('{% include "include.njk" only %}', { name: 'thedude' }, 'FooInclude global', env);
  });

  it('should not pollute Object.prototype from include variables', function() {
    equal('{% include "include.njk" with { "a.__proto__.polluted": 1, name: "james" } %}',
      'FooInclude james');
    expect({}.polluted).toBe(undefined);
  });

  it('should include templates that can see including scope, but not write to it', function() {
    equal('{% set var = 1 %}{% include "include-set.njk" %}{{ var }}', '12\n1');
  });

  it('should include templates dynamically', function() {
    equal('hello world {% include tmpl %}',
      {
        name: 'thedude',
        tmpl: 'include.njk'
      },
      'hello world FooInclude thedude');
  });

  it('should include templates dynamically based on a set var', function() {
    equal('hello world {% set tmpl = "include.njk" %}{% include tmpl %}',
      {
        name: 'thedude'
      },
      'hello world FooInclude thedude');
  });

  it('should include templates dynamically based on an object attr', function() {
    equal('hello world {% include data.tmpl %}',
      {
        name: 'thedude',
        data: {
          tmpl: 'include.njk'
        }
      },
      'hello world FooInclude thedude');

  });

  it('should throw an error when including a file that does not exist', function() {
    render(
      '{% include "missing.njk" %}',
      {},
      {
        noThrow: true
      },
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(/template not found: missing.njk/);
      }
    );

  });

  it('should fail silently on missing templates if requested', function() {
    equal('hello world {% include "missing.njk" ignore missing %}',
      'hello world ');

    equal('hello world {% include "missing.njk" ignore missing %}',
      {
        name: 'thedude'
      },
      'hello world ');

  });

  /**
   * This test checks that this issue is resolved: http://stackoverflow.com/questions/21777058/loop-index-in-included-nunjucks-file
   */
  it('should have access to "loop" inside an include', function() {
    equal('{% for item in [1,2,3] %}{% include "include-in-loop.njk" %}{% endfor %}',
      '1,0,true\n2,1,false\n3,2,false\n');

    equal('{% for k,v in items %}{% include "include-in-loop.njk" %}{% endfor %}',
      {
        items: {
          a: 'A',
          b: 'B'
        }
      },
      '1,0,true\n2,1,false\n');

  });

  it('should maintain nested scopes', function() {
    equal(
      '{% for i in [1,2] %}' +
      '{% for i in [3,4] %}{{ i }}{% endfor %}' +
      '{{ i }}{% endfor %}',
      '341342');

  });

  it('should allow blocks in for loops', function() {
    equal(
      '{% extends "base2.njk" %}' +
      '{% block item %}hello{{ item }}{% endblock %}',
      'hello1hello2');

  });

  it('should make includes inherit scope', function() {
    equal(
      '{% for item in [1,2] %}' +
      '{% include "item.njk" %}' +
      '{% endfor %}',
      'showing 1showing 2');

  });

  it('should compile a set block', function() {
    equal('{% set username = "foo" %}{{ username }}',
      {
        username: 'james'
      },
      'foo');

    equal('{% set x, y = "foo" %}{{ x }}{{ y }}',
      'foofoo');

    equal('{% set x = 1 + 2 %}{{ x }}',
      '3');

    equal('{% for i in [1] %}{% set foo=1 %}{% endfor %}{{ foo }}',
      {
        foo: 2
      },
      '2');

    equal('{% include "set.njk" %}{{ foo }}',
      {
        foo: 'bar'
      },
      'bar');

    equal('{% set username = username + "pasta" %}{{ username }}',
      {
        username: 'basta'
      },
      'bastapasta');

    // `set` should only set within its current scope
    equal(
      '{% for i in [1] %}{% set val=5 %}{% endfor %}' +
      '{{ val }}',
      '');

    equal(
      '{% for i in [1,2,3] %}' +
      '{% if not val %}{% set val=5 %}{% endif %}' +
      '{% set val=val+1 %}{{ val }}' +
      '{% endfor %}' +
      'afterwards: {{ val }}',
      '678afterwards: ');

    // however, like Python, if a variable has been set in an
    // above scope, any other set should correctly resolve to
    // that frame
    equal(
      '{% set val=1 %}' +
      '{% for i in [1] %}{% set val=5 %}{% endfor %}' +
      '{{ val }}',
      '5');

    equal(
      '{% set val=5 %}' +
      '{% for i in [1,2,3] %}' +
      '{% set val=val+1 %}{{ val }}' +
      '{% endfor %}' +
      'afterwards: {{ val }}',
      '678afterwards: 8');

  });

  it('should compile set with frame references', function() {
    equal('{% set username = user.name %}{{ username }}',
      {
        user: {
          name: 'james'
        }
      },
      'james');

  });

  it('should compile set assignments of the same variable', function() {
    equal(
      '{% set x = "hello" %}' +
      '{% if false %}{% set x = "world" %}{% endif %}' +
      '{{ x }}',
      'hello');

    equal(
      '{% set x = "blue" %}' +
      '{% if true %}{% set x = "green" %}{% endif %}' +
      '{{ x }}',
      'green');

  });

  it('should compile block-set', function() {
    equal(
      '{% set block_content %}{% endset %}' +
      '{{ block_content }}',
      ''
    );

    /**
     * Capture blocks inside macros were printing to the main buffer instead of
     * the temporary one, see https://github.com/mozilla/nunjucks/issues/914.
     **/
    equal(
      '{%- macro foo(bar) -%}' +
      '{%- set test -%}foo{%- endset -%}' +
      '{{ bar }}{{ test }}' +
      '{%- endmacro -%}' +
      '{{ foo("bar") }}',
      'barfoo'
    );

    equal(
      '{% set block_content %}test string{% endset %}' +
      '{{ block_content }}',
      'test string'
    );

    equal(
      '{% set block_content %}' +
      '{% for item in [1, 2, 3] %}' +
      '{% include "item.njk" %} ' +
      '{% endfor %}' +
      '{% endset %}' +
      '{{ block_content }}',
      'showing 1 showing 2 showing 3 '
    );

    equal(
      '{% set block_content %}' +
      '{% set inner_block_content %}' +
      '{% for i in [1, 2, 3] %}' +
      'item {{ i }} ' +
      '{% endfor %}' +
      '{% endset %}' +
      '{% for i in [1, 2, 3] %}' +
      'inner {{i}}: "{{ inner_block_content }}" ' +
      '{% endfor %}' +
      '{% endset %}' +
      '{{ block_content | safe }}',
      'inner 1: "item 1 item 2 item 3 " ' +
      'inner 2: "item 1 item 2 item 3 " ' +
      'inner 3: "item 1 item 2 item 3 " '
    );

    equal(
      '{% set x,y,z %}' +
      'cool' +
      '{% endset %}' +
      '{{ x }} {{ y }} {{ z }}',
      'cool cool cool'
    );

  });

  it('should compile block-set wrapping an inherited block', function() {
    equal(
      '{% extends "base-set-wraps-block.njk" %}' +
      '{% block somevar %}foo{% endblock %}',
      'foo\n'
    );
  });

  it('should throw errors', function() {
    render('{% from "import.njk" import boozle %}',
      {},
      {
        noThrow: true
      },
      function(err) {
        expect(String(err)).toMatch(/cannot import 'boozle'/);
      });

  });

  it('should allow custom tag compilation', function() {
    function TestExtension() {
      this.tags = ['test'];

      this.parse = function(parser, nodes) {
        var content;
        var tag;
        parser.advanceAfterBlockEnd();

        content = parser.parseUntilBlocks('endtest');
        tag = new nodes.CallExtension(this, 'run', null, [content]);
        parser.advanceAfterBlockEnd();

        return tag;
      };

      this.run = function(context, content) {
        // Reverse the string
        return content().split('').reverse().join('');
      };
    }

    equal('{% test %}123456789{% endtest %}', null,
      { extensions: { TestExtension: new TestExtension() } },
      '987654321');

  });

  it('should allow custom tag compilation without content', function() {
    function TestExtension() {
      // jshint validthis: true
      this.tags = ['test'];

      this.parse = function(parser, nodes) {
        var tok = parser.nextToken();
        var args = parser.parseSignature(null, true);
        parser.advanceAfterBlockEnd(tok.value);

        return new nodes.CallExtension(this, 'run', args, null);
      };

      this.run = function(context, arg1) {
        // Reverse the string
        return arg1.split('').reverse().join('');
      };
    }

    equal('{% test "123456" %}', null,
      { extensions: { TestExtension: new TestExtension() } },
      '654321');

  });

  it('should allow complicated custom tag compilation', function() {
    function TestExtension() {
      // jshint validthis: true
      this.tags = ['test'];

      /* normally this is automatically done by Environment */
      this._name = TestExtension;

      this.parse = function(parser, nodes, lexer) {
        var body;
        var intermediate = null;

        parser.advanceAfterBlockEnd();

        body = parser.parseUntilBlocks('intermediate', 'endtest');

        if (parser.skipSymbol('intermediate')) {
          parser.skip(lexer.TOKEN_BLOCK_END);
          intermediate = parser.parseUntilBlocks('endtest');
        }

        parser.advanceAfterBlockEnd();

        return new nodes.CallExtension(this, 'run', null, [body, intermediate]);
      };

      this.run = function(context, body, intermediate) {
        var output = body().split('').join(',');
        if (intermediate) {
          // Reverse the string.
          output += intermediate().split('').reverse().join('');
        }
        return output;
      };
    }

    equal('{% test %}abcdefg{% endtest %}', null,
      { extensions: { TestExtension: new TestExtension() } },
      'a,b,c,d,e,f,g');

    equal('{% test %}abcdefg{% intermediate %}second half{% endtest %}',
      null,
      { extensions: { TestExtension: new TestExtension() } },
      'a,b,c,d,e,f,gflah dnoces');

  });

  it('should allow custom tag with args compilation', function() {
    var opts;

    function TestExtension() {
      // jshint validthis: true
      this.tags = ['test'];

      /* normally this is automatically done by Environment */
      this._name = TestExtension;

      this.parse = function(parser, nodes) {
        let tok = parser.nextToken();

        // passing true makes it tolerate when no args exist
        let args = parser.parseSignature(true);
        parser.advanceAfterBlockEnd(tok.value);

        let body = parser.parseUntilBlocks('endtest');
        parser.advanceAfterBlockEnd();

        return new nodes.CallExtension(this, 'run', args, [body]);
      };

      this.run = function(context, prefix, kwargs, body) {
        var output;
        if (typeof prefix === 'function') {
          body = prefix;
          prefix = '';
          kwargs = {};
        } else if (typeof kwargs === 'function') {
          body = kwargs;
          kwargs = {};
        }

        output = prefix + body().split('').reverse().join('');
        if (kwargs.cutoff) {
          output = output.slice(0, kwargs.cutoff);
        }

        return output;
      };
    }

    opts = {
      extensions: {
        TestExtension: new TestExtension()
      }
    };

    equal(
      '{% test %}foobar{% endtest %}', null, opts,
      'raboof');

    equal(
      '{% test("biz") %}foobar{% endtest %}', null, opts,
      'bizraboof');

    equal(
      '{% test("biz", cutoff=5) %}foobar{% endtest %}', null, opts,
      'bizra');

  });

  // https://github.com/mozilla/nunjucks/issues/158
  it('should support custom tags that take no arguments', function() {
    var opts;

    function ScriptExtension() {
      this.tags = ['script'];
      this.parse = function(parser, nodes) {
        let tok = parser.nextToken();

        // parseSignature(null, true) tolerates a tag invoked with no args
        let args = parser.parseSignature(true, true);
        parser.advanceAfterBlockEnd(tok.value);

        let body = parser.parseUntilBlocks('endscript');
        parser.advanceAfterBlockEnd();

        return new nodes.CallExtension(this, 'run', args, [body]);
      };
      this.run = function(context, body) {
        return 'SCRIPT[' + body() + ']';
      };
    }

    opts = {
      extensions: {
        ScriptExtension: new ScriptExtension()
      }
    };

    // empty body — the exact case from the issue
    equal('{% script %}{% endscript %}', null, opts, 'SCRIPT[]');
    // non-empty body
    equal('{% script %}hello{% endscript %}', null, opts, 'SCRIPT[hello]');

  });

  it('should support custom tags with no end block', function() {
    var opts;

    function GreetExtension() {
      this.tags = ['greet'];
      this.parse = function(parser, nodes) {
        let tok = parser.nextToken();
        let args = parser.parseSignature(true, true);
        parser.advanceAfterBlockEnd(tok.value);

        // No parseUntilBlocks / no content args: a standalone tag.
        return new nodes.CallExtension(this, 'run', args, null);
      };
      this.run = function(context, name) {
        return 'Hello ' + name + '!';
      };
    }

    opts = {
      extensions: {
        GreetExtension: new GreetExtension()
      }
    };

    equal('{% greet %}', null, opts, 'Hello undefined!');

  });

  it('should support async custom tags (CallExtensionAsync)', function() {
    var opts;

    function AsyncExtension() {
      this.tags = ['arev'];
      this.parse = function(parser, nodes) {
        let tok = parser.nextToken();
        let args = parser.parseSignature(true, true);
        parser.advanceAfterBlockEnd(tok.value);
        let body = parser.parseUntilBlocks('endarev');
        parser.advanceAfterBlockEnd();

        return new nodes.CallExtensionAsync(this, 'run', args, [body]);
      };
      this.run = function(context, body, callback) {
        // Resolve on a later tick to exercise the async boundary.
        setTimeout(function() {
          body(function(err, content) {
            callback(null, content.split('').reverse().join(''));
          });
        });
      };
    }

    opts = {
      extensions: {
        AsyncExtension: new AsyncExtension()
      }
    };

    equal('{% arev %}abcdef{% endarev %}', null, opts, 'fedcba');

  });

  it('should support async custom tags with no end block', function() {
    var opts;

    function AsyncGreetExtension() {
      this.tags = ['agreet'];
      this.parse = function(parser, nodes) {
        let tok = parser.nextToken();
        let args = parser.parseSignature(true, true);
        parser.advanceAfterBlockEnd(tok.value);

        // Async AND no end block: no content args, callback-style run.
        return new nodes.CallExtensionAsync(this, 'run', args, null);
      };
      this.run = function(...args) {
        let callback = args.pop();
        let [, name] = args;
        setTimeout(function() {
          callback(null, 'Hello ' + name + '!');
        });
      };
    }

    opts = {
      extensions: {
        AsyncGreetExtension: new AsyncGreetExtension()
      }
    };

    equal('{% agreet %}', null, opts, 'Hello undefined!');

  });

  it('should autoescape by default', function() {
    equal('{{ foo }}', {
      foo: '"\'<>&'
    }, '&quot;&#39;&lt;&gt;&amp;');
  });

  it('should autoescape if autoescape is on', function() {
    equal(
      '{{ foo }}',
      { foo: '"\'<>&' },
      { autoescape: true },
      '&quot;&#39;&lt;&gt;&amp;');

    equal('{{ foo|reverse }}',
      { foo: '"\'<>&' },
      { autoescape: true },
      '&amp;&gt;&lt;&#39;&quot;');

    equal(
      '{{ foo|reverse|safe }}',
      { foo: '"\'<>&' },
      { autoescape: true },
      '&><\'"');

    equal(
      '{{ foo }}',
      { foo: null },
      { autoescape: true },
      '');

    equal(
      '{{ foo }}',
      { foo: ['<p>foo</p>'] },
      { autoescape: true },
      '&lt;p&gt;foo&lt;/p&gt;');

    equal(
      '{{ foo }}',
      { foo: { toString: function() { return '<p>foo</p>'; } } },
      { autoescape: true },
      '&lt;p&gt;foo&lt;/p&gt;');

    equal('{{ foo | safe }}',
      { foo: null },
      { autoescape: true },
      '');

    equal(
      '{{ foo | safe }}',
      { foo: '<p>foo</p>' },
      { autoescape: true },
      '<p>foo</p>');

    equal(
      '{{ foo | safe }}',
      { foo: ['<p>foo</p>'] },
      { autoescape: true },
      '<p>foo</p>');

    equal(
      '{{ foo | safe }}',
      { foo: { toString: function() { return '<p>foo</p>'; } } },
      { autoescape: true },
      '<p>foo</p>');

  });

  it('should not autoescape safe strings', function() {
    equal(
      '{{ foo|safe }}',
      { foo: '"\'<>&' },
      { autoescape: true },
      '"\'<>&');

  });

  it('should not autoescape macros', function() {
    render(
      '{% macro foo(x, y) %}{{ x }} and {{ y }}{% endmacro %}' +
      '{{ foo("<>&", "<>") }}',
      null,
      {
        autoescape: true
      },
      function(err, res) {
        expect(res).toBe('&lt;&gt;&amp; and &lt;&gt;');
      }
    );

    render(
      '{% macro foo(x, y) %}{{ x|safe }} and {{ y }}{% endmacro %}' +
      '{{ foo("<>&", "<>") }}',
      null,
      {
        autoescape: true
      },
      function(err, res) {
        expect(res).toBe('<>& and &lt;&gt;');
      }
    );

  });

  it('should not autoescape super()', function() {
    render(
      '{% extends "base3.njk" %}' +
      '{% block block1 %}{{ super() }}{% endblock %}',
      null,
      {
        autoescape: true
      },
      function(err, res) {
        expect(res).toBe('<b>Foo</b>');
      }
    );

  });

  it('should autoescape backslashes', function() {
    equal(
      '{{ foo }}',
      { foo: 'foo \\\' bar' },
      { autoescape: true },
      'foo &#92;&#39; bar');

  });

  it('should not autoescape when extension set false', function() {
    function TestExtension() {
      // jshint validthis: true
      this.tags = ['test'];

      this.autoescape = false;

      this.parse = function(parser, nodes) {
        var tok = parser.nextToken();
        var args = parser.parseSignature(null, true);
        parser.advanceAfterBlockEnd(tok.value);
        return new nodes.CallExtension(this, 'run', args, null);
      };

      this.run = function() {
        // Reverse the string
        return '<b>Foo</b>';
      };
    }

    render(
      '{% test "123456" %}',
      null,
      {
        extensions: { TestExtension: new TestExtension() },
        autoescape: true
      },
      function(err, res) {
        expect(res).toBe('<b>Foo</b>');
      }
    );

  });

  it('should pass context as this to filters', function() {
    render(
      '{{ foo | hallo }}',
      { foo: 1, bar: 2 },
      {
        filters: {
          hallo: function(foo) {
            return foo + this.lookup('bar');
          }
        }
      },
      function(err, res) {
        expect(res).toBe('3');
      }
    );

  });

  it('should render regexs', function() {
    equal('{{ r/name [0-9] \\// }}', {}, { autoescape: false },
      '/name [0-9] \\//');

    equal('{{ r/x/gi }}',
      '/x/gi');

  });

  it('should throw an error when {% call %} is passed an object that is not a function', function() {
    render(
      '{% call foo() %}{% endcall %}',
      {foo: 'bar'},
      {noThrow: true},
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(/Unable to call `\w+`, which is not a function/);
      });

  });

  it('should throw an error when including a file that calls an undefined macro', function() {
    render(
      '{% include "undefined-macro.njk" %}',
      {},
      {
        noThrow: true
      },
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(/Unable to call `\w+`, which is undefined or falsey/);
      }
    );

  });

  it('should throw an error when including a file that calls an undefined macro even inside {% if %} tag', function() {
    render(
      '{% if true %}{% include "undefined-macro.njk" %}{% endif %}',
      {},
      {
        noThrow: true
      },
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(/Unable to call `\w+`, which is undefined or falsey/);
      }
    );

  });

  it('should throw an error when including a file that imports macro that calls an undefined macro', function() {
    render(
      '{% include "import-macro-call-undefined-macro.njk" %}',
      { list: [1, 2, 3] },
      { noThrow: true },
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(/Unable to call `\w+`, which is undefined or falsey/);
      }
    );

  });


  it('should control whitespaces correctly', function() {
    equal(
      '{% if true -%}{{"hello"}} {{"world"}}{% endif %}',
      'hello world');

    equal(
      '{% if true -%}{% if true %} {{"hello"}} {{"world"}}'
      + '{% endif %}{% endif %}',
      ' hello world');

    equal(
      '{% if true -%}{# comment #} {{"hello"}}{% endif %}',
      ' hello');

  });

  it('should control expression whitespaces correctly', function() {
    equal(
      'Well, {{- \' hello, \' -}} my friend',
      'Well, hello, my friend'
    );

    equal(' {{ 2 + 2 }} ', ' 4 ');

    equal(' {{-2 + 2 }} ', '4 ');

    equal(' {{ -2 + 2 }} ', ' 0 ');

    equal(' {{ 2 + 2 -}} ', ' 4');

  });

  it('should get right value when macro parameter conflict with global macro name', function() {
    render(
      '{# macro1 and macro2 definition #}' +
      '{% macro macro1() %}' +
      '{% endmacro %}' +
      '' +
      '{% macro macro2(macro1="default") %}' +
      '{{macro1}}' +
      '{% endmacro %}' +
      '' +
      '{# calling macro2 #}' +
      '{{macro2("this should be outputted") }}', {}, {}, function(err, res) {
        expect(res.trim()).toEqual('this should be outputted');
      });

  });

  it('should get right value when macro include macro', function() {
    render(
      '{# macro1 and macro2 definition #}' +
      '{% macro macro1() %} foo' +
      '{% endmacro %}' +
      '' +
      '{% macro macro2(text="default") %}' +
      '{{macro1()}}' +
      '{% endmacro %}' +
      '' +
      '{# calling macro2 #}' +
      '{{macro2("this should not be outputted") }}', {}, {}, function(err, res) {
        expect(res.trim()).toEqual('foo');
      });

  });

  it('should allow access to outer scope in call blocks', function() {
    render(
      '{% macro inside() %}' +
      '{{ caller() }}' +
      '{% endmacro %}' +
      '{% macro outside(var) %}' +
      '{{ var }}\n' +
      '{% call inside() %}' +
      '{{ var }}' +
      '{% endcall %}' +
      '{% endmacro %}' +
      '{{ outside("foobar") }}', {}, {}, function(err, res) {
        expect(res.trim()).toEqual('foobar\nfoobar');
      });

  });

  it('should not leak scope from call blocks to parent', function() {
    render(
      '{% set var = "expected" %}' +
      '{% macro inside() %}' +
      '{% set var = "incorrect-value" %}' +
      '{{ caller() }}' +
      '{% endmacro %}' +
      '{% macro outside() %}' +
      '{% call inside() %}' +
      '{% endcall %}' +
      '{% endmacro %}' +
      '{{ outside() }}' +
      '{{ var }}', {}, {}, function(err, res) {
        expect(res.trim()).toEqual('expected');
      });

  });


  it('should import template objects', function() {
    var tmpl = new Template('{% macro foo() %}Inside a macro{% endmacro %}' +
      '{% set bar = "BAZ" %}');

    equal(
      '{% import tmpl as imp %}' +
      '{{ imp.foo() }} {{ imp.bar }}',
      {
        tmpl: tmpl
      },
      'Inside a macro BAZ');

    equal(
      '{% from tmpl import foo as baz, bar %}' +
      '{{ bar }} {{ baz() }}',
      {
        tmpl: tmpl
      },
      'BAZ Inside a macro');

  });

  it('should inherit template objects', function() {
    var tmpl = new Template('Foo{% block block1 %}Bar{% endblock %}' +
      '{% block block2 %}Baz{% endblock %}Whizzle');

    equal('hola {% extends tmpl %} fizzle mumble',
      {
        tmpl: tmpl
      },
      'FooBarBazWhizzle');

    equal(
      '{% extends tmpl %}' +
      '{% block block1 %}BAR{% endblock %}' +
      '{% block block2 %}BAZ{% endblock %}',
      {
        tmpl: tmpl
      },
      'FooBARBAZWhizzle');

  });

  it('should include template objects', function() {
    var tmpl = new Template('FooInclude {{ name }}');

    equal('hello world {% include tmpl %}',
      {
        name: 'thedude',
        tmpl: tmpl
      },
      'hello world FooInclude thedude');

  });

  it('should throw an error when invalid expression whitespaces are used', function() {
    render(
      ' {{ 2 + 2- }}',
      {},
      {
        noThrow: true
      },
      function(err, res) {
        expect(res).toBe(undefined);
        expect(String(err)).toMatch(/unexpected token: }}/);
      }
    );

  });
});

describe('the filter tag', function() {
  it('should apply the title filter to the body', function() {
    equal('{% filter title %}may the force be with you{% endfilter %}',
      'May The Force Be With You');
  });

  it('should apply the replace filter to the body', function() {
    equal('{% filter replace("force", "forth") %}may the force be with you{% endfilter %}',
      'may the forth be with you');
  });

  it('should work with variables in the body', function() {
    equal('{% set foo = "force" %}{% filter replace("force", "forth") %}may the {{ foo }} be with you{% endfilter %}',
      'may the forth be with you');
  });

  it('should work with blocks in the body', function() {
    equal(
      '{% extends "filter-block.html" %}' +
      '{% block block1 %}force{% endblock %}',
      'may the forth be with you\n');
  });
});
