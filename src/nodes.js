import { legacyExtend } from './object.js';

function traverseAndCheck(obj, type, results) {
  if (obj instanceof type) {
    results.push(obj);
  }

  if (obj instanceof Node) {
    obj.findAll(type, results);
  }
}

class Node {
  static typename = 'Node';
  static fields = [];

  constructor(lineno, colno, ...args) {
    // Copying the statics onto each class prototype turns `typename`/`fields` reads into plain data reads, which are faster than these getters.
    const proto = new.target.prototype;
    if (!Object.hasOwn(proto, 'fields')) {
      Object.defineProperty(proto, 'fields', { value: new.target.fields });
      Object.defineProperty(proto, 'typename', { value: new.target.typename });
    }

    this.lineno = lineno;
    this.colno = colno;

    // Source range the node was parsed from, filled in by the parser where it
    // can and left undefined otherwise. startIndex/endIndex are absolute
    // offsets; endLineno/endColno are zero-based like lineno/colno. startIndex
    // is the first character of the node, so for an infix node such as
    // LookupVal or BinOp it precedes the lineno/colno of the operator.
    this.startIndex = undefined;
    this.endLineno = undefined;
    this.endColno = undefined;
    this.endIndex = undefined;

    this.fields.forEach((field, i) => {
      var val = args[i];

      // Fields should never be undefined, but null. It makes
      // testing easier to normalize values.
      if (val === undefined) {
        val = null;
      }

      this[field] = val;
    });
  }

  // Upstream API for custom nodes: `Node.extend('Name', { fields: [...] })`.
  static extend(name, props = {}) {
    const { fields, ...methods } = props;
    const subclass = legacyExtend(this, name, methods);
    subclass.typename = name;
    subclass.fields = fields || this.fields;
    return subclass;
  }

  get typename() {
    return this.constructor.typename;
  }

  get fields() {
    return this.constructor.fields;
  }

  findAll(type, results) {
    results = results || [];

    if (this instanceof NodeList) {
      this.children.forEach(child => traverseAndCheck(child, type, results));
    } else {
      this.fields.forEach(field => traverseAndCheck(this[field], type, results));
    }

    return results;
  }

  iterFields(func) {
    this.fields.forEach((field) => {
      func(this[field], field);
    });
  }
}

// Abstract nodes
class Value extends Node {
  static typename = 'Value';
  static fields = ['value'];
}

// Concrete nodes
class NodeList extends Node {
  static typename = 'NodeList';
  static fields = ['children'];

  constructor(lineno, colno, nodes) {
    super(lineno, colno, nodes || []);
  }

  addChild(node) {
    this.children.push(node);
  }
}

class Root extends NodeList { static typename = 'Root'; }
class Literal extends Value { static typename = 'Literal'; }
class Symbol extends Value { static typename = 'Symbol'; }
class Group extends NodeList { static typename = 'Group'; }
class ArrayNode extends NodeList { static typename = 'Array'; }
class Pair extends Node { static typename = 'Pair'; static fields = ['key', 'value']; }
class Dict extends NodeList { static typename = 'Dict'; }
class LookupVal extends Node { static typename = 'LookupVal'; static fields = ['target', 'val']; }
class If extends Node { static typename = 'If'; static fields = ['cond', 'body', 'else_']; }
class IfAsync extends If { static typename = 'IfAsync'; }
class InlineIf extends Node { static typename = 'InlineIf'; static fields = ['cond', 'body', 'else_']; }
class For extends Node { static typename = 'For'; static fields = ['arr', 'name', 'body', 'else_']; }
class AsyncEach extends For { static typename = 'AsyncEach'; }
class AsyncAll extends For { static typename = 'AsyncAll'; }
class Macro extends Node { static typename = 'Macro'; static fields = ['name', 'args', 'body']; }
class Caller extends Macro { static typename = 'Caller'; }
class Import extends Node { static typename = 'Import'; static fields = ['template', 'target', 'withContext']; }

class FromImport extends Node {
  static typename = 'FromImport';
  static fields = ['template', 'names', 'withContext'];

  constructor(lineno, colno, template, names, withContext) {
    super(lineno, colno, template, names || new NodeList(), withContext);
  }
}

class FunCall extends Node { static typename = 'FunCall'; static fields = ['name', 'args']; }
class Filter extends FunCall { static typename = 'Filter'; }
class KeywordArgs extends Dict { static typename = 'KeywordArgs'; }
class Block extends Node { static typename = 'Block'; static fields = ['name', 'body']; }
class Super extends Node { static typename = 'Super'; static fields = ['blockName', 'symbol']; }
class TemplateRef extends Node { static typename = 'TemplateRef'; static fields = ['template']; }
class Extends extends TemplateRef { static typename = 'Extends'; }
class Include extends Node { static typename = 'Include'; static fields = ['template', 'ignoreMissing', 'data', 'only']; }
// `body` is the capture block for `{% set x %}…{% endset %}` (null for the
// `{% set x = expr %}` form). It is a declared field so the transformer
// descends into it and lifts async filters inside the capture.
class Set extends Node { static typename = 'Set'; static fields = ['targets', 'value', 'body']; }
class Switch extends Node { static typename = 'Switch'; static fields = ['expr', 'cases', 'default']; }
class Case extends Node { static typename = 'Case'; static fields = ['cond', 'body']; }
class Output extends NodeList { static typename = 'Output'; }
class Capture extends Node { static typename = 'Capture'; static fields = ['body']; }
class TemplateData extends Literal { static typename = 'TemplateData'; }
class UnaryOp extends Node { static typename = 'UnaryOp'; static fields = ['target']; }
class BinOp extends Node { static typename = 'BinOp'; static fields = ['left', 'right']; }
class In extends BinOp { static typename = 'In'; }
class Is extends BinOp { static typename = 'Is'; }
class Or extends BinOp { static typename = 'Or'; }
class And extends BinOp { static typename = 'And'; }
class Not extends UnaryOp { static typename = 'Not'; }
class Add extends BinOp { static typename = 'Add'; }
class Concat extends BinOp { static typename = 'Concat'; }
class Sub extends BinOp { static typename = 'Sub'; }
class Mul extends BinOp { static typename = 'Mul'; }
class Div extends BinOp { static typename = 'Div'; }
class FloorDiv extends BinOp { static typename = 'FloorDiv'; }
class Mod extends BinOp { static typename = 'Mod'; }
class Pow extends BinOp { static typename = 'Pow'; }
class Neg extends UnaryOp { static typename = 'Neg'; }
class Pos extends UnaryOp { static typename = 'Pos'; }
class Compare extends Node { static typename = 'Compare'; static fields = ['expr', 'ops']; }
class CompareOperand extends Node { static typename = 'CompareOperand'; static fields = ['expr', 'type']; }
class CallExtension extends Node {
  static typename = 'CallExtension';
  static fields = ['extName', 'prop', 'args', 'contentArgs'];

  constructor(ext, prop, args, contentArgs) {
    super();
    this.extName = ext.__name || ext;
    this.prop = prop;
    this.args = args || new NodeList();
    this.contentArgs = contentArgs || [];
    this.autoescape = ext.autoescape;
  }
}
class CallExtensionAsync extends CallExtension { static typename = 'CallExtensionAsync'; }

// This is hacky, but this is just a debugging function anyway
function print(str, indent, inline) {
  var lines = str.split('\n');

  lines.forEach((line, i) => {
    if (line && ((inline && i > 0) || !inline)) {
      process.stdout.write((' ').repeat(indent));
    }
    const nl = (i === lines.length - 1) ? '' : '\n';
    process.stdout.write(`${line}${nl}`);
  });
}

// Print the AST in a nicely formatted tree format for debuggin
function printNodes(node, indent) {
  indent = indent || 0;

  print(node.typename + ': ', indent);

  if (node instanceof NodeList) {
    print('\n');
    node.children.forEach((n) => {
      printNodes(n, indent + 2);
    });
  } else if (node instanceof CallExtension) {
    print(`${node.extName}.${node.prop}\n`);

    if (node.args) {
      printNodes(node.args, indent + 2);
    }

    if (node.contentArgs) {
      node.contentArgs.forEach((n) => {
        printNodes(n, indent + 2);
      });
    }
  } else {
    let nodes = [];
    let props = null;

    node.iterFields((val, fieldName) => {
      if (val instanceof Node) {
        nodes.push([fieldName, val]);
      } else {
        props = props || {};
        props[fieldName] = val;
      }
    });

    if (props) {
      print(JSON.stringify(props, null, 2) + '\n', null, true);
    } else {
      print('\n');
    }

    nodes.forEach(([fieldName, n]) => {
      print(`[${fieldName}] =>`, indent + 2);
      printNodes(n, indent + 4);
    });
  }
}

export {
  Node,
  Root,
  NodeList,
  Value,
  Literal,
  Symbol,
  Group,
  ArrayNode as Array,
  Pair,
  Dict,
  Output,
  Capture,
  TemplateData,
  If,
  IfAsync,
  InlineIf,
  For,
  AsyncEach,
  AsyncAll,
  Macro,
  Caller,
  Import,
  FromImport,
  FunCall,
  Filter,
  // All filters are awaited now, so async filters no longer get their own node type.
  Filter as FilterAsync,
  KeywordArgs,
  Block,
  Super,
  Extends,
  Include,
  Set,
  Switch,
  Case,
  LookupVal,
  BinOp,
  In,
  Is,
  Or,
  And,
  Not,
  Add,
  Concat,
  Sub,
  Mul,
  Div,
  FloorDiv,
  Mod,
  Pow,
  Neg,
  Pos,
  Compare,
  CompareOperand,
  CallExtension,
  CallExtensionAsync,
  printNodes,
};
