import { legacyExtend } from './object.js';
import * as parser from './parser.js';
import * as transformer from './transformer.js';
import * as nodes from './nodes.js';
import { TemplateError } from './lib.js';
import { Frame } from './runtime.js';

// Reads `awaited` right after assignment, so nested or concurrent calls can't interleave with it.
const AWAIT_IF_THENABLE = 'awaited && typeof awaited.then === "function" ? await awaited : awaited';

// These are all the same for now, but shouldn't be passed straight
// through
const compareOps = {
  '==': '==',
  '===': '===',
  '!=': '!=',
  '!==': '!==',
  '<': '<',
  '>': '>',
  '<=': '<=',
  '>=': '>='
};

class Compiler {
  static extend(name, props) {
    return legacyExtend(this, name, props);
  }

  constructor(templateName, throwOnUndefined) {
    this.templateName = templateName;
    this.code = '';
    this.lastId = 0;
    this.buffer = null;
    this.bufferStack = [];
    this._scopeClosers = '';
    this.inBlock = false;
    this.throwOnUndefined = throwOnUndefined;
  }

  fail(msg, lineno, colno) {
    if (lineno !== undefined) {
      lineno += 1;
    }
    if (colno !== undefined) {
      colno += 1;
    }

    throw new TemplateError(msg, lineno, colno);
  }

  _pushBuffer() {
    const id = this._tmpid();
    this.bufferStack.push(this.buffer);
    this.buffer = id;
    this._emit(`var ${this.buffer} = "";`);
    return id;
  }

  _popBuffer() {
    this.buffer = this.bufferStack.pop();
  }

  _emit(code) {
    this.code += code;
  }

  _emitLine(code) {
    this._emit(code + '\n');
  }

  _emitLines(...lines) {
    lines.forEach((line) => this._emitLine(line));
  }

  _emitFuncBegin(node, name) {
    this.buffer = 'output';
    this._scopeClosers = '';
    // Render functions are async: async work is awaited inline rather than
    // threaded through callbacks, and the rendered string is returned.
    this._emitLine(`async function ${name}(env, context, frame, runtime) {`);
    // The root has no useful position, so it starts at 0 and the error shows no line.
    const isRoot = node instanceof nodes.Root;
    this._emitLine(`var lineno = ${isRoot ? 0 : node.lineno + 1};`);
    this._emitLine(`var colno = ${isRoot ? 0 : node.colno + 1};`);
    this._emitLine('var awaited;');
    this._emitLine(`var ${this.buffer} = "";`);
    this._emitLine('try {');
  }

  // Track the 1-based position at runtime for `runtime.handleError`, as a comma-expression prefix.
  _position(node) {
    return `lineno = ${node.lineno + 1}, colno = ${node.colno + 1}`;
  }

  _emitFuncEnd(noReturn) {
    if (!noReturn) {
      this._emitLine('return ' + this.buffer + ';');
    }

    this._emitLine('} catch (e) {');
    this._emitLine(`  throw runtime.handleError(e, lineno, colno, ${this._templateName()});`);
    this._emitLine('}');
    this._emitLine('}');
    this.buffer = null;
  }

  // The scope-level machinery is a no-op under async/await: there are no
  // nested continuation callbacks to close. Kept so call sites don't change.
  _addScopeLevel() {}

  _closeScopeLevels() {}

  _withScopedSyntax(func) {
    func.call(this);
  }

  _tmpid() {
    this.lastId++;
    return 't_' + this.lastId;
  }

  _templateName() {
    return this.templateName == null ? 'undefined' : JSON.stringify(this.templateName);
  }

  _compileChildren(node, frame) {
    node.children.forEach((child) => {
      this.compile(child, frame);
    });
  }

  _compileAggregate(node, frame, startChar, endChar) {
    if (startChar) {
      this._emit(startChar);
    }

    node.children.forEach((child, i) => {
      if (i > 0) {
        this._emit(',');
      }

      this.compile(child, frame);
    });

    if (endChar) {
      this._emit(endChar);
    }
  }

  _compileExpression(node, frame) {
    // TODO: I'm not really sure if this type check is worth it or
    // not.
    this.assertType(
      node,
      nodes.Literal,
      nodes.Symbol,
      nodes.Group,
      nodes.Array,
      nodes.Dict,
      nodes.FunCall,
      nodes.Caller,
      nodes.Filter,
      nodes.LookupVal,
      nodes.Compare,
      nodes.InlineIf,
      nodes.In,
      nodes.Is,
      nodes.And,
      nodes.Or,
      nodes.Not,
      nodes.Add,
      nodes.Concat,
      nodes.Sub,
      nodes.Mul,
      nodes.Div,
      nodes.FloorDiv,
      nodes.Mod,
      nodes.Pow,
      nodes.Neg,
      nodes.Pos,
      nodes.Compare,
      nodes.NodeList
    );
    this.compile(node, frame);
  }

  assertType(node, ...types) {
    if (!types.some(t => node instanceof t)) {
      this.fail(`assertType: invalid type: ${node.typename}`, node.lineno, node.colno);
    }
  }

  // Render a body into a fresh buffer through a continuation so that any
  // asynchronous work it contains resolves before the buffer is consumed.
  // A scope level is added, so code emitted after this call is nested in the
  // continuation. Returns the buffer id holding the fully-rendered content.
  //
  // This is the shared primitive that lets synchronous, value-consuming tags
  // (paired extensions, {% set %}/{% filter %} capture blocks) contain async
  // children: the body is rendered up front, then handed over as a plain
  // string rather than via a thunk that would return before async completes.
  _renderToBuffer(node, frame) {
    const id = this._tmpid();
    this._emitLine(`var ${id} = "";`);

    const prevBuffer = this.buffer;
    this.buffer = id;
    this.compile(node, frame);
    this.buffer = prevBuffer;

    return id;
  }

  compileCallExtension(node, frame, async) {
    var args = node.args;
    var contentArgs = node.contentArgs;
    var autoescape = typeof node.autoescape === 'boolean' ? node.autoescape : true;

    // Pre-render each content body (awaiting any async work) into a buffer so
    // the extension receives a thunk that simply returns the finished string.
    const bufferIds = contentArgs.map(
      (arg) => (arg ? this._renderToBuffer(arg, frame) : null));

    this._emit(`${this.buffer} += runtime.suppressValue(`);

    if (async) {
      // Async extensions take a trailing callback; await it through a promise.
      this._emit(`await runtime.awaitExtension(env.getExtension("${node.extName}"), "${node.prop}", [context`);
    } else {
      this._emit(`env.getExtension("${node.extName}")["${node.prop}"](context`);
    }

    if (args) {
      if (!(args instanceof nodes.NodeList)) {
        this.fail('compileCallExtension: arguments must be a NodeList, ' +
          'use `parser.parseSignature`');
      }

      args.children.forEach((arg) => {
        // Tag arguments are passed normally to the call. Note that keyword
        // arguments are turned into a single js object as the last argument.
        if(arg) {
          this._emit(',');
          this._compileExpression(arg, frame);
        }
      });
    }

    contentArgs.forEach((arg, i) => {
      this._emit(',');
      if (arg) {
        this._emit(
          `function(cb) { if(cb) { cb(null, ${bufferIds[i]}); } return ${bufferIds[i]}; }`);
      } else {
        this._emit('null');
      }
    });

    if (async) {
      this._emit('])');
    } else {
      this._emit(')');
    }

    this._emit(`, ${autoescape} && env.opts.autoescape);\n`);
  }

  compileCallExtensionAsync(node, frame) {
    this.compileCallExtension(node, frame, true);
  }

  compileNodeList(node, frame) {
    this._compileChildren(node, frame);
  }

  compileLiteral(node) {
    if (typeof node.value === 'string') {
      this._emit(JSON.stringify(node.value));
    } else if (node.value === null) {
      this._emit('null');
    } else {
      this._emit(node.value.toString());
    }
  }

  compileSymbol(node, frame) {
    var name = node.value;
    var v = frame.lookup(name);

    if (v) {
      this._emit(v);
    } else {
      this._emit('runtime.contextOrFrameLookup(' +
        'context, frame, "' + name + '")');
    }
  }

  compileGroup(node, frame) {
    this._compileAggregate(node, frame, '(', ')');
  }

  compileArray(node, frame) {
    this._compileAggregate(node, frame, '[', ']');
  }

  compileDict(node, frame) {
    this._compileAggregate(node, frame, '{', '}');
  }

  compilePair(node, frame) {
    var key = node.key;
    var val = node.value;

    if (key instanceof nodes.Symbol) {
      key = new nodes.Literal(key.lineno, key.colno, key.value);
    } else if (!(key instanceof nodes.Literal &&
      typeof key.value === 'string')) {
      this.fail('compilePair: Dict keys must be strings or names',
        key.lineno,
        key.colno);
    }

    // A computed `["__proto__"]` key makes an own property instead of setting the prototype.
    if (key.value === '__proto__') {
      this._emit('[');
      this.compile(key, frame);
      this._emit(']');
    } else {
      this.compile(key, frame);
    }
    this._emit(': ');
    this._compileExpression(val, frame);
  }

  compileInlineIf(node, frame) {
    this._emit('(');
    this.compile(node.cond, frame);
    this._emit('?');
    this.compile(node.body, frame);
    this._emit(':');
    if (node.else_ !== null) {
      this.compile(node.else_, frame);
    } else {
      this._emit('""');
    }
    this._emit(')');
  }

  compileIn(node, frame) {
    this._emit('runtime.inOperator(');
    this.compile(node.left, frame);
    this._emit(',');
    this.compile(node.right, frame);
    this._emit(')');
  }

  compileIs(node, frame) {
    // first, we need to try to get the name of the test function, if it's a
    // callable (i.e., has args) and not a symbol.
    var right = node.right.name
      ? node.right.name.value
      // otherwise go with the symbol value
      : node.right.value;
    this._emit('env.getTest("' + right + '").call(context, ');
    this.compile(node.left, frame);
    // compile the arguments for the callable if they exist
    if (node.right.args) {
      this._emit(',');
      this.compile(node.right.args, frame);
    }
    this._emit(') === true');
  }

  _binOpEmitter(node, frame, str) {
    this.compile(node.left, frame);
    this._emit(str);
    this.compile(node.right, frame);
  }

  // ensure concatenation instead of addition
  // by adding empty string in between
  compileOr(node, frame) {
    return this._binOpEmitter(node, frame, ' || ');
  }

  compileAnd(node, frame) {
    return this._binOpEmitter(node, frame, ' && ');
  }

  compileAdd(node, frame) {
    return this._binOpEmitter(node, frame, ' + ');
  }

  compileConcat(node, frame) {
    return this._binOpEmitter(node, frame, ' + "" + ');
  }

  compileSub(node, frame) {
    return this._binOpEmitter(node, frame, ' - ');
  }

  compileMul(node, frame) {
    return this._binOpEmitter(node, frame, ' * ');
  }

  compileDiv(node, frame) {
    return this._binOpEmitter(node, frame, ' / ');
  }

  compileMod(node, frame) {
    return this._binOpEmitter(node, frame, ' % ');
  }

  compileNot(node, frame) {
    this._emit('!');
    this.compile(node.target, frame);
  }

  compileFloorDiv(node, frame) {
    this._emit('Math.floor(');
    this.compile(node.left, frame);
    this._emit(' / ');
    this.compile(node.right, frame);
    this._emit(')');
  }

  compilePow(node, frame) {
    this._emit('Math.pow(');
    this.compile(node.left, frame);
    this._emit(', ');
    this.compile(node.right, frame);
    this._emit(')');
  }

  compileNeg(node, frame) {
    this._emit('-');
    this.compile(node.target, frame);
  }

  compilePos(node, frame) {
    this._emit('+');
    this.compile(node.target, frame);
  }

  compileCompare(node, frame) {
    this.compile(node.expr, frame);

    node.ops.forEach((op) => {
      this._emit(` ${compareOps[op.type]} `);
      this.compile(op.expr, frame);
    });
  }

  compileLookupVal(node, frame) {
    this._emit('runtime.memberLookup((');
    this._compileExpression(node.target, frame);
    this._emit('),');
    this._compileExpression(node.val, frame);
    this._emit(')');
  }

  _getNodeName(node) {
    switch (node.typename) {
      case 'Symbol':
        return node.value;
      case 'FunCall':
        return 'the return value of (' + this._getNodeName(node.name) + ')';
      case 'LookupVal':
        return this._getNodeName(node.target) + '["' +
          this._getNodeName(node.val) + '"]';
      case 'Literal':
        return node.value.toString();
      default:
        return '--expression--';
    }
  }

  compileFunCall(node, frame) {
    // Keep track of line/col info at runtime by settings
    // variables within an expression. An expression in javascript
    // like (x, y, z) returns the last value, and x and y can be
    // anything
    this._emit(`(${this._position(node)}, `);

    this._emit('awaited = runtime.callWrap(');
    // Compile it as normal.
    this._compileExpression(node.name, frame);

    // Output the name of what we're calling so we can get friendly errors
    // if the lookup fails.
    this._emit(', ' + JSON.stringify(this._getNodeName(node.name)) + ', context, ');

    this._compileAggregate(node.args, frame, '[', '])');

    this._emit(`, ${AWAIT_IF_THENABLE})`);
  }

  compileFilter(node, frame) {
    var name = node.name;
    this.assertType(name, nodes.Symbol);
    // Async filters are wrapped at registration to return a Promise; sync results skip the await's microtask.
    this._emit(`(${this._position(node)}, awaited = env.getFilter("${name.value}").call(context, `);
    this._compileAggregate(node.args, frame);
    this._emit(`), ${AWAIT_IF_THENABLE})`);
  }

  compileKeywordArgs(node, frame) {
    this._emit('runtime.makeKeywordArgs(');
    this.compileDict(node, frame);
    this._emit(')');
  }

  compileSet(node, frame) {
    var ids = [];

    // Lookup the variable names for each identifier and create
    // new ones if necessary
    node.targets.forEach((target) => {
      var name = target.value;
      var id = frame.lookup(name);

      if (id === null || id === undefined) {
        id = this._tmpid();

        // Note: This relies on js allowing scope across
        // blocks, in case this is created inside an `if`
        this._emitLine('var ' + id + ';');
      }

      ids.push(id);
    });

    if (node.value) {
      this._emit(ids.join(' = ') + ' = ');
      this._compileExpression(node.value, frame);
      this._emitLine(';');
    } else {
      // {% set x %}…{% endset %} capture block. Render the body through a
      // continuation so async children resolve before the assignment.
      const bufId = this._renderToBuffer(node.body.body, frame);
      this._emitLine(ids.join(' = ') + ' = ' + bufId + ';');
    }

    node.targets.forEach((target, i) => {
      var id = ids[i];
      var name = target.value;

      // We are running this for every var, but it's very
      // uncommon to assign to multiple vars anyway
      this._emitLine(`frame.set("${name}", ${id}, true);`);

      this._emitLine('if(frame.topLevel) {');
      this._emitLine(`context.setVariable("${name}", ${id});`);
      this._emitLine('}');

      if (name.charAt(0) !== '_') {
        this._emitLine('if(frame.topLevel) {');
        this._emitLine(`context.addExport("${name}", ${id});`);
        this._emitLine('}');
      }
    });
  }

  compileSwitch(node, frame) {
    this._emit('switch (');
    this.compile(node.expr, frame);
    this._emit(') {');
    node.cases.forEach((c, i) => {
      this._emit('case ');
      this.compile(c.cond, frame);
      this._emit(': ');
      this.compile(c.body, frame);
      // preserve fall-throughs
      if (c.body.children.length) {
        this._emitLine('break;');
      }
    });
    if (node.default) {
      this._emit('default:');
      this.compile(node.default, frame);
    }
    this._emit('}');
  }

  compileIf(node, frame, async) {
    this._emit('if(');
    this._compileExpression(node.cond, frame);
    this._emitLine(') {');

    this._withScopedSyntax(() => {
      this.compile(node.body, frame);

      if (async) {
        this._emit('cb()');
      }
    });

    if (node.else_) {
      this._emitLine('}\nelse {');

      this._withScopedSyntax(() => {
        this.compile(node.else_, frame);

        if (async) {
          this._emit('cb()');
        }
      });
    } else if (async) {
      this._emitLine('}\nelse {');
      this._emit('cb()');
    }

    this._emitLine('}');
  }

  compileIfAsync(node, frame) {
    // Under async/await a plain `if` works: the body awaits inline.
    this.compileIf(node, frame);
  }

  _emitLoopBindings(node, arr, i, len) {
    // One object literal per iteration is far cheaper than seven dotted `frame.set` calls.
    this._emitLine(`frame.set("loop", {index: ${i} + 1, index0: ${i}, revindex: ${len} - ${i}, ` +
      `revindex0: ${len} - ${i} - 1, first: ${i} === 0, last: ${i} === ${len} - 1, length: ${len}});`);
  }

  compileFor(node, frame) {
    // Some of this code is ugly, but it keeps the generated code
    // as fast as possible. ForAsync also shares some of this, but
    // not much.

    const i = this._tmpid();
    const len = this._tmpid();
    const arr = this._tmpid();
    frame = frame.push();

    this._emitLine('frame = frame.push();');

    this._emit(`var ${arr} = `);
    this._compileExpression(node.arr, frame);
    this._emitLine(';');

    this._emit(`if(${arr}) {`);
    this._emitLine(arr + ' = runtime.fromIterator(' + arr + ');');

    // If multiple names are passed, we need to bind them
    // appropriately
    if (node.name instanceof nodes.Array) {
      this._emitLine(`var ${i};`);

      // The object could be an arroy or object. Note that the
      // body of the loop is duplicated for each condition, but
      // we are optimizing for speed over size.
      this._emitLine(`if(Array.isArray(${arr})) {`);
      this._emitLine(`var ${len} = ${arr}.length;`);
      this._emitLine(`for(${i}=0; ${i} < ${arr}.length; ${i}++) {`);

      // Bind each declared var
      node.name.children.forEach((child, u) => {
        var tid = this._tmpid();
        this._emitLine(`var ${tid} = ${arr}[${i}][${u}];`);
        this._emitLine(`frame.set("${child}", ${arr}[${i}][${u}]);`);
        frame.set(node.name.children[u].value, tid);
      });

      this._emitLoopBindings(node, arr, i, len);
      this._withScopedSyntax(() => {
        this.compile(node.body, frame);
      });
      this._emitLine('}');

      this._emitLine('} else {');
      // Iterate over the key/values of an object
      const [key, val] = node.name.children;
      const k = this._tmpid();
      const v = this._tmpid();
      frame.set(key.value, k);
      frame.set(val.value, v);

      this._emitLine(`${i} = -1;`);
      this._emitLine(`var ${len} = Object.keys(${arr}).length;`);
      this._emitLine(`for(var ${k} in ${arr}) {`);
      this._emitLine(`${i}++;`);
      this._emitLine(`var ${v} = ${arr}[${k}];`);
      this._emitLine(`frame.set("${key.value}", ${k});`);
      this._emitLine(`frame.set("${val.value}", ${v});`);

      this._emitLoopBindings(node, arr, i, len);
      this._withScopedSyntax(() => {
        this.compile(node.body, frame);
      });
      this._emitLine('}');

      this._emitLine('}');
    } else {
      // Generate a typical array iteration
      const v = this._tmpid();
      frame.set(node.name.value, v);

      this._emitLine(`var ${len} = ${arr}.length;`);
      this._emitLine(`for(var ${i}=0; ${i} < ${arr}.length; ${i}++) {`);
      this._emitLine(`var ${v} = ${arr}[${i}];`);
      this._emitLine(`frame.set("${node.name.value}", ${v});`);

      this._emitLoopBindings(node, arr, i, len);

      this._withScopedSyntax(() => {
        this.compile(node.body, frame);
      });

      this._emitLine('}');
    }

    this._emitLine('}');
    if (node.else_) {
      this._emitLine('if (!' + len + ') {');
      this.compile(node.else_, frame);
      this._emitLine('}');
    }

    this._emitLine('frame = frame.pop();');
  }

  // Under async/await, {% asyncEach %} compiles to the same sequential loop as {% for %}.
  compileAsyncEach(node, frame) {
    this.compileFor(node, frame);
  }

  // Emits `parts = await Promise.all(...)` with one async function per item; each isolates `set` writes so parallel iterations cannot race on shared variables.
  _emitAsyncAllIterations(node, frame, parts, parentFrame, i, len, bindItem) {
    const buf = this._tmpid();
    const prevBuffer = this.buffer;
    this.buffer = buf;

    this._emitLines(
      `${parts} = await Promise.all(Array.from({length: ${len}}, async (_, ${i}) => {`,
      `var frame = ${parentFrame}.push(true);`,
      `var lineno = ${node.lineno + 1};`,
      `var colno = ${node.colno + 1};`,
      'var awaited;',
      `var ${buf} = "";`,
      'try {');

    bindItem();
    this._emitLoopBindings(node, null, i, len);
    this.compile(node.body, frame);

    this._emitLines(
      `return ${buf};`,
      '} catch (e) {',
      `  throw runtime.handleError(e, lineno, colno, ${this._templateName()});`,
      '}',
      '}));');

    this.buffer = prevBuffer;
  }

  // Like {% for %}, but iterations run in parallel and their output is joined in order.
  compileAsyncAll(node, frame) {
    const i = this._tmpid();
    const len = this._tmpid();
    const arr = this._tmpid();
    const parts = this._tmpid();
    const parentFrame = this._tmpid();
    frame = frame.push();

    this._emitLine('frame = frame.push();');
    this._emitLine(`var ${parentFrame} = frame;`);
    this._emitLine(`var ${len};`);

    this._emit(`var ${arr} = `);
    this._compileExpression(node.arr, frame);
    this._emitLine(';');

    this._emitLine(`if(${arr}) {`);
    this._emitLine(`${arr} = runtime.fromIterator(${arr});`);
    this._emitLine(`var ${parts};`);

    if (node.name instanceof nodes.Array) {
      this._emitLine(`if(Array.isArray(${arr})) {`);
      this._emitLine(`${len} = ${arr}.length;`);
      this._emitAsyncAllIterations(node, frame, parts, parentFrame, i, len, () => {
        node.name.children.forEach((child, u) => {
          const tid = this._tmpid();
          this._emitLine(`var ${tid} = ${arr}[${i}][${u}];`);
          this._emitLine(`frame.set("${child.value}", ${tid});`);
          frame.set(child.value, tid);
        });
      });

      this._emitLine('} else {');
      const [key, val] = node.name.children;
      const keys = this._tmpid();
      const k = this._tmpid();
      const v = this._tmpid();
      this._emitLine(`var ${keys} = Object.keys(${arr});`);
      this._emitLine(`${len} = ${keys}.length;`);
      this._emitAsyncAllIterations(node, frame, parts, parentFrame, i, len, () => {
        frame.set(key.value, k);
        frame.set(val.value, v);
        this._emitLine(`var ${k} = ${keys}[${i}];`);
        this._emitLine(`var ${v} = ${arr}[${k}];`);
        this._emitLine(`frame.set("${key.value}", ${k});`);
        this._emitLine(`frame.set("${val.value}", ${v});`);
      });
      this._emitLine('}');
    } else {
      const v = this._tmpid();
      frame.set(node.name.value, v);
      this._emitLine(`${len} = ${arr}.length || 0;`);
      this._emitAsyncAllIterations(node, frame, parts, parentFrame, i, len, () => {
        this._emitLine(`var ${v} = ${arr}[${i}];`);
        this._emitLine(`frame.set("${node.name.value}", ${v});`);
      });
    }

    this._emitLine(`${this.buffer} += ${parts}.join("");`);
    this._emitLine('}');

    if (node.else_) {
      this._emitLine('if (!' + len + ') {');
      this.compile(node.else_, frame);
      this._emitLine('}');
    }

    this._emitLine('frame = frame.pop();');
  }

  _compileMacro(node, frame) {
    var args = [];
    var kwargs = null;
    var funcId = 'macro_' + this._tmpid();
    var keepFrame = (frame !== undefined);

    // Type check the definition of the args
    node.args.children.forEach((arg, i) => {
      if (i === node.args.children.length - 1 && arg instanceof nodes.Dict) {
        kwargs = arg;
      } else {
        this.assertType(arg, nodes.Symbol);
        args.push(arg);
      }
    });

    const realNames = [...args.map((n) => `l_${n.value}`), 'kwargs'];

    // Quoted argument names
    const argNames = args.map((n) => `"${n.value}"`);
    const kwargNames = ((kwargs && kwargs.children) || []).map((n) => `"${n.key.value}"`);

    // We pass a function to makeMacro which destructures the
    // arguments so support setting positional args with keywords
    // args and passing keyword args as positional args
    // (essentially default values). See runtime.js.
    let currFrame;
    if (keepFrame) {
      currFrame = frame.push(true);
    } else {
      currFrame = new Frame();
    }
    this._emitLines(
      `var ${funcId} = runtime.makeMacro(`,
      `[${argNames.join(', ')}], `,
      `[${kwargNames.join(', ')}], `,
      `async function (${realNames.join(', ')}) {`,
      'var callerFrame = frame;',
      'frame = ' + ((keepFrame) ? 'frame.push(true);' : 'new runtime.Frame();'),
      'kwargs = kwargs || {};',
      'if (Object.prototype.hasOwnProperty.call(kwargs, "caller")) {',
      'frame.set("caller", kwargs.caller); }',
      // Own position and catch, so errors point inside the macro, even when it was imported.
      `var lineno = ${node.lineno + 1};`,
      `var colno = ${node.colno + 1};`,
      'try {');

    // Expose the arguments to the template. Don't need to use
    // random names because the function
    // will create a new run-time scope for us
    args.forEach((arg) => {
      this._emitLine(`frame.set("${arg.value}", l_${arg.value});`);
      currFrame.set(arg.value, `l_${arg.value}`);
    });

    // Expose the keyword arguments
    if (kwargs) {
      kwargs.children.forEach((pair) => {
        const name = pair.key.value;
        this._emit(`frame.set("${name}", `);
        this._emit(`Object.prototype.hasOwnProperty.call(kwargs, "${name}")`);
        this._emit(` ? kwargs["${name}"] : `);
        this._compileExpression(pair.value, currFrame);
        this._emit(');');
      });
    }

    const bufferId = this._pushBuffer();

    this._withScopedSyntax(() => {
      this.compile(node.body, currFrame);
    });

    this._emitLine('frame = ' + ((keepFrame) ? 'frame.pop();' : 'callerFrame;'));
    this._emitLine(`return new runtime.SafeString(${bufferId});`);
    this._emitLine('} catch (e) {');
    this._emitLine(`  throw runtime.handleError(e, lineno, colno, ${this._templateName()});`);
    this._emitLine('}');
    this._emitLine('});');
    this._popBuffer();

    return funcId;
  }

  compileMacro(node, frame) {
    var funcId = this._compileMacro(node);

    // Expose the macro to the templates
    var name = node.name.value;
    frame.set(name, funcId);

    if (frame.parent) {
      this._emitLine(`frame.set("${name}", ${funcId});`);
    } else {
      if (node.name.value.charAt(0) !== '_') {
        this._emitLine(`context.addExport("${name}");`);
      }
      this._emitLine(`context.setVariable("${name}", ${funcId});`);
    }
  }

  compileCaller(node, frame) {
    // basically an anonymous "macro expression"
    this._emit('(function (){');
    const funcId = this._compileMacro(node, frame);
    this._emit(`return ${funcId};})()`);
  }

  _compileGetTemplate(node, frame, eagerCompile, ignoreMissing) {
    const parentTemplateId = this._tmpid();
    const parentName = this._templateName();
    const eagerCompileArg = (eagerCompile) ? 'true' : 'false';
    const ignoreMissingArg = (ignoreMissing) ? 'true' : 'false';
    this._emitLine(`${this._position(node)};`);
    this._emit(`var ${parentTemplateId} = await runtime.awaitTemplate(env, `);
    this._compileExpression(node.template, frame);
    this._emitLine(`, ${eagerCompileArg}, ${parentName}, ${ignoreMissingArg});`);
    return parentTemplateId;
  }

  compileImport(node, frame) {
    const target = node.target.value;
    const id = this._compileGetTemplate(node, frame, false, false);

    this._emitLine(`${id} = await ${id}.getExported(` +
      (node.withContext ? 'context.getVariables(), frame' : '') + ');');

    frame.set(target, id);

    if (frame.parent) {
      this._emitLine(`frame.set("${target}", ${id});`);
    } else {
      this._emitLine(`context.setVariable("${target}", ${id});`);
    }
  }

  compileFromImport(node, frame) {
    const importedId = this._compileGetTemplate(node, frame, false, false);

    this._emitLine(`${importedId} = await ${importedId}.getExported(` +
      (node.withContext ? 'context.getVariables(), frame' : '') + ');');

    node.names.children.forEach((nameNode) => {
      var name;
      var alias;
      var id = this._tmpid();

      if (nameNode instanceof nodes.Pair) {
        name = nameNode.key.value;
        alias = nameNode.value.value;
      } else {
        name = nameNode.value;
        alias = name;
      }

      this._emitLine(`if(Object.prototype.hasOwnProperty.call(${importedId}, "${name}")) {`);
      this._emitLine(`var ${id} = ${importedId}.${name};`);
      this._emitLine('} else {');
      this._emitLine(`throw new Error("cannot import '${name}'");`);
      this._emitLine('}');

      frame.set(alias, id);

      if (frame.parent) {
        this._emitLine(`frame.set("${alias}", ${id});`);
      } else {
        this._emitLine(`context.setVariable("${alias}", ${id});`);
      }
    });
  }

  compileBlock(node) {
    var id = this._tmpid();
    this._emitLine(`${this._position(node)};`);

    // If we are executing outside a block (creating a top-level
    // block), we really don't want to execute its code because it
    // will execute twice: once when the child template runs and
    // again when the parent template runs. Note that blocks
    // within blocks will *always* execute immediately *and*
    // wherever else they are invoked (like used in a parent
    // template). This may have behavioral differences from jinja
    // because blocks can have side effects, but it seems like a
    // waste of performance to always execute huge top-level
    // blocks twice
    this._emit(`var ${id} = await `);
    if (!this.inBlock) {
      this._emit('(parentTemplate ? async function() { return ""; } : ');
    }
    this._emit(`context.getBlock("${node.name.value}")`);
    if (!this.inBlock) {
      this._emit(')');
    }
    this._emitLine('(env, context, frame, runtime);');
    this._emitLine(`${this.buffer} += ${id};`);
  }

  compileSuper(node, frame) {
    var name = node.blockName.value;
    var id = node.symbol.value;

    this._emitLine(`var ${id} = await context.getSuper(env, "${name}", b_${name}, frame, runtime);`);
    this._emitLine(`${id} = runtime.markSafe(${id});`);
    frame.set(id, id);
  }

  compileExtends(node, frame) {
    var k = this._tmpid();

    const parentTemplateId = this._compileGetTemplate(node, frame, true, false);

    // extends is a dynamic tag and can occur within a block like
    // `if`, so if this happens we need to capture the parent
    // template in the top-level scope
    this._emitLine(`parentTemplate = ${parentTemplateId};`);
    this._emitLine('parentLineno = lineno, parentColno = colno;');

    this._emitLine(`for(var ${k} in parentTemplate.blocks) {`);
    this._emitLine(`context.addBlock(${k}, parentTemplate.blocks[${k}]);`);
    this._emitLine('}');
  }

  compileInclude(node, frame) {
    const id = this._compileGetTemplate(node, frame, false, node.ignoreMissing);
    let args = 'context.getVariables(), frame';
    if (node.data || node.only) {
      // Assign into null-prototype objects, since `Frame#set` would split dotted keys.
      const target = this._tmpid();
      this._emitLine(node.only
        ? `var ${target} = Object.create(null);`
        : `var ${target} = frame.push();`);
      if (node.data) {
        this._emit(`Object.assign(${node.only ? target : `${target}.variables`}, `);
        this._compileExpression(node.data, frame);
        this._emitLine(');');
      }
      args = node.only ? `${target}, null` : `context.getVariables(), ${target}`;
    }
    this._emitLine(`${this.buffer} += await ${id}._render(${args});`);
  }

  compileTemplateData(node, frame) {
    this.compileLiteral(node, frame);
  }

  compileCapture(node, frame) {
    // we need to temporarily override the current buffer id as 'output'
    // so the set block writes to the capture output instead of the buffer.
    // An awaited async IIFE lets the captured body contain async work even
    // though the capture sits in expression position.
    var buffer = this.buffer;
    this.buffer = 'output';
    this._emitLine('(await (async function() {');
    this._emitLine('var output = "";');
    this._withScopedSyntax(() => {
      this.compile(node.body, frame);
    });
    this._emitLine('return output;');
    this._emitLine('})())');
    // and of course, revert back to the old buffer id
    this.buffer = buffer;
  }

  // Source-like text for simple variable, lookup and call expressions, used to name them in errors.
  _describeExpression(node) {
    if (node instanceof nodes.Symbol) {
      return node.value;
    }
    if (node instanceof nodes.FunCall && !(node instanceof nodes.Filter)) {
      const name = this._describeExpression(node.name);
      return name && `${name}()`;
    }
    if (node instanceof nodes.LookupVal) {
      const target = this._describeExpression(node.target);
      if (!target) {
        return null;
      }
      const key = node.val instanceof nodes.Literal ? node.val.value : undefined;
      if (typeof key === 'string' && /^[A-Za-z_$][\w$]*$/.test(key)) {
        return `${target}.${key}`;
      }
      return `${target}[${key === undefined ? this._describeExpression(node.val) || '…' : JSON.stringify(key)}]`;
    }
    return null;
  }

  compileOutput(node, frame) {
    const children = node.children;
    children.forEach(child => {
      // TemplateData is a special case because it is never
      // autoescaped, so simply output it for optimization
      if (child instanceof nodes.TemplateData) {
        if (child.value) {
          this._emit(`${this.buffer} += `);
          this.compileLiteral(child, frame);
          this._emitLine(';');
        }
      } else {
        this._emit(`${this.buffer} += runtime.suppressValue(`);
        if (this.throwOnUndefined) {
          this._emit('runtime.ensureDefined(');
        }
        this.compile(child, frame);
        if (this.throwOnUndefined) {
          const name = this._describeExpression(child);
          // Point at the start of `foo.bar()`, not at its last `.` or `(`.
          let start = child;
          while (start instanceof nodes.LookupVal || (start instanceof nodes.FunCall && !(start instanceof nodes.Filter))) {
            start = start.target || start.name;
          }
          this._emit(`,${start.lineno},${start.colno}${name ? `,${JSON.stringify(name)}` : ''})`);
        }
        this._emit(', env.opts.autoescape);\n');
      }
    });
  }

  compileRoot(node, frame) {
    if (frame) {
      this.fail('compileRoot: root node can\'t have frame');
    }

    frame = new Frame();

    this._emitFuncBegin(node, 'root');
    this._emitLine('var parentTemplate = null, parentLineno, parentColno;');
    this._compileChildren(node, frame);
    this._emitLine('if(parentTemplate) {');
    // Errors from the parent template point back to the `{% extends %}` tag.
    this._emitLine('lineno = parentLineno, colno = parentColno;');
    this._emitLine('return await parentTemplate.rootRenderFunc(env, context, frame, runtime);');
    this._emitLine('} else {');
    this._emitLine(`return ${this.buffer};`);
    this._emitLine('}');
    this._emitFuncEnd(true);

    this.inBlock = true;

    const blockNames = [];

    const blocks = node.findAll(nodes.Block);

    blocks.forEach((block, i) => {
      const name = block.name.value;

      if (blockNames.indexOf(name) !== -1) {
        throw new Error(`Block "${name}" defined more than once.`);
      }
      blockNames.push(name);

      this._emitFuncBegin(block, `b_${name}`);

      const tmpFrame = new Frame();
      this._emitLine('var frame = frame.push(true);');
      this.compile(block.body, tmpFrame);
      this._emitFuncEnd();
    });

    this._emitLine('return {');

    blocks.forEach((block, i) => {
      const blockName = `b_${block.name.value}`;
      this._emitLine(`${blockName}: ${blockName},`);
    });

    this._emitLine('root: root\n};');
  }

  compile(node, frame) {
    var _compile = this['compile' + node.typename];
    if (_compile) {
      _compile.call(this, node, frame);
    } else {
      this.fail(`compile: Cannot compile node: ${node.typename}`, node.lineno, node.colno);
    }
  }

  getCode() {
    return this.code;
  }
}

export function compile(src, asyncFilters, extensions, name, opts = {}) {
  const c = new Compiler(name, opts.throwOnUndefined);

  // Run the extension preprocessors against the source.
  const preprocessors = (extensions || []).map(ext => ext.preprocess).filter(f => !!f);

  const processedSrc = preprocessors.reduce((s, processor) => processor(s), src);

  c.compile(transformer.transform(parser.parse(processedSrc, extensions, opts)));
  return c.getCode();
}

export {
  Compiler,
};
