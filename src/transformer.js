'use strict';

var nodes = require('./nodes');

var sym = 0;
function gensym() {
  return 'hole_' + sym++;
}

// copy-on-write version of map
function mapCOW(arr, func) {
  var res = null;
  for (let i = 0; i < arr.length; i++) {
    const item = func(arr[i]);

    if (item !== arr[i]) {
      if (!res) {
        res = arr.slice();
      }

      res[i] = item;
    }
  }

  return res || arr;
}

function walk(ast, func, depthFirst) {
  if (!(ast instanceof nodes.Node)) {
    return ast;
  }

  if (!depthFirst) {
    const astT = func(ast);

    if (astT && astT !== ast) {
      return astT;
    }
  }

  if (ast instanceof nodes.NodeList) {
    const children = mapCOW(ast.children, (node) => walk(node, func, depthFirst));

    if (children !== ast.children) {
      ast = new nodes[ast.typename](ast.lineno, ast.colno, children);
    }
  } else if (ast instanceof nodes.CallExtension) {
    const args = walk(ast.args, func, depthFirst);
    const contentArgs = mapCOW(ast.contentArgs, (node) => walk(node, func, depthFirst));

    if (args !== ast.args || contentArgs !== ast.contentArgs) {
      ast = new nodes[ast.typename](ast.extName, ast.prop, args, contentArgs);
    }
  } else {
    const props = ast.fields.map((field) => ast[field]);
    const propsT = mapCOW(props, (prop) => walk(prop, func, depthFirst));

    if (propsT !== props) {
      ast = new nodes[ast.typename](ast.lineno, ast.colno);
      propsT.forEach((prop, i) => {
        ast[ast.fields[i]] = prop;
      });
    }
  }

  return depthFirst ? (func(ast) || ast) : ast;
}

function depthWalk(ast, func) {
  return walk(ast, func, true);
}

// Lift any Capture block out of an expression (e.g. the body of a
// `{% filter %}` block, which parses to Output(Filter([Capture, …]))) into a
// preceding `{% set %}` statement, replacing it with a reference symbol. The
// Set renders the capture through a continuation, so async work inside the
// captured body resolves before the surrounding (synchronous) filter consumes
// it. Captures that are already a Set body are statement-level and untouched.
function _liftCaptures(node) {
  var children = [];

  // Top-down walk: returning a symbol for a Capture stops descent into its
  // body, so captures nested inside this one are left intact (they are lifted
  // when the outer pass visits their own Output).
  var walked = walk(node, (descNode) => {
    if (descNode instanceof nodes.Capture) {
      const symbol = new nodes.Symbol(descNode.lineno, descNode.colno, '_' + gensym());
      const setNode = new nodes.Set(descNode.lineno, descNode.colno, [symbol]);
      setNode.value = null;
      setNode.body = descNode;
      children.push(setNode);
      return symbol;
    }
    return undefined;
  });

  if (children.length) {
    children.push(walked);
    return new nodes.NodeList(node.lineno, node.colno, children);
  }
  return node;
}

function liftCaptures(ast) {
  return depthWalk(ast, (node) => {
    if (node instanceof nodes.Output) {
      return _liftCaptures(node);
    }
    return undefined;
  });
}

function liftSuper(ast) {
  return walk(ast, (blockNode) => {
    if (!(blockNode instanceof nodes.Block)) {
      return;
    }

    let hasSuper = false;
    const symbol = gensym();

    blockNode.body = walk(blockNode.body, (node) => {
      if (node instanceof nodes.FunCall && node.name.value === 'super') {
        hasSuper = true;
        return new nodes.Symbol(node.lineno, node.colno, symbol);
      }
    });

    if (hasSuper) {
      blockNode.body.children.unshift(new nodes.Super(
        0, 0, blockNode.name, new nodes.Symbol(0, 0, symbol)
      ));
    }
  });
}

function convertStatements(ast) {
  return depthWalk(ast, (node) => {
    if (!(node instanceof nodes.If) && !(node instanceof nodes.For)) {
      return undefined;
    }

    let async = false;
    walk(node, (child) => {
      if (child instanceof nodes.FilterAsync ||
        child instanceof nodes.IfAsync ||
        child instanceof nodes.AsyncEach ||
        child instanceof nodes.AsyncAll ||
        child instanceof nodes.CallExtensionAsync) {
        async = true;
        // Stop iterating by returning the node
        return child;
      }
      return undefined;
    });

    if (async) {
      if (node instanceof nodes.If) {
        return new nodes.IfAsync(
          node.lineno,
          node.colno,
          node.cond,
          node.body,
          node.else_
        );
      } else if (node instanceof nodes.For && !(node instanceof nodes.AsyncAll)) {
        return new nodes.AsyncEach(
          node.lineno,
          node.colno,
          node.arr,
          node.name,
          node.body,
          node.else_
        );
      }
    }
    return undefined;
  });
}

function cps(ast, asyncFilters) {
  // Under async/await, async filters are awaited inline by the compiler, so
  // there is no need to lift them out of expressions (liftFilters is gone).
  return convertStatements(liftSuper(liftCaptures(ast)));
}

function transform(ast, asyncFilters) {
  return cps(ast, asyncFilters || []);
}

// var parser = require('./parser');
// var src = 'hello {% foo %}{% endfoo %} end';
// var ast = transform(parser.parse(src, [new FooExtension()]), ['bar']);
// nodes.printNodes(ast);

module.exports = {
  transform: transform
};
