// Small Lua subset runner for the Time to leave due script.
// Supports the statements and expressions that script uses.

export function runLua(source, env) {
  const tokens = tokenize(source);
  const parser = new Parser(tokens);
  const block = parser.parseBlock(new Set());
  const scope = new Scope(null);
  scope.setLocal("redis", { call: (...args) => {
    const v = env.redis(args);
    if (Array.isArray(v)) return table(v);
    return v;
  } });
  scope.setLocal("cjson", { decode: (s) => jsToLua(JSON.parse(s)), encode: (v) => JSON.stringify(luaToJs(v)) });
  scope.setLocal("ARGV", env.ARGV);
  scope.setLocal("KEYS", env.KEYS);
  scope.setLocal("tonumber", (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; });
  scope.setLocal("tostring", (v) => v == null ? "nil" : String(v));
  scope.setLocal("type", (v) => {
    if (v == null) return "nil";
    if (typeof v === "number") return "number";
    if (typeof v === "string") return "string";
    if (typeof v === "boolean") return "boolean";
    if (v && v.__luaTable) return "table";
    if (typeof v === "function" || (v && v.__luaFn)) return "function";
    return typeof v;
  });
  scope.setLocal("pcall", (fn, ...args) => {
    try { return [true, fn(...args)]; } catch { return [false, null]; }
  });
  scope.setLocal("ipairs", (t) => t);
  scope.setLocal("string", {
    lower: (s) => String(s).toLowerCase(),
    match: (s, pat) => {
      const re = luaPattern(pat);
      const m = String(s).match(re);
      return m ? (m[1] ?? m[0]) : null;
    },
  });
  scope.setLocal("table", {
    insert: (t, v) => { t.arr.push(v); },
  });
  const result = execBlock(block, scope);
  return result && result.ret ? result.values : undefined;
}

function luaPattern(pat) {
  // only patterns used: ^sending:(%d+)
  if (pat === "^sending:(%d+)") return /^sending:(\d+)/;
  throw new Error("unsupported pattern " + pat);
}

function jsToLua(v) {
  if (Array.isArray(v)) return table(v.map(jsToLua));
  if (v && typeof v === "object") {
    const t = table();
    for (const [k, val] of Object.entries(v)) t.map[k] = jsToLua(val);
    return t;
  }
  return v;
}

function luaToJs(v) {
  if (v && v.__luaTable) {
    if (v.arr.length && Object.keys(v.map).length === 0) return v.arr.map(luaToJs);
    const o = {};
    for (const [k, val] of Object.entries(v.map)) o[k] = luaToJs(val);
    v.arr.forEach((val, i) => { o[String(i + 1)] = luaToJs(val); });
    return o;
  }
  return v;
}

function table(arr = [], map = {}) {
  return { __luaTable: true, arr, map };
}

class Scope {
  constructor(parent) { this.parent = parent; this.vars = new Map(); }
  hasLocal(name) { return this.vars.has(name); }
  setLocal(name, value) { this.vars.set(name, value); }
  get(name) {
    let s = this;
    while (s) { if (s.vars.has(name)) return s.vars.get(name); s = s.parent; }
    return null;
  }
  set(name, value) {
    let s = this;
    while (s) { if (s.vars.has(name)) { s.vars.set(name, value); return; } s = s.parent; }
    this.vars.set(name, value);
  }
}

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const push = (type, value) => tokens.push({ type, value });
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "-" && src[i + 1] === "-") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "'" || c === '"') {
      const q = c; i++; let s = "";
      while (i < src.length && src[i] !== q) {
        if (src[i] === "\\") { s += src[i + 1]; i += 2; }
        else { s += src[i]; i++; }
      }
      i++; push("string", s); continue;
    }
    if (/[0-9]/.test(c)) {
      let s = "";
      while (i < src.length && /[0-9.]/.test(src[i])) { s += src[i]; i++; }
      push("number", Number(s)); continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let s = "";
      while (i < src.length && /[A-Za-z0-9_]/.test(src[i])) { s += src[i]; i++; }
      push("name", s); continue;
    }
    const two = src.slice(i, i + 2);
    if (["==", "~=", "<=", ">=", ".."].includes(two)) { push("op", two); i += 2; continue; }
    push("op", c); i++;
  }
  push("eof", "");
  return tokens;
}

class Parser {
  constructor(tokens) { this.t = tokens; this.i = 0; }
  peek() { return this.t[this.i]; }
  next() { return this.t[this.i++]; }
  is(value) { return this.peek().value === value; }
  eat(value) { if (!this.is(value)) throw new Error("expected " + value + " got " + this.peek().value + " at " + this.i); return this.next(); }
  parseBlock(stops) {
    const stmts = [];
    while (this.peek().type !== "eof" && !stops.has(this.peek().value)) stmts.push(this.parseStmt());
    return stmts;
  }
  parseStmt() {
    if (this.is("local")) {
      this.next();
      if (this.is("function")) {
        this.next();
        const name = this.next().value;
        this.eat("(");
        const params = [];
        if (!this.is(")")) { params.push(this.next().value); while (this.is(",")) { this.next(); params.push(this.next().value); } }
        this.eat(")");
        const body = this.parseBlock(new Set(["end"]));
        this.eat("end");
        return { kind: "localfn", name, params, body };
      }
      const names = [this.next().value];
      while (this.is(",")) { this.next(); names.push(this.next().value); }
      let values = [];
      if (this.is("=")) { this.next(); values = this.parseExprList(); }
      return { kind: "local", names, values };
    }
    if (this.is("if")) return this.parseIf();
    if (this.is("for")) {
      this.next();
      this.eat("_"); this.eat(",");
      const name = this.next().value;
      this.eat("in");
      this.eat("ipairs"); this.eat("(");
      const iter = this.parseExpr();
      this.eat(")");
      this.eat("do");
      const body = this.parseBlock(new Set(["end"]));
      this.eat("end");
      return { kind: "for", name, iter, body };
    }
    if (this.is("return")) {
      this.next();
      const values = this.peek().type === "eof" || ["end", "else", "elseif"].includes(this.peek().value) ? [] : this.parseExprList();
      return { kind: "return", values };
    }
    if (this.is("break")) { this.next(); return { kind: "break" }; }
    const expr = this.parseExpr();
    if (this.is("=")) {
      this.next();
      const value = this.parseExpr();
      return { kind: "assign", target: expr, value };
    }
    return { kind: "call", expr };
  }
  parseIf() {
    this.eat("if");
    const branches = [];
    const cond = this.parseExpr();
    this.eat("then");
    const body = this.parseBlock(new Set(["end", "else", "elseif"]));
    branches.push({ cond, body });
    while (this.is("elseif")) {
      this.next();
      const c = this.parseExpr();
      this.eat("then");
      const b = this.parseBlock(new Set(["end", "else", "elseif"]));
      branches.push({ cond: c, body: b });
    }
    let otherwise = [];
    if (this.is("else")) { this.next(); otherwise = this.parseBlock(new Set(["end"])); }
    this.eat("end");
    return { kind: "if", branches, otherwise };
  }
  parseExprList() {
    const list = [this.parseExpr()];
    while (this.is(",")) { this.next(); list.push(this.parseExpr()); }
    return list;
  }
  parseExpr() { return this.parseOr(); }
  parseOr() {
    let left = this.parseAnd();
    while (this.is("or")) { this.next(); left = { kind: "bin", op: "or", left, right: this.parseAnd() }; }
    return left;
  }
  parseAnd() {
    let left = this.parseCmp();
    while (this.is("and")) { this.next(); left = { kind: "bin", op: "and", left, right: this.parseCmp() }; }
    return left;
  }
  parseCmp() {
    let left = this.parseConcat();
    while (["==", "~=", "<", ">", "<=", ">="].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: "bin", op, left, right: this.parseConcat() };
    }
    return left;
  }
  parseConcat() {
    let left = this.parseAdd();
    while (this.is("..")) { this.next(); left = { kind: "bin", op: "..", left, right: this.parseAdd() }; }
    return left;
  }
  parseAdd() {
    let left = this.parseUnary();
    while (this.is("+") || this.is("-")) {
      const op = this.next().value;
      left = { kind: "bin", op, left, right: this.parseUnary() };
    }
    return left;
  }
  parseUnary() {
    if (this.is("not")) { this.next(); return { kind: "un", op: "not", expr: this.parseUnary() }; }
    if (this.is("#")) { this.next(); return { kind: "un", op: "#", expr: this.parseUnary() }; }
    return this.parseSuffix();
  }
  parseSuffix() {
    let expr = this.parsePrimary();
    while (true) {
      if (this.is(".")) {
        this.next();
        const name = this.next().value;
        expr = { kind: "field", expr, name };
      } else if (this.is("(")) {
        this.next();
        const args = this.is(")") ? [] : this.parseExprList();
        this.eat(")");
        expr = { kind: "invoke", expr, args };
      } else if (this.is("[")) {
        this.next();
        const index = this.parseExpr();
        this.eat("]");
        expr = { kind: "index", expr, index };
      } else break;
    }
    return expr;
  }
  parsePrimary() {
    const tok = this.peek();
    if (tok.type === "number") { this.next(); return { kind: "num", value: tok.value }; }
    if (tok.type === "string") { this.next(); return { kind: "str", value: tok.value }; }
    if (tok.value === "true") { this.next(); return { kind: "bool", value: true }; }
    if (tok.value === "false") { this.next(); return { kind: "bool", value: false }; }
    if (tok.value === "nil") { this.next(); return { kind: "nil" }; }
    if (tok.type === "name") { this.next(); return { kind: "name", name: tok.value }; }
    if (tok.value === "(") { this.next(); const e = this.parseExpr(); this.eat(")"); return e; }
    if (tok.value === "{") return this.parseTable();
    throw new Error("unexpected " + tok.value);
  }
  parseTable() {
    this.eat("{");
    const items = [];
    while (!this.is("}")) {
      if (this.peek().type === "name" && this.t[this.i + 1].value === "=") {
        const key = this.next().value; this.eat("=");
        items.push({ key, value: this.parseExpr() });
      } else items.push({ value: this.parseExpr() });
      if (this.is(",") || this.is(";")) this.next();
    }
    this.eat("}");
    return { kind: "table", items };
  }
}

function truthy(v) { return !(v == null || v === false); }

function execBlock(stmts, scope) {
  for (const stmt of stmts) {
    const r = execStmt(stmt, scope);
    if (r) return r;
  }
  return null;
}

function execStmt(stmt, scope) {
  if (stmt.kind === "local") {
    const values = evalList(stmt.values, scope);
    stmt.names.forEach((n, i) => scope.setLocal(n, values[i] ?? null));
    return null;
  }
  if (stmt.kind === "localfn") {
    const fn = (...args) => {
      const inner = new Scope(scope);
      stmt.params.forEach((p, i) => inner.setLocal(p, args[i] ?? null));
      const r = execBlock(stmt.body, inner);
      return r && r.ret ? r.values[0] : null;
    };
    fn.__luaFn = true;
    scope.setLocal(stmt.name, fn);
    return null;
  }
  if (stmt.kind === "assign") {
    const value = evalExpr(stmt.value, scope);
    assign(stmt.target, value, scope);
    return null;
  }
  if (stmt.kind === "call") { evalExpr(stmt.expr, scope); return null; }
  if (stmt.kind === "return") return { ret: true, values: evalList(stmt.values, scope) };
  if (stmt.kind === "break") return { brk: true };
  if (stmt.kind === "if") {
    for (const b of stmt.branches) {
      if (truthy(evalExpr(b.cond, scope))) return execBlock(b.body, new Scope(scope));
    }
    return execBlock(stmt.otherwise, new Scope(scope));
  }
  if (stmt.kind === "for") {
    const t = evalExpr(stmt.iter, scope);
    const arr = t && t.__luaTable ? t.arr : [];
    for (const item of arr) {
      const inner = new Scope(scope);
      inner.setLocal(stmt.name, item);
      const r = execBlock(stmt.body, inner);
      if (r && r.ret) return r;
      if (r && r.brk) break;
    }
    return null;
  }
  throw new Error("stmt " + stmt.kind);
}

function evalList(exprs, scope) {
  const out = [];
  exprs.forEach((e, i) => {
    const v = evalExpr(e, scope);
    if (i === exprs.length - 1 && Array.isArray(v) && v.__multi) out.push(...v);
    else out.push(v);
  });
  return out;
}

function assign(target, value, scope) {
  if (target.kind === "name") { scope.set(target.name, value); return; }
  if (target.kind === "field") {
    const obj = evalExpr(target.expr, scope);
    obj.map[target.name] = value;
    return;
  }
  if (target.kind === "index") {
    const obj = evalExpr(target.expr, scope);
    const idx = evalExpr(target.index, scope);
    if (typeof idx === "number") obj.arr[idx - 1] = value;
    else obj.map[String(idx)] = value;
    return;
  }
  throw new Error("bad assign");
}

function evalExpr(expr, scope) {
  switch (expr.kind) {
    case "num": return expr.value;
    case "str": return expr.value;
    case "bool": return expr.value;
    case "nil": return null;
    case "name": return scope.get(expr.name);
    case "table": {
      const t = table();
      for (const item of expr.items) {
        if (item.key) t.map[item.key] = evalExpr(item.value, scope);
        else t.arr.push(evalExpr(item.value, scope));
      }
      return t;
    }
    case "field": {
      const obj = evalExpr(expr.expr, scope);
      if (obj && obj.__luaTable) return obj.map[expr.name] ?? null;
      return obj ? obj[expr.name] : null;
    }
    case "index": {
      const obj = evalExpr(expr.expr, scope);
      const idx = evalExpr(expr.index, scope);
      if (obj && obj.__luaTable) {
        if (typeof idx === "number") return obj.arr[idx - 1] ?? null;
        return obj.map[String(idx)] ?? null;
      }
      if (Array.isArray(obj)) return obj[Number(idx) - 1] ?? null;
      return obj ? obj[idx] ?? null : null;
    }
    case "invoke": {
      const fn = evalExpr(expr.expr, scope);
      const args = evalList(expr.args, scope);
      const result = fn(...args);
      if (Array.isArray(result) && expr.expr.kind === "name" && expr.expr.name === "pcall") {
        const multi = result.slice();
        multi.__multi = true;
        return multi;
      }
      return result;
    }
    case "un": {
      const v = evalExpr(expr.expr, scope);
      if (expr.op === "not") return !truthy(v);
      if (expr.op === "#") return v && v.__luaTable ? v.arr.length : String(v).length;
      return null;
    }
    case "bin": {
      if (expr.op === "and") { const l = evalExpr(expr.left, scope); return truthy(l) ? evalExpr(expr.right, scope) : l; }
      if (expr.op === "or") { const l = evalExpr(expr.left, scope); return truthy(l) ? l : evalExpr(expr.right, scope); }
      const l = evalExpr(expr.left, scope);
      const r = evalExpr(expr.right, scope);
      if (expr.op === "..") return String(l) + String(r);
      if (expr.op === "+") return Number(l) + Number(r);
      if (expr.op === "-") return Number(l) - Number(r);
      if (expr.op === "==") return l === r;
      if (expr.op === "~=") return l !== r;
      if (expr.op === "<") return Number(l) < Number(r);
      if (expr.op === ">") return Number(l) > Number(r);
      if (expr.op === "<=") return Number(l) <= Number(r);
      if (expr.op === ">=") return Number(l) >= Number(r);
      return null;
    }
    default: throw new Error("expr " + expr.kind);
  }
}
