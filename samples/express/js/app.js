
import nunjucks from '/nunjucks/browser.js';

nunjucks.configure('views', {
  autoescape: true
});

// aboutTmpl({ poop: 'pooop<><>' }, function(err, res) {
//     console.log(res);
// });
