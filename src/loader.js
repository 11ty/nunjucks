import { EmitterObj } from './object.js';

export class Loader extends EmitterObj {
  resolve(from, to) {
    // A placeholder base resolves `to` relative to `from` with URL rules, so this works without Node's `path`.
    const resolved = decodeURIComponent(new URL(to, new URL(from, 'file:///')).pathname);
    return from.startsWith('/') ? resolved : resolved.slice(1);
  }

  isRelative(filename) {
    return (filename.indexOf('./') === 0 || filename.indexOf('../') === 0);
  }
}
