// Expose the browser entry on `window.nunjucks`, which the test files (and util.cjs) read in their browser branch.
import nunjucks from '../browser.js';

window.nunjucks = nunjucks;
