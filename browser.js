import { platform } from './src/environment.js';
import { Loader } from './src/loader.js';
import { WebLoader, PrecompiledLoader } from './src/web-loaders.js';
import { createApi } from './src/api.js';

platform.createDefaultLoader = () => new WebLoader('/views');

const nunjucks = createApi({
  Loader,
  WebLoader,
  PrecompiledLoader,
});

export default nunjucks;

export const {
  Environment,
  Template,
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

export { Loader, WebLoader, PrecompiledLoader };
