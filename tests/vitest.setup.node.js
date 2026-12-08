// Restore the old Mocha `NODE_PATH=tests/test-node-pkgs` so NodeResolveLoader tests can resolve `dummy-pkg`.
import path from 'node:path';
import Module from 'node:module';

const pkgsDir = path.resolve(import.meta.dirname, 'test-node-pkgs');
process.env.NODE_PATH = process.env.NODE_PATH
  ? process.env.NODE_PATH + path.delimiter + pkgsDir
  : pkgsDir;
Module._initPaths();
