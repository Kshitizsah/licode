import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectProgramNeedsInput,
  isStdinEofError,
  stripCommentsForStdinScan,
} from './stdinDetector';

test('detectProgramNeedsInput identifies Python programs with input() and skips non-input programs', () => {
  const noInput = `
def reconcile(a, b):
    return a + b

print(reconcile(10, 20))
`;
  assert.equal(detectProgramNeedsInput(noInput, 'python').needsInput, false);
  assert.equal(detectProgramNeedsInput(noInput, 'python').supportsLiveInteractive, true);

  const withInput = `
name = input("Enter your name: ")
print(f"Hello {name}")
`;
  const detected = detectProgramNeedsInput(withInput, 'python');
  assert.equal(detected.needsInput, true);
  assert.deepEqual(detected.reasons, ['input()']);
});

test('detectProgramNeedsInput ignores commented-out or string-literal input calls', () => {
  const commentedPy = `
# name = input("Enter your name: ")
msg = "Use input() to read data"
print(msg)
`;
  assert.equal(detectProgramNeedsInput(commentedPy, 'python').needsInput, false);

  const commentedCpp = `
// int x; std::cin >> x;
/* scanf("%d", &x); */
#include <iostream>
int main() { std::cout << "cin >> test" << std::endl; }
`;
  assert.equal(detectProgramNeedsInput(commentedCpp, 'cpp').needsInput, false);
});

test('detectProgramNeedsInput handles C, C++, JS/TS, Bash, Go, and Java accurately', () => {
  assert.equal(
    detectProgramNeedsInput('#include <stdio.h>\nint main(){int n; scanf("%d", &n); return 0;}', 'c').needsInput,
    true
  );
  assert.equal(
    detectProgramNeedsInput('#include <iostream>\nint main(){int n; std::cin >> n; std::cout << n;}', 'cpp').needsInput,
    true
  );
  assert.equal(
    detectProgramNeedsInput('const fs = require("fs"); const data = fs.readFileSync(0, "utf8");', 'javascript').needsInput,
    true
  );
  assert.equal(
    detectProgramNeedsInput('console.log("no input needed");', 'typescript').needsInput,
    false
  );
  assert.equal(
    detectProgramNeedsInput('read -p "Name: " user\necho "Hi $user"', 'bash').needsInput,
    true
  );

  const goRes = detectProgramNeedsInput('package main\nimport "fmt"\nfunc main(){var x int; fmt.Scan(&x)}', 'go');
  assert.equal(goRes.needsInput, true);
  assert.equal(goRes.supportsLiveInteractive, false);

  const javaRes = detectProgramNeedsInput('import java.util.*; class Main { public static void main(String[] a){ Scanner s = new Scanner(System.in); } }', 'java');
  assert.equal(javaRes.needsInput, true);
  assert.equal(javaRes.supportsLiveInteractive, false);
});

test('stripCommentsForStdinScan and isStdinEofError behave deterministically', () => {
  assert.equal(stripCommentsForStdinScan('x = 1 # comment\ny = 2', 'python').includes('comment'), false);
  assert.equal(isStdinEofError('Traceback...\nEOFError: EOF when reading a line'), true);
  assert.equal(isStdinEofError('ZeroDivisionError: division by zero'), false);
});
