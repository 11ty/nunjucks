var ArrayProto = Array.prototype;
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
  err.firstUpdate = true;

  err.Update = function Update(path) {
    let msg = '(' + (path || 'unknown path') + ')';

    // only show lineno + colno next to path of template
    // where error occurred
    if (this.firstUpdate) {
      if (this.lineno && this.colno) {
        msg += ` [Line ${this.lineno}, Column ${this.colno}]`;
      } else if (this.lineno) {
        msg += ` [Line ${this.lineno}]`;
      }
    }

    msg += '\n ';
    if (this.firstUpdate) {
      msg += ' ';
    }

    this.message = msg + (this.message || '');
    this.firstUpdate = false;
    return this;
  };

  return err;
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

function isFunction(obj) {
  return ObjProto.toString.call(obj) === '[object Function]';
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
  const iterator = isFunction(val) ? val : getAttrGetter(val);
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

function toArray(obj) {
  return Array.prototype.slice.call(obj);
}

function without(array) {
  const result = [];
  if (!array) {
    return result;
  }
  const length = array.length;
  const contains = toArray(arguments).slice(1);
  let index = -1;

  while (++index < length) {
    if (indexOf(contains, array[index]) === -1) {
      result.push(array[index]);
    }
  }
  return result;
}

// Native repeat throws a RangeError past the max string length instead of hanging; `ceil` keeps the old loop's rounding for fractional counts.
function repeat(char_, n) {
  return n > 0 ? char_.repeat(Math.ceil(n)) : '';
}

function each(obj, func, context) {
  if (obj == null) {
    return;
  }

  if (ArrayProto.forEach && obj.forEach === ArrayProto.forEach) {
    obj.forEach(func, context);
  } else if (obj.length === +obj.length) {
    for (let i = 0, l = obj.length; i < l; i++) {
      func.call(context, obj[i], i, obj);
    }
  }
}

function map(obj, func) {
  var results = [];
  if (obj == null) {
    return results;
  }

  if (ArrayProto.map && obj.map === ArrayProto.map) {
    return obj.map(func);
  }

  for (let i = 0; i < obj.length; i++) {
    results[results.length] = func(obj[i], i);
  }

  if (obj.length === +obj.length) {
    results.length = obj.length;
  }

  return results;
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

function indexOf(arr, searchElement, fromIndex) {
  return Array.prototype.indexOf.call(arr || [], searchElement, fromIndex);
}

function keys_(obj) {
  const arr = [];
  for (let k in obj) {
    if (hasOwnProp(obj, k)) {
      arr.push(k);
    }
  }
  return arr;
}

function _entries(obj) {
  return keys_(obj).map((k) => [k, obj[k]]);
}

function _values(obj) {
  return keys_(obj).map((k) => obj[k]);
}

function extend(obj1, obj2) {
  obj1 = obj1 || {};
  keys_(obj2).forEach(k => {
    obj1[k] = obj2[k];
  });
  return obj1;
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

export {
  hasOwnProp,
  isUnsafeKey,
  isSafeMember,
  safeGet,
  _prettifyError,
  TemplateError,
  escape,
  isFunction,
  isString,
  isObject,
  getAttrGetter,
  groupBy,
  toArray,
  without,
  repeat,
  each,
  map,
  asyncIter,
  indexOf,
  keys_ as keys,
  _entries,
  _values,
  extend as _assign,
  extend,
  inOperator,
};
