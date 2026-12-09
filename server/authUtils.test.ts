import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRepoPermissions,
  hashPassword,
  isSafeJiraSiteUrl,
  isValidGitHubFilePath,
  isValidGitHubSegment,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './authUtils';

test('hashPassword and verifyPassword validate matching and reject wrong passwords', () => {
  const hash = hashPassword('StrongPass!2026');
  assert.equal(verifyPassword('StrongPass!2026', hash), true);
  assert.equal(verifyPassword('WrongPass!2026', hash), false);
  assert.equal(verifyPassword('StrongPass!2026', 'malformed-hash'), false);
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
