'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.join(__dirname, '..', '..', 'custom/templates/default/src');
const screens = fs.readFileSync(path.join(root, 'components/auth/screens.tsx'), 'utf8');

function screen(name, nextExport) {
  const start = screens.indexOf(`export function ${name}Screen`);
  const end = screens.indexOf(`export function ${nextExport}`, start);
  assert.ok(start >= 0 && end > start, `Could not find ${name}Screen`);
  return screens.slice(start, end);
}

test('login and registration validate input before using their current API endpoints', () => {
  const login = screen('Login', 'RegisterScreen');
  assert.match(login, /if \(!pw\)/);
  assert.match(login, /signInWithPassword<SessionResponse>\(\{\s*body:/);

  const register = screen('Register', 'VerifyScreen');
  for (const validation of ['f.user.trim().length < 3', 'passwordValid(f.pw)', 'f.pw !== f.pw2', '!terms'])
    assert.ok(register.includes(validation), validation);
  assert.match(register, /registerAccount<SessionResponse>\(\{\s*body:/);
});

test('auth form API failures stay localized and clear their busy states', () => {
  for (const [name, next] of [['Login', 'RegisterScreen'], ['Register', 'VerifyScreen'], ['ChangePassword', 'CodeInput']]) {
    const source = screen(name, next);
    assert.match(source, /\.catch\(error\s*=>\s*setErr\(\{[^}]*requestError\(error\)/s, name);
    assert.match(source, /\.finally\(\(\)\s*=>\s*setBusy\(false\)\)/, name);
  }
});

test('verification resend uses the pending server session, not a client-supplied email', () => {
  const verify = screen('Verify', 'ResetScreen');
  assert.match(verify, /getSession\(\)\.then\(session\s*=>\s*setPendingEmail\(session\.pendingVerification\?\.email/);
  assert.match(verify, /resendVerification\(\)/);
  assert.match(verify, /confirmEmail\(emailChange,\s*\{\s*body:\s*\{\s*token\s*\}\s*\}\)/);
  assert.doesNotMatch(verify, /resendVerification\(\{\s*body:\s*\{\s*email/);
});

test('password recovery validates reset tokens and requests a fresh link with CAPTCHA', () => {
  const reset = screen('Reset', 'ChangePasswordScreen');
  for (const endpoint of ['readResetAccount', 'requestPasswordReset', 'resetPassword'])
    assert.ok(reset.includes(endpoint + '('), endpoint);
  for (const state of ['loading', 'expired', 'new', 'sent'])
    assert.ok(reset.includes(`"${state}"`), state);
  assert.match(reset, /challenge\.get\("forgot"\)/);
  assert.doesNotMatch(reset, /setTimeout/);
});

test('CAPTCHA waits for provider readiness and handles expired tokens', () => {
  const captcha = fs.readFileSync(path.join(root, 'components/auth/live-captcha.tsx'), 'utf8');
  assert.match(captcha, /if\s*\(!turnstile\s*&&\s*widget\.ready\)\s*widget\.ready\(ready\)/);
  assert.ok(captcha.includes('script.src = callback ? url + "&onload=" + callback : url'));
  assert.match(captcha, /instance\.render\(container/);
  assert.match(captcha, /instance\.execute\(key\)/);
  assert.match(captcha, /"expired-callback":\(\)=>\{token\.current="";\}/);
});
