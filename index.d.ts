// Types for the Node entry point (index.js).

export type Callback<T> = (err: Error | null, result?: T) => void;

export interface TagOptions {
  blockStart?: string;
  blockEnd?: string;
  variableStart?: string;
  variableEnd?: string;
  commentStart?: string;
  commentEnd?: string;
}

export interface EnvironmentOptions {
  /** Keep internal frames in error stack traces. */
  dev?: boolean;
  /** Defaults to `true`. */
  autoescape?: boolean;
  throwOnUndefined?: boolean;
  trimBlocks?: boolean;
  lstripBlocks?: boolean;
  tags?: TagOptions;
}

export interface ConfigureOptions extends EnvironmentOptions {
  noCache?: boolean;
  /** An Express app to register Nunjucks as its view engine. */
  express?: object;
  web?: { useCache?: boolean; async?: boolean };
}

export interface LoaderSource {
  /** Precompiled loaders return `{ type: 'code', obj }`. */
  src: string | { type: 'code' | 'string'; obj: any };
  path: string;
  noCache?: boolean;
}

/** Anything with `getSource`; set `async: true` to receive a callback. */
export type ILoader =
  | { async?: false; getSource(name: string): LoaderSource | null; [key: string]: any }
  | { async: true; getSource(name: string, cb: Callback<LoaderSource | null>): void; [key: string]: any };

declare class EmitterObj {
  constructor(...args: any[]);
  init(...args: any[]): void;
  on(name: string, listener: (...args: any[]) => void): this;
  emit(name: string, ...args: any[]): boolean;
  readonly typename: string;
  static extend(name: string | object, props?: object): any;
}

export class Loader extends EmitterObj {
  resolve(from: string, to: string): string;
  isRelative(filename: string): boolean;
}

export class FileSystemLoader extends Loader {
  constructor(searchPaths?: string | string[], opts?: { noCache?: boolean });
  searchPaths: string[];
  noCache: boolean;
  getSource(name: string): LoaderSource | null;
}

export class NodeResolveLoader extends Loader {
  constructor(opts?: { noCache?: boolean });
  noCache: boolean;
  getSource(name: string): LoaderSource | null;
}

export class PrecompiledLoader extends Loader {
  constructor(compiledTemplates?: Record<string, unknown>);
  getSource(name: string): LoaderSource | null;
}

/** Filter return values may be Promises; they are awaited during render. */
export type Filter = (this: Context, value: any, ...args: any[]) => any;
export type AsyncCallbackFilter = (this: Context, value: any, ...args: any[]) => void;
export type Test = (this: Context, value: any, ...args: any[]) => boolean;

export interface Extension {
  tags: string[];
  parse(parser: any, nodes: any, lexer: any): any;
  [method: string]: any;
}

export class Environment extends EmitterObj {
  constructor(loaders?: ILoader | ILoader[] | null, opts?: EnvironmentOptions);
  opts: Required<Pick<EnvironmentOptions, 'dev' | 'autoescape' | 'throwOnUndefined' | 'trimBlocks' | 'lstripBlocks'>> & EnvironmentOptions;
  loaders: ILoader[];
  globals: Record<string, any>;
  filters: Record<string, Filter>;
  tests: Record<string, Test>;

  render(name: string, ctx?: object | null): Promise<string>;
  render(name: string, cb: Callback<string>): void;
  render(name: string, ctx: object | null | undefined, cb: Callback<string>): void;

  renderString(src: string, ctx?: object | null, opts?: { path?: string }): Promise<string>;
  renderString(src: string, ctx: object | null | undefined, cb: Callback<string>): void;
  renderString(src: string, ctx: object | null | undefined, opts: { path?: string }, cb: Callback<string>): void;

  getTemplate(name: string | Template, eagerCompile?: boolean): Template;
  getTemplate(name: string | Template, cb: Callback<Template>): void;
  getTemplate(name: string | Template, eagerCompile: boolean, cb: Callback<Template>): void;
  getTemplate(name: string | Template, eagerCompile: boolean, parentName: string | null, ignoreMissing: boolean, cb?: Callback<Template>): Template | undefined;

  addFilter(name: string, func: Filter, async?: false): this;
  /** Callback-style async filter: the last argument is a Node-style callback. */
  addFilter(name: string, func: AsyncCallbackFilter, async: true): this;
  getFilter(name: string): Filter;

  addTest(name: string, func: Test): this;
  getTest(name: string): Test;

  addGlobal(name: string, value: any): this;
  getGlobal(name: string): any;

  addExtension(name: string, ext: Extension): this;
  removeExtension(name: string): void;
  getExtension(name: string): Extension | undefined;
  hasExtension(name: string): boolean;

  invalidateCache(): void;
  resolveTemplate(loader: ILoader, parentName: string | null, filename: string): string;
  express(app: object): void;
}

/** Not exported at runtime; the `this` of filters, tests and extension calls. */
export interface Context {
  ctx: Record<string, any>;
  env: Environment;
  lookup(name: string): any;
  setVariable(name: string, val: any): void;
  getVariables(): Record<string, any>;
}

export class Template {
  constructor(src: string | { type: 'code' | 'string'; obj: any }, env?: Environment, path?: string, eagerCompile?: boolean);
  static extend(name: string | object, props?: object): typeof Template;
  env: Environment;
  path: string | undefined;

  render(ctx?: object | null): Promise<string>;
  render(cb: Callback<string>): void;
  render(ctx: object | null | undefined, cb: Callback<string>): void;
  render(ctx: object | null | undefined, parentFrame: Frame | null, cb: Callback<string>): void;

  getExported(ctx?: object | null, parentFrame?: Frame | null): Promise<Record<string, any>>;
  getExported(cb: Callback<Record<string, any>>): void;
  getExported(ctx: object | null | undefined, cb: Callback<Record<string, any>>): void;

  compile(): void;
}

// Classes below exist at runtime only on `runtime` and `lib`, so they are exported as types.
declare class Frame {
  constructor(parent?: Frame, isolateWrites?: boolean);
  set(name: string, val: any, resolveUp?: boolean): void;
  get(name: string): any;
  lookup(name: string): any;
  push(isolateWrites?: boolean): Frame;
  pop(): Frame | undefined;
}

/** A string that autoescape leaves as is. */
declare class SafeString extends String {
  constructor(val: string);
  val: string;
}

declare class TemplateError extends Error {
  constructor(message: string | Error, lineno?: number, colno?: number);
  lineno: number | undefined;
  colno: number | undefined;
  /** The template where the error started. */
  path: string | undefined;
  /** Outer templates (include, import or macro call sites) the error passed through, innermost first. */
  frames: { path: string | undefined; lineno: number | undefined; colno: number | undefined }[];
  cause: Error | undefined;
}

export type { Frame, SafeString, TemplateError };

export interface PrecompileOptions {
  name?: string;
  isString?: boolean;
  asFunction?: boolean;
  force?: boolean;
  env?: Environment;
  include?: (string | RegExp)[];
  exclude?: (string | RegExp)[];
  wrapper?: (templates: { name: string; template: string }[], opts: PrecompileOptions) => string;
}

export function precompile(input: string, opts?: PrecompileOptions): string;
export function precompileString(str: string, opts: PrecompileOptions & { name: string }): string;

export function configure(opts?: ConfigureOptions): Environment;
export function configure(templatesPath: string | string[] | null, opts?: ConfigureOptions): Environment;
export function reset(): void;
export function compile(src: string, env?: Environment, path?: string, eagerCompile?: boolean): Template;

export function render(name: string, ctx?: object | null): Promise<string>;
export function render(name: string, ctx: object | null | undefined, cb: Callback<string>): void;
export function renderString(src: string, ctx?: object | null): Promise<string>;
export function renderString(src: string, ctx: object | null | undefined, cb: Callback<string>): void;

export function installJinjaCompat(): void;

export const runtime: {
  SafeString: typeof SafeString;
  Frame: typeof Frame;
  markSafe<T>(val: T): T extends string ? SafeString : T;
  isSafeString(val: unknown): val is SafeString;
  [key: string]: any;
};

export const lib: {
  TemplateError: typeof TemplateError;
  escape(val: string): string;
  [key: string]: any;
};

/** Internal modules, exposed for extensions. */
export const compiler: Record<string, any>;
export const parser: Record<string, any>;
export const lexer: Record<string, any>;
export const nodes: Record<string, any>;

declare const nunjucks: {
  Environment: typeof Environment;
  Template: typeof Template;
  Loader: typeof Loader;
  FileSystemLoader: typeof FileSystemLoader;
  NodeResolveLoader: typeof NodeResolveLoader;
  PrecompiledLoader: typeof PrecompiledLoader;
  compiler: typeof compiler;
  parser: typeof parser;
  lexer: typeof lexer;
  runtime: typeof runtime;
  lib: typeof lib;
  nodes: typeof nodes;
  installJinjaCompat: typeof installJinjaCompat;
  configure: typeof configure;
  reset: typeof reset;
  compile: typeof compile;
  render: typeof render;
  renderString: typeof renderString;
  precompile: typeof precompile;
  precompileString: typeof precompileString;
};

export default nunjucks;
