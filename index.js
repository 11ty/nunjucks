import { platform } from './src/environment.js';
import { NodeLoader, FileSystemLoader, NodeResolveLoader, PrecompiledLoader } from './src/node-loaders.js';
import { precompile, precompileString } from './src/precompile.js';
import { express } from './src/express-app.js';
import { createApi } from './src/api.js';

platform.createDefaultLoader = () => new FileSystemLoader('views');
platform.express = express;

const nunjucks = createApi({
  Loader: NodeLoader,
  FileSystemLoader,
  NodeResolveLoader,
  PrecompiledLoader,
}, {
  precompile,
  precompileString,
});

export default nunjucks;

export const {
  Environment,
  Template,
  Loader,
  compiler,
  parser,
  lexer,
  runtime,
  lib,
  nodes,
  installJinjaCompat,
  configure,
  reset,
  compile,
  render,
  renderString,
} = nunjucks;

export { FileSystemLoader, NodeResolveLoader, PrecompiledLoader, precompile, precompileString };
