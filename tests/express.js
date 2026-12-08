import path from 'node:path';
import express from 'express';
import request from 'supertest';
import nunjucks from '../index.js';

var VIEWS = path.join(import.meta.dirname, '../samples/express/views');

describe('express', function() {
  var app;
  var env;

  beforeEach(function() {
    app = express();
    env = new nunjucks.Environment(new nunjucks.FileSystemLoader(VIEWS));
    env.express(app);
  });

  it('should have reference to nunjucks env', function() {
    expect(app.settings.nunjucksEnv).toBe(env);
  });

  it('should render a view with extension', async function() {
    app.get('/', function(req, res) {
      res.render('about.html');
    });
    await request(app)
      .get('/')
      .expect(/This is just the about page/);
  });

  it('should render a view without extension', async function() {
    app.get('/', function(req, res) {
      res.render('about');
    });
    app.set('view engine', 'html');
    await request(app)
      .get('/')
      .expect(/This is just the about page/);
  });
});
