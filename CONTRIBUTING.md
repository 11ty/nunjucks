# Contributing

## Purpose

This fork is the Nunjucks engine for Build Awesome (11ty). It aims to:

* Keep templating parity with upstream Nunjucks and Jinja2.
* Support the Node versions in `package.json` `engines` and browsers with ES modules.
* Keep dependencies, complexity and render time low.

## Issues

Open issues at https://github.com/11ty/nunjucks/issues. A failing test or a small template that reproduces the issue helps most.

## Pull requests

Add tests for your change: they should fail before the change and pass after it.

```bash
npm install
npm test
```
