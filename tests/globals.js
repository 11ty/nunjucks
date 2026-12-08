import nunjucks from '../index.js';
import { render, equal } from './util.js';

const {Environment} = nunjucks;

describe('global', function() {
  it('should have range', function() {
    equal('{% for i in range(0, 10) %}{{ i }}{% endfor %}', '0123456789');
    equal('{% for i in range(10) %}{{ i }}{% endfor %}', '0123456789');
    equal('{% for i in range(5, 10) %}{{ i }}{% endfor %}', '56789');
    equal('{% for i in range(-2, 0) %}{{ i }}{% endfor %}', '-2-1');
    equal('{% for i in range(5, 10, 2) %}{{ i }}{% endfor %}', '579');
    equal('{% for i in range(5, 10, 2.5) %}{{ i }}{% endfor %}', '57.5');
    equal('{% for i in range(5, 10, 2.5) %}{{ i }}{% endfor %}', '57.5');

    equal('{% for i in range(10, 5, -1) %}{{ i }}{% endfor %}', '109876');
    equal('{% for i in range(10, 5, -2.5) %}{{ i }}{% endfor %}', '107.5');

  });

  it('should have cycler', function() {
    equal(
      '{% set cls = cycler("odd", "even") %}' +
      '{{ cls.next() }}' +
      '{{ cls.next() }}' +
      '{{ cls.next() }}',
      'oddevenodd');

    equal(
      '{% set cls = cycler("odd", "even") %}' +
      '{{ cls.next() }}' +
      '{{ cls.reset() }}' +
      '{{ cls.next() }}',
      'oddodd');

    equal(
      '{% set cls = cycler("odd", "even") %}' +
      '{{ cls.next() }}' +
      '{{ cls.next() }}' +
      '{{ cls.current }}',
      'oddeveneven');

  });

  it('should have joiner', function() {
    equal(
      '{% set comma = joiner() %}' +
      'foo{{ comma() }}bar{{ comma() }}baz{{ comma() }}',
      'foobar,baz,');

    equal(
      '{% set pipe = joiner("|") %}' +
      'foo{{ pipe() }}bar{{ pipe() }}baz{{ pipe() }}',
      'foobar|baz|');

  });

  it('should allow addition of globals', function() {
    var env = new Environment();

    env.addGlobal('hello', function(arg1) {
      return 'Hello ' + arg1;
    });

    equal('{{ hello("World!") }}', 'Hello World!', env);

  });

  it('should allow chaining of globals', function() {
    var env = new Environment();

    env.addGlobal('hello', function(arg1) {
      return 'Hello ' + arg1;
    }).addGlobal('goodbye', function(arg1) {
      return 'Goodbye ' + arg1;
    });

    equal('{{ hello("World!") }}', 'Hello World!', env);
    equal('{{ goodbye("World!") }}', 'Goodbye World!', env);

  });

  it('should allow getting of globals', function() {
    var env = new Environment();
    var hello = function(arg1) {
      return 'Hello ' + arg1;
    };

    env.addGlobal('hello', hello);

    expect(env.getGlobal('hello')).toBe(hello);

  });

  it('should allow getting boolean globals', function() {
    var env = new Environment();
    var hello = false;

    env.addGlobal('hello', hello);

    expect(env.getGlobal('hello')).toBe(hello);

  });

  it('should fail on getting non-existent global', function() {
    var env = new Environment();

    // Using this format instead of .withArgs since env.getGlobal uses 'this'
    expect(function() {
      env.getGlobal('hello');
    }).toThrow();

  });

  it('should pass context as this to global functions', function() {
    var env = new Environment();

    env.addGlobal('hello', function() {
      return 'Hello ' + this.lookup('user');
    });

    equal('{{ hello() }}', {
      user: 'James'
    }, 'Hello James', env);
  });

  it('should be exclusive to each environment', function() {
    var env = new Environment();
    var env2;

    env.addGlobal('hello', 'konichiwa');
    env2 = new Environment();

    // Using this format instead of .withArgs since env2.getGlobal uses 'this'
    expect(function() {
      env2.getGlobal('hello');
    }).toThrow();

  });

  it('should return errors from globals', async function() {
    var env = new Environment();

    env.addGlobal('err', function() {
      throw new Error('Global error');
    });

    await expect(render('{{ err() }}', null, {}, env)).rejects.toThrow('Global error');
  });
});
