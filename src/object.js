// A minimal event emitter, so the shared core runs in browsers without Node's `events` module.
class EventEmitter {
  #listeners = new Map();

  on(name, listener) {
    if (!this.#listeners.has(name)) {
      this.#listeners.set(name, []);
    }
    this.#listeners.get(name).push(listener);
    return this;
  }

  once(name, listener) {
    const wrapper = (...args) => {
      this.off(name, wrapper);
      listener.apply(this, args);
    };
    return this.on(name, wrapper);
  }

  off(name, listener) {
    const listeners = this.#listeners.get(name);
    if (listeners) {
      const index = listeners.indexOf(listener);
      if (index !== -1) {
        listeners.splice(index, 1);
      }
    }
    return this;
  }

  removeListener(name, listener) {
    return this.off(name, listener);
  }

  emit(name, ...args) {
    const listeners = this.#listeners.get(name);
    if (!listeners || !listeners.length) {
      return false;
    }
    for (const listener of listeners.slice()) {
      listener.apply(this, args);
    }
    return true;
  }
}

function parentWrap(parent, prop) {
  if (typeof parent !== 'function' || typeof prop !== 'function') {
    return prop;
  }
  return function wrap() {
    // Save the current parent method
    const tmp = this.parent;

    // Set parent to the previous method, call, and restore
    this.parent = parent;
    const res = prop.apply(this, arguments);
    this.parent = tmp;

    return res;
  };
}

function extendClass(cls, name, props) {
  props = props || {};

  Object.keys(props).forEach(k => {
    props[k] = parentWrap(cls.prototype[k], props[k]);
  });

  class subclass extends cls {
    get typename() {
      return name;
    }
  }

  Object.assign(subclass.prototype, props);

  return subclass;
}

// Keeps the legacy `init()` and `extend()` API that custom loaders and environments use.
class EmitterObj extends EventEmitter {
  constructor(...args) {
    super();
    // Unfortunately necessary for backwards compatibility
    this.init(...args);
  }

  init() {}

  get typename() {
    return this.constructor.name;
  }

  static extend(name, props) {
    if (typeof name === 'object') {
      props = name;
      name = 'anonymous';
    }
    return extendClass(this, name, props);
  }
}

// Upstream-style `Cls.extend(name, props)` for plain classes; an `init` prop runs after the constructor, so its `this.parent()` is a no-op.
function legacyExtend(cls, name, props) {
  if (typeof name === 'object') {
    props = name;
    name = 'anonymous';
  }
  const { init, ...methods } = props || {};
  const subclass = extendClass(cls, name, methods);
  if (!init) {
    return subclass;
  }
  const wrappedInit = parentWrap(() => {}, init);
  return class extends subclass {
    constructor(...args) {
      super(...args);
      wrappedInit.apply(this, args);
    }
  };
}

export {
  EmitterObj,
  legacyExtend,
};
