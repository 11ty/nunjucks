import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import nunjucks from '../index.js';

function rmdir(dirPath) {
  if(!fs.existsSync(dirPath)) {
    return;
  }

  fs.rmSync(dirPath, { recursive: true, force: true });
}

function emptyDir(dir) {
  let items
  try {
    items = fs.readdirSync(dir)
  } catch {
    throw new Error('Directory does not exist.');
  }

  items.forEach(item => {
    item = path.join(dir, item)
    fs.rmSync(item)
  })
}

function writeFile(filePath, contents) {
  fs.writeFileSync(filePath, contents, {
    encoding: 'utf-8',
    recursive: true,
  });
}

describe('nunjucks.configure', function() {
  var tempdir;

  beforeAll(function() {
    if (fs && path && os) {
      try {
        tempdir = fs.mkdtempSync(path.join(os.tmpdir(), 'templates'));
        emptyDir(tempdir);
      } catch (e) {
        rmdir(tempdir);
        throw e;
      }
    }
  });

  afterAll(function() {
    nunjucks.reset();
    if (typeof tempdir !== 'undefined') {
      rmdir(tempdir);
    }
  });

  it('should cache templates by default', async function() {
    nunjucks.configure(tempdir);

    writeFile(tempdir + '/test.html', '{{ name }}');
    expect(await nunjucks.render('test.html', {name: 'foo'})).toBe('foo');

    writeFile(tempdir + '/test.html', '{{ name }}-changed');
    expect(await nunjucks.render('test.html', {name: 'foo'})).toBe('foo');
  });

  it('should not cache templates with {noCache: true}', async function() {
    nunjucks.configure(tempdir, {noCache: true});

    writeFile(tempdir + '/test.html', '{{ name }}');
    expect(await nunjucks.render('test.html', {name: 'foo'})).toBe('foo');

    writeFile(tempdir + '/test.html', '{{ name }}-changed');
    expect(await nunjucks.render('test.html', {name: 'foo'})).toBe('foo-changed');
  });
});
