var ObjProto = Object.prototype;

var escapeTestRegex = /[&"'<>\\]/;

function hasOwnProp(obj, k) {
  return ObjProto.hasOwnProperty.call(obj, k);
}

// These names reach prototypes or the Function constructor, which turns template text into arbitrary code.
var UNSAFE_KEYS = new Set([
  'constructor',
  'prototype',
  '__proto__',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

function isUnsafeKey(key) {
  return UNSAFE_KEYS.has(key);
}

// `key` must already be coerced to a string, so a key object can't change its `toString` result between check and read.
function isSafeMember(obj, key) {
  if (UNSAFE_KEYS.has(key)) {
    return false;
  }
  // Functions expose only their own properties (`name`, `length`, attached data), not `call`/`bind`/`toString`.
  if (typeof obj === 'function') {
    return hasOwnProp(obj, key) && key !== 'caller' && key !== 'arguments';
  }
  return true;
}

// Reads `obj[key]` the way templates do, or returns undefined for a refused key.
function safeGet(obj, key) {
  if (typeof key !== 'symbol') {
    key = String(key);
  }
  return isSafeMember(obj, key) ? obj[key] : undefined;
}

function _prettifyError(path, withInternals, err) {
  if (!err.Update) {
    // not one of ours, cast it
    err = new TemplateError(err);
  }
  err.Update(path);

  // Unless they marked the dev flag, show them a trace from here
  if (!withInternals) {
    const old = err;
    err = old.cause ? new Error(old.message, { cause: old.cause }) : new Error(old.message);
    err.name = old.name;
  }

  return err;
}

function TemplateError(message, lineno, colno) {
  var err;
  var cause;

  if (message instanceof Error) {
    cause = message;
    message = `${cause.name}: ${cause.message}`;
  }

  if (Object.setPrototypeOf) {
    err = new Error(message);
    Object.setPrototypeOf(err, TemplateError.prototype);
  } else {
    err = this;
    Object.defineProperty(err, 'message', {
      enumerable: false,
      writable: true,
      value: message,
    });
  }

  Object.defineProperty(err, 'name', {
    value: 'Template render error',
  });

  if (Error.captureStackTrace) {
    Error.captureStackTrace(err, this.constructor);
  }

  let getStack;

  if (cause) {
    const stackDescriptor = Object.getOwnPropertyDescriptor(cause, 'stack');
    getStack = stackDescriptor && (stackDescriptor.get || (() => stackDescriptor.value));
    if (!getStack) {
      getStack = () => cause.stack;
    }
  } else {
    const stack = (new Error(message)).stack;
    getStack = (() => stack);
  }

  Object.defineProperty(err, 'stack', {
    get: () => getStack.call(err),
  });

  Object.defineProperty(err, 'cause', {
    value: cause
  });

  err.lineno = lineno;
  err.colno = colno;
  err.path = undefined;
  // Outer templates (include, import or macro call sites) the error passed through, innermost first.
  err.frames = [];
  const rawMessage = err.message;

  err.Update = function Update(path) {
    if (this.path === undefined) {
      this.path = path;
    }
    const lines = [
      `(${this.path || 'unknown path'})${_formatPosition(this.lineno, this.colno)}`,
      `  ${rawMessage || ''}`,
      ...this.frames.map((f) => `  from (${f.path || 'unknown path'})${_formatPosition(f.lineno, f.colno)}`),
    ];
    this.message = lines.join('\n');
    return this;
  };

  return err;
}

function _formatPosition(lineno, colno) {
  if (lineno && colno) {
    return ` [Line ${lineno}, Column ${colno}]`;
  }
  return lineno ? ` [Line ${lineno}]` : '';
}

if (Object.setPrototypeOf) {
  Object.setPrototypeOf(TemplateError.prototype, Error.prototype);
} else {
  TemplateError.prototype = Object.create(Error.prototype, {
    constructor: {
      value: TemplateError,
    },
  });
}

// A test-first char loop is faster than `replace` with a callback, and returns clean strings untouched.
function escape(val) {
  if (!escapeTestRegex.test(val)) {
    return val;
  }
  let out = '';
  let last = 0;
  for (let i = 0; i < val.length; i++) {
    let rep;
    switch (val.charCodeAt(i)) {
      case 38: rep = '&amp;'; break;
      case 34: rep = '&quot;'; break;
      case 39: rep = '&#39;'; break;
      case 60: rep = '&lt;'; break;
      case 62: rep = '&gt;'; break;
      case 92: rep = '&#92;'; break;
      default: continue;
    }
    if (last !== i) {
      out += val.slice(last, i);
    }
    out += rep;
    last = i + 1;
  }
  return last < val.length ? out + val.slice(last) : out;
}

function isString(obj) {
  return ObjProto.toString.call(obj) === '[object String]';
}

function isObject(obj) {
  return ObjProto.toString.call(obj) === '[object Object]';
}

/**
 * @param {string|number} attr
 * @returns {(string|number)[]}
 * @private
 */
function _prepareAttributeParts(attr) {
  if (!attr) {
    return [];
  }

  if (typeof attr === 'string') {
    return attr.split('.');
  }

  return [attr];
}

/**
 * @param {string}   attribute      Attribute value. Dots allowed.
 * @returns {function(Object): *}
 */
function getAttrGetter(attribute) {
  const parts = _prepareAttributeParts(attribute);

  return function attrGetter(item) {
    let _item = item;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];

      // If item is not an object, and we still got parts to handle, it means
      // that something goes wrong. Just roll out to undefined in that case.
      if (hasOwnProp(_item, part)) {
        _item = _item[part];
      } else {
        return undefined;
      }
    }

    return _item;
  };
}

function groupBy(obj, val, throwOnUndefined) {
  const result = {};
  const iterator = typeof val === 'function' ? val : getAttrGetter(val);
  for (let i = 0; i < obj.length; i++) {
    const value = obj[i];
    const key = iterator(value, i);
    if (key === undefined && throwOnUndefined === true) {
      throw new TypeError(`groupby: attribute "${val}" resolved to undefined`);
    }
    (result[key] || (result[key] = [])).push(value);
  }
  return result;
}

// Native repeat throws a RangeError past the max string length instead of hanging; `ceil` keeps the old loop's rounding for fractional counts.
function repeat(char_, n) {
  return n > 0 ? char_.repeat(Math.ceil(n)) : '';
}

function asyncIter(arr, iter, cb) {
  let i = -1;

  function next() {
    i++;

    if (i < arr.length) {
      iter(arr[i], i, next, cb);
    } else {
      cb();
    }
  }

  next();
}

function inOperator(key, val) {
  if (Array.isArray(val) || isString(val)) {
    return val.indexOf(key) !== -1;
  } else if (isObject(val)) {
    return key in val;
  }
  throw new Error('Cannot use "in" operator to search for "'
    + key + '" in unexpected types.');
}

// Upstream helpers that plugins may still call; Nunjucks itself no longer uses them.
const keys = (obj) => Object.keys(obj ?? {});
const _entries = (obj) => Object.entries(obj ?? {});
const _values = (obj) => Object.values(obj ?? {});
const extend = (obj1, obj2) => Object.assign(obj1 || {}, obj2);
const isArray = Array.isArray;
const isFunction = (obj) => typeof obj === 'function';
const indexOf = (arr, searchElement, fromIndex) => Array.prototype.indexOf.call(arr || [], searchElement, fromIndex);
const toArray = (obj) => Array.prototype.slice.call(obj);
const without = (array, ...values) => (array ? Array.prototype.filter.call(array, (v) => values.indexOf(v) === -1) : []);

function each(obj, func, context) {
  if (obj != null && obj.length === +obj.length) {
    Array.prototype.forEach.call(obj, func, context);
  }
}

function map(obj, func) {
  return obj != null && obj.length === +obj.length ? Array.prototype.map.call(obj, func) : [];
}

function asyncFor(obj, iter, cb) {
  const objKeys = keys(obj);
  let i = -1;
  function next() {
    i++;
    if (i < objKeys.length) {
      iter(objKeys[i], obj[objKeys[i]], i, objKeys.length, next);
    } else {
      cb();
    }
  }
  next();
}

export {
  keys,
  _entries,
  _values,
  extend,
  extend as _assign,
  isArray,
  isFunction,
  indexOf,
  toArray,
  without,
  each,
  map,
  asyncFor,
  hasOwnProp,
  isUnsafeKey,
  isSafeMember,
  safeGet,
  _prettifyError,
  TemplateError,
  escape,
  isString,
  isObject,
  getAttrGetter,
  groupBy,
  repeat,
  asyncIter,
  inOperator,
};
