import * as lib from './lib.js';
var arrayFrom = Array.from;
var supportsIterators = (
  typeof Symbol === 'function' && Symbol.iterator && typeof arrayFrom === 'function'
);

// Frames keep track of scoping both at compile-time and run-time so
// we know how to access variables. Block tags can introduce special
// variables, for example.
class Frame {
  constructor(parent, isolateWrites) {
    this.variables = Object.create(null);
    this.parent = parent;
    this.topLevel = false;
    // if this is true, writes (set) should never propagate upwards past
    // this frame to its parent (though reads may).
    this.isolateWrites = isolateWrites;
  }

  set(name, val, resolveUp) {
    if (name.indexOf('.') === -1) {
      const frame = resolveUp ? (this.resolve(name, true) || this) : this;
      frame.variables[name] = val;
      return;
    }

    // Allow variables with dots by automatically creating the
    // nested structure
    var parts = name.split('.');
    var obj = this.variables;
    var frame;

    if (resolveUp) {
      if ((frame = this.resolve(parts[0], true))) {
        frame.set(name, val);
        return;
      }
    }

    for (let i = 0; i < parts.length - 1; i++) {
      const id = parts[i];

      if (!obj[id]) {
        obj[id] = {};
      }
      obj = obj[id];
    }

    obj[parts[parts.length - 1]] = val;
  }

  get(name) {
    var val = this.variables[name];
    if (val !== undefined) {
      return val;
    }
    return null;
  }

  lookup(name) {
    var p = this.parent;
    var val = this.variables[name];
    if (val !== undefined) {
      return val;
    }
    return p && p.lookup(name);
  }

  resolve(name, forWrite) {
    var p = (forWrite && this.isolateWrites) ? undefined : this.parent;
    var val = this.variables[name];
    if (val !== undefined) {
      return this;
    }
    return p && p.resolve(name);
  }

  push(isolateWrites) {
    return new Frame(this, isolateWrites);
  }

  pop() {
    return this.parent;
  }
}

function makeMacro(argNames, kwargNames, func) {
  return function macro(...macroArgs) {
    var argCount = numArgs(macroArgs);
    var args;
    var kwargs = getKeywordArgs(macroArgs);

    if (argCount > argNames.length) {
      args = macroArgs.slice(0, argNames.length);

      // Positional arguments that should be passed in as
      // keyword arguments (essentially default values)
      macroArgs.slice(args.length, argCount).forEach((val, i) => {
        if (i < kwargNames.length) {
          kwargs[kwargNames[i]] = val;
        }
      });
      args.push(kwargs);
    } else if (argCount < argNames.length) {
      args = macroArgs.slice(0, argCount);

      for (let i = argCount; i < argNames.length; i++) {
        const arg = argNames[i];

        // Keyword arguments that should be passed as
        // positional arguments, i.e. the caller explicitly
        // used the name of a positional arg
        args.push(kwargs[arg]);
        delete kwargs[arg];
      }
      args.push(kwargs);
    } else {
      args = macroArgs;
    }

    return func.apply(this, args);
  };
}

function makeKeywordArgs(obj) {
  obj.__keywords = true;
  return obj;
}

function isKeywordArgs(obj) {
  return obj && Object.prototype.hasOwnProperty.call(obj, '__keywords');
}

function getKeywordArgs(args) {
  var len = args.length;
  if (len) {
    const lastArg = args[len - 1];
    if (isKeywordArgs(lastArg)) {
      return lastArg;
    }
  }
  return {};
}

function numArgs(args) {
  var len = args.length;
  if (len === 0) {
    return 0;
  }

  const lastArg = args[len - 1];
  if (isKeywordArgs(lastArg)) {
    return len - 1;
  } else {
    return len;
  }
}

// A SafeString object indicates that the string should not be
// autoescaped. This happens magically because autoescaping only
// occurs on primitive string objects.
function SafeString(val) {
  if (typeof val !== 'string') {
    return val;
  }

  this.val = val;
  this.length = val.length;
}

SafeString.prototype = Object.create(String.prototype, {
  length: {
    writable: true,
    configurable: true,
    value: 0
  }
});
SafeString.prototype.valueOf = function valueOf() {
  return this.val;
};
SafeString.prototype.toString = function toString() {
  return this.val;
};

// Also accepts SafeStrings from other copies of Nunjucks (e.g. `nunjucks` alongside `@11ty/nunjucks`)
function isSafeString(val) {
  return val instanceof SafeString || (val instanceof String && typeof val.val === 'string');
}

function copySafeness(dest, target) {
  if (isSafeString(dest)) {
    return new SafeString(target);
  }
  return target.toString();
}

function markSafe(val) {
  var type = typeof val;

  if (type === 'string') {
    return new SafeString(val);
  } else if (type !== 'function') {
    return val;
  } else {
    return function wrapSafe(args) {
      var ret = val.apply(this, arguments);

      if (typeof ret === 'string') {
        return new SafeString(ret);
      }

      return ret;
    };
  }
}

function suppressValue(val, autoescape) {
  val = (val !== undefined && val !== null) ? val : '';

  if (autoescape && !isSafeString(val)) {
    val = lib.escape(val.toString());
  }

  return val;
}

function ensureDefined(val, lineno, colno, name) {
  if (val === null || val === undefined) {
    throw new lib.TemplateError(
      `attempted to output null or undefined value${name ? `: ${name}` : ''}`,
      lineno + 1,
      colno + 1
    );
  }
  return val;
}

function memberLookup(obj, val) {
  if (obj === undefined || obj === null) {
    return undefined;
  }

  const key = typeof val === 'string' || typeof val === 'symbol' ? val : String(val);
  if (!lib.isSafeMember(obj, key)) {
    return undefined;
  }

  const member = obj[key];
  if (typeof member === 'function') {
    return (...args) => obj[key].apply(obj, args);
  }

  return member;
}

function callWrap(obj, name, context, args) {
  if (!obj) {
    throw new Error('Unable to call `' + name + '`, which is undefined or falsey');
  } else if (typeof obj !== 'function') {
    throw new Error('Unable to call `' + name + '`, which is not a function');
  }

  return obj.apply(context, args);
}

function contextOrFrameLookup(context, frame, name) {
  if (lib.isUnsafeKey(name)) {
    return undefined;
  }
  var val = frame.lookup(name);
  return (val !== undefined) ?
    val :
    context.lookup(name);
}

// Positions an error in the template at `path`, or records `path` as an outer frame when it started elsewhere.
function handleError(error, lineno, colno, path) {
  if (!(error instanceof lib.TemplateError)) {
    if (error.lineno) {
      return error;
    }
    error = new lib.TemplateError(error, lineno, colno);
  } else if (!error.lineno) {
    error.lineno = lineno;
    error.colno = colno;
  }

  if (error.path === undefined) {
    error.path = path;
  } else {
    const last = error.frames.length ? error.frames[error.frames.length - 1] : error;
    if (last.path !== path) {
      error.frames.push({ path, lineno, colno });
    }
  }
  return error;
}

// Promisify env.getTemplate (which is callback/sync based).
function awaitTemplate(env, name, eagerCompile, parentName, ignoreMissing) {
  return new Promise((resolve, reject) => {
    env.getTemplate(name, eagerCompile, parentName, ignoreMissing, (err, tmpl) => {
      if (err) {
        reject(err);
      } else {
        resolve(tmpl);
      }
    });
  });
}

// Promisify a callback-style async extension `ext[prop](context, ..., cb)`.
function awaitExtension(ext, prop, args) {
  return new Promise((resolve, reject) => {
    ext[prop].apply(ext, args.concat([(err, res) => {
      if (err) {
        reject(err);
      } else {
        resolve(res);
      }
    }]));
  });
}

function fromIterator(arr) {
  if (typeof arr !== 'object' || arr === null || Array.isArray(arr)) {
    return arr;
  } else if (supportsIterators && Symbol.iterator in arr) {
    return arrayFrom(arr);
  } else {
    return arr;
  }
}

export const inOperator = lib.inOperator;

export {
  Frame,
  makeMacro,
  makeKeywordArgs,
  suppressValue,
  ensureDefined,
  memberLookup,
  contextOrFrameLookup,
  callWrap,
  handleError,
  SafeString,
  isSafeString,
  copySafeness,
  markSafe,
  awaitTemplate,
  awaitExtension,
  fromIterator,
};
