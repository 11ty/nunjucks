import path from 'node:path';
import express from 'express';
import nunjucks from '../../index.js';

var app = express();
nunjucks.configure(path.join(import.meta.dirname, 'views'), {
  autoescape: true,
  express: app
});

// app

app.use(express.static(import.meta.dirname));

// Serve the ESM browser entry and the modules it imports.
app.get('/nunjucks/browser.js', function(req, res) {
  res.sendFile(path.join(import.meta.dirname, '../../browser.js'));
});
app.use('/nunjucks/src', express.static(path.join(import.meta.dirname, '../../src')));

app.use(function(req, res, next) {
  res.locals.user = 'hello';
  next();
});

app.get('/', function(req, res) {
  res.render('index.html', {
    username: 'James Long <strong>copyright</strong>'
  });
});

app.get('/about', function(req, res) {
  res.render('about.html');
});

app.listen(4000, function() {
  console.log('Express server running on http://localhost:4000');
});
