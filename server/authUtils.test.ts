import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  constantTimeStringEqual,
  evaluateRepoPermissions,
  hashPassword,
  isSafeJiraSiteUrl,
  isValidGitHubFilePath,
  isValidGitHubSegment,
  signSessionToken,
  validateRegistrationInput,
  verifyPassword,
  verifySessionToken,
} from './authUtils.ts';

test('hashPassword uses bcrypt and verifyPassword validates matching, wrong, and legacy scrypt hashes', () => {
  const hash1 = hashPassword('StrongPass!2026');
  const hash2 = hashPassword('StrongPass!2026');

  assert.match(hash1, /^\$2[aby]\$12\$/, 'Expected bcrypt hash with 12 salt rounds');
  assert.notEqual(hash1, 'StrongPass!2026');
  assert.notEqual(hash1, hash2, 'Bcrypt hashes must use unique random salts');
  assert.equal(verifyPassword('StrongPass!2026', hash1), true);
  assert.equal(verifyPassword('WrongPass!2026', hash1), false);
  assert.equal(verifyPassword('StrongPass!2026', 'malformed-hash'), false);

  // Backward compatibility with legacy scrypt hashes
  const legacySalt = crypto.randomBytes(16).toString('hex');
  const legacyDerived = crypto.scryptSync('LegacyPass!2026', legacySalt, 64).toString('hex');
  const legacyHash = `${legacySalt}:${legacyDerived}`;
  assert.equal(verifyPassword('LegacyPass!2026', legacyHash), true);
  assert.equal(verifyPassword('WrongLegacy!2026', legacyHash), false);
});

test('validateRegistrationInput validates name, email, and password constraints', () => {
  const ok = validateRegistrationInput({
    name: '  Alex Rivera  ',
    email: '  ADMIN@LiCode.dev ',
    password: 'SecurePassword!2026',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.name, 'Alex Rivera');
    assert.equal(ok.email, 'admin@licode.dev');
  }

  assert.equal(validateRegistrationInput({ name: 'A', email: 'a@b.co', password: 'Password123!' }).ok, false);
  assert.equal(validateRegistrationInput({ name: 'Alex', email: 'invalid-email', password: 'Password123!' }).ok, false);
  assert.equal(validateRegistrationInput({ name: 'Alex', email: 'alex@licode.dev', password: 'short' }).ok, false);
});

test('constantTimeStringEqual compares passcodes safely across equal and different lengths', () => {
  assert.equal(constantTimeStringEqual('setup-pass-2026', 'setup-pass-2026'), true);
  assert.equal(constantTimeStringEqual('setup-pass-2026', 'setup-pass-2027'), false);
  assert.equal(constantTimeStringEqual('short', 'much-longer-passcode'), false);
});

test('signSessionToken and verifySessionToken roundtrip and reject tampering', () => {
  const token = signSessionToken({
    id: 'u-1',
    email: 'admin@licode.dev',
    name: 'Admin User',
    role: 'admin',
    provider: 'local',
  });
  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.sub, 'u-1');
  assert.equal(payload.role, 'admin');

  const tampered = `${token.slice(0, -3)}xyz`;
  assert.equal(verifySessionToken(tampered), null);
});

test('evaluateRepoPermissions enforces global and repository RBAC hierarchy', () => {
  const adminPerms = evaluateRepoPermissions('admin', null, false);
  assert.equal(adminPerms.canDeleteRepo, true);
  assert.equal(adminPerms.canManageMembers, true);

  const maintainerPerms = evaluateRepoPermissions('developer', 'maintainer', false);
  assert.equal(maintainerPerms.canManageMembers, true);
  assert.equal(maintainerPerms.canDeleteRepo, false);

  const viewerPerms = evaluateRepoPermissions('viewer', 'viewer', false);
  assert.equal(viewerPerms.canView, true);
  assert.equal(viewerPerms.canEditCode, false);

  const anonPrivatePerms = evaluateRepoPermissions(null, null, false);
  assert.equal(anonPrivatePerms.canView, false);
});

test('SSRF and GitHub path validators reject traversal and private hosts', () => {
  assert.equal(isValidGitHubSegment('licode-org'), true);
  assert.equal(isValidGitHubSegment('../etc'), false);
  assert.equal(isValidGitHubFilePath('src/index.ts'), true);
  assert.equal(isValidGitHubFilePath('../../etc/passwd'), false);

  assert.equal(isSafeJiraSiteUrl('https://acme.atlassian.net'), true);
  assert.equal(isSafeJiraSiteUrl('http://acme.atlassian.net'), false);
  assert.equal(isSafeJiraSiteUrl('https://127.0.0.1/admin'), false);
  assert.equal(isSafeJiraSiteUrl('https://169.254.169.254/latest'), false);
});
