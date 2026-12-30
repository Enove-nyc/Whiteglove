import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("password fields expose an accessible show/hide toggle", () => {
  const login = read("components/LoginForm.tsx");
  assert.equal((login.match(/aria-pressed=\{showPassword\}/g) ?? []).length, 2);
  for (const file of ["components/AccessForm.tsx", "components/PasswordSettings.tsx", "components/BookingPasswordInput.tsx"]) {
    assert.match(read(file), /PasswordVisibilityButton/);
  }
  const eye = read("components/PasswordVisibilityButton.tsx");
  assert.match(eye, /aria-pressed=\{visible\}/);
  assert.match(eye, /aria-label=/);
  assert.match(eye, /Mostrar contraseña/);
  assert.match(eye, /הצגת הסיסמה/);
  assert.match(eye, /end-1/);
});

test("leaving a sample trip cannot reopen the sample", () => {
  const sample = read("app/i/[shareId]/app/page.tsx");
  assert.match(sample, /SampleTripExit/);
  const exit = read("components/companion/SampleTripExit.tsx");
  assert.match(exit, /\/app\?enter=1/);
  assert.match(exit, /max-age=0/);
  assert.match(exit, /popstate/);
  const app = read("app/app/page.tsx");
  assert.match(app, /12345678/);
  assert.match(app, /rememberedRaw/);
});
