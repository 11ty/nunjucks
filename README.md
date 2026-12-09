# `@11ty/nunjucks`

A fork of Mozilla `nunjucks` with the following changes:

- Dependency simplification:
  - Removes precompile CLI (`commander` dependency)
  - Removes `watch` option (`chokidar` dependency)
- Node 20.19+ or 22.12+ minimum
- ESM package: use `browser.js` in browsers (no separate `browser/` bundles).
- Removes the [slim bundle](https://mozilla.github.io/nunjucks/api.html#recommended-setups) for simplicity (it is not used in Build Awesome/11ty).
- Full `async` and Promise-based refactor.
- Better error messages: accurate locations across includes, imports, macros and extends; named unclosed tags and undefined expressions.
- Bundled TypeScript types (`index.d.ts`).

[Nunjucks](https://mozilla.github.io/nunjucks/) is a full featured templating engine for javascript. It is heavily inspired by [jinja2](https://jinja.palletsprojects.com/). View the docs [here](https://mozilla.github.io/nunjucks/).

## Installation

`npm install @11ty/nunjucks`

(View the [CHANGELOG](CHANGELOG.md))

## Documentation

Use the upstream docs at https://mozilla.github.io/nunjucks/; differences in this fork are listed above.

## Browser Support

Supported in all modern browsers.

## Tests

Run the tests with `npm test`.

## Get in touch

For ideas, questions or bugs, open an issue at https://github.com/11ty/nunjucks/issues.

## Want to help?

Contributions are always welcome! Before you submit an issue or pull request, please read our [contribution guidelines](CONTRIBUTING.md).

## Contributors

Upstream `mozilla/nunjucks`:

[![Contributors graph. Avatars provided by https://contrib.rocks](https://contrib.rocks/image?repo=mozilla/nunjucks)](https://github.com/mozilla/nunjucks/graphs/contributors)
