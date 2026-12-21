import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

/**
 * Accent text on light surfaces stays #1F5C3C in every mode. #9FD4B0 is accent text only
 * on dark surfaces (about 1.6:1 on white, 7.8:1 on navy).
 *
 * The site has no dark surfaces that repaint in dark mode, so a dark-mode rule
 * (.dark, [data-theme="dark"], prefers-color-scheme: dark) must not turn
 * --accent-text, or anything that reads it (--gold-ink, --color-gold-deep), into
 * #9FD4B0. Only a dark surface marker ([data-surface="dark"]) may do that.
 */
const LIGHT_GREEN = "#9FD4B0";
const DARK_GREEN = "#1F5C3C";
const TEXT_TOKENS = ["--accent-text", "--gold-ink", "--color-gold-deep"];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

type Rule = { selector: string; body: string; context: string[] };
/** Flat list of style rules with the at-rules around them. */
function rules(css: string): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Rule[] = [];
  const stack: string[] = [];
  let buf = "";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      const head = buf.trim();
      buf = "";
      if (head.startsWith("@")) { stack.push(head); continue; }
      // read body
      let depth = 1, j = i + 1;
      while (j < src.length && depth > 0) { if (src[j] === "{") depth++; if (src[j] === "}") depth--; j++; }
      out.push({ selector: head, body: src.slice(i + 1, j - 1), context: [...stack] });
      i = j - 1;
    } else if (ch === "}") {
      if (stack.length) stack.pop();
      buf = "";
    } else buf += ch;
  }
  return out;
}

function decls(body: string): Record<string, string> {
  const d: Record<string, string> = {};
  for (const part of body.split(";")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    d[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return d;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(css|tsx?|svg)$/.test(name)) out.push(p);
  }
  return out;
}

const cssFiles = [...walk("app"), ...walk("components")].filter((f) => f.endsWith(".css"));
const isDarkModeSelector = (s: string) => /(^|[\s,>+~])\.dark\b|\[data-theme=["']?dark["']?\]/.test(s);
const inDarkMedia = (ctx: string[]) => ctx.some((c) => /prefers-color-scheme:\s*dark/.test(c));
const isDarkSurfaceSelector = (s: string) => /\[data-surface=["']?dark["']?\]/.test(s);

/** Resolve a token value to a hex, following var() through the given declarations. */
function resolve(value: string, vars: Record<string, string>, depth = 0): string {
  const v = value.trim();
  const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(v);
  if (!m || depth > 10) return v.toUpperCase();
  const next = vars[m[1]] ?? m[2];
  return next ? resolve(next, vars, depth + 1) : v;
}

describe("accent text stays #1F5C3C on light surfaces in every mode", () => {
  it("confirms the contrast problem this guards against", () => {
    assert.ok(contrast(LIGHT_GREEN, "#FFFFFF") < 2, "#9FD4B0 on white is far below AA");
    assert.ok(contrast(DARK_GREEN, "#FFFFFF") >= 4.5);
    assert.ok(contrast(LIGHT_GREEN, "#15204A") >= 4.5, "#9FD4B0 on navy is fine");
  });

  it("no dark-mode rule turns an accent text token into #9FD4B0", () => {
    const bad: string[] = [];
    for (const file of cssFiles) {
      for (const rule of rules(readFileSync(file, "utf8"))) {
        const darkMode = isDarkModeSelector(rule.selector) || inDarkMedia(rule.context);
        if (!darkMode || isDarkSurfaceSelector(rule.selector)) continue;
        const d = decls(rule.body);
        for (const token of TEXT_TOKENS) {
          if (!(token in d)) continue;
          const value = resolve(d[token], { ...d, "--accent-text-dark": LIGHT_GREEN, "--accent-fill": LIGHT_GREEN });
          if (value === LIGHT_GREEN) bad.push(`${file}: ${rule.selector} { ${token}: ${d[token]} }`);
        }
      }
    }
    assert.deepEqual(bad, [], "dark mode makes accent text #9FD4B0 on light surfaces:\n" + bad.join("\n"));
  });

  it("resolves --accent-text to #1F5C3C under .dark and [data-theme=dark], and to #9FD4B0 only inside a dark surface", () => {
    const all = cssFiles.flatMap((f) => rules(readFileSync(f, "utf8")));
    const root: Record<string, string> = {};
    for (const r of all) if (/^(:root|html|:root,[\s\S]*|@theme.*)$/.test(r.selector) || r.selector.includes(":root")) Object.assign(root, decls(r.body));
    assert.equal(resolve(root["--accent-text"], root), DARK_GREEN);
    for (const mode of [".dark", '[data-theme="dark"]']) {
      const vars = { ...root };
      for (const r of all) {
        const parts = r.selector.split(",").map((s) => s.trim());
        if (parts.includes(mode) && !inDarkMedia(r.context)) Object.assign(vars, decls(r.body));
      }
      for (const token of TEXT_TOKENS) {
        if (token in vars) assert.equal(resolve(vars[token], vars), DARK_GREEN, `${token} under ${mode}`);
      }
    }
    const surface = all.find((r) => isDarkSurfaceSelector(r.selector));
    assert.ok(surface, "a [data-surface=dark] rule lets dark surfaces use the light green text");
    const vars = { ...root, ...decls(surface!.body) };
    assert.equal(resolve(vars["--accent-text"], vars), LIGHT_GREEN);
  });

  it("no component sets accent text to #9FD4B0 inline or with a dark: variant on a light surface", () => {
    const bad: string[] = [];
    for (const file of [...walk("app"), ...walk("components")]) {
      if (file.endsWith(".css")) continue;
      const src = readFileSync(file, "utf8");
      src.split("\n").forEach((line, i) => {
        // dark: variant that paints text light green
        if (/dark:(text|fill|stroke)-\[#9FD4B0\]/i.test(line)) bad.push(`${file}:${i + 1}`);
        // inline style: accent text set to the light green directly
        if (/(^|[^\w-])color:\s*["']?#9FD4B0/i.test(line) && !/GOLD_ON_DARK|ON_DARK|onDark/.test(line)) bad.push(`${file}:${i + 1}`);
      });
    }
    assert.deepEqual(bad, [], "#9FD4B0 used as text outside dark surfaces:\n" + bad.join("\n"));
  });
});

describe("text on --accent-tint stays >= 4.5:1 in both light and forced dark (N580-1)", () => {
  it("pairs --accent-tint-text with --accent-tint in light and dark modes", () => {
    const all = cssFiles.flatMap((f) => rules(readFileSync(f, "utf8")));
    const root: Record<string, string> = {};
    for (const r of all) if (r.selector.includes(":root")) Object.assign(root, decls(r.body));
    const lightBg = resolve(root["--accent-tint"], root);
    const lightFg = resolve(root["--accent-tint-text"], root);
    assert.equal(lightBg, "#E3F2E8");
    assert.equal(lightFg, DARK_GREEN);
    assert.ok(contrast(lightFg, lightBg) >= 4.5, "light tint contrast " + contrast(lightFg, lightBg));

    for (const mode of [".dark", '[data-theme="dark"]']) {
      const vars = { ...root };
      for (const r of all) if (r.selector.includes(mode) && !isDarkSurfaceSelector(r.selector)) Object.assign(vars, decls(r.body));
      const darkBg = resolve(vars["--accent-tint"], vars);
      const darkFg = resolve(vars["--accent-tint-text"], vars);
      assert.equal(darkBg, "#1B3328");
      assert.equal(darkFg, LIGHT_GREEN);
      assert.ok(contrast(darkFg, darkBg) >= 4.5, mode + " tint contrast " + contrast(darkFg, darkBg));
    }
  });

  it("no component puts hardcoded #1F5C3C text on bg-[var(--accent-tint)]", () => {
    const bad: string[] = [];
    for (const file of [...walk("app"), ...walk("components")].filter((f) => f.endsWith(".tsx"))) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, idx) => {
        if (line.includes("bg-[var(--accent-tint)]") && /#1F5C3C/i.test(line)) {
          bad.push(file + ":" + (idx + 1));
        }
      });
    }
    assert.deepEqual(bad, [], "hardcoded #1F5C3C on --accent-tint:\n" + bad.join("\n"));
  });
});
