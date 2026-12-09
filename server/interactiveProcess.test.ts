import test from 'node:test';
import assert from 'node:assert/strict';
import { startInteractiveExecution } from './interactiveProcess';

test('startInteractiveExecution streams Python input() prompts and accepts live manual stdin', async () => {
  const code = `
name = input("Enter name: ")
num = int(input("Enter number: "))
print(f"Result: {name} => {num * 3}")
`.trim();

  let stdout = '';
  let stderr = '';
  let exitCode = -1;
  let sentFirst = false;
  let sentSecond = false;

  await new Promise<void>((resolve, reject) => {
    let sessionRef: { sendStdin: (line: string) => void; kill: () => void } | null = null;

    void startInteractiveExecution(
      { code, language: 'python', entryPath: 'main.py' },
      {
        onReady: () => {},
        onStdout: (chunk) => {
          stdout += chunk;
          if (!sentFirst && stdout.includes('Enter name:')) {
            sentFirst = true;
            sessionRef?.sendStdin('Ada');
          } else if (!sentSecond && stdout.includes('Enter number:')) {
            sentSecond = true;
            sessionRef?.sendStdin('14');
          }
        },
        onStderr: (chunk) => {
          stderr += chunk;
        },
        onExit: (info) => {
          exitCode = info.exitCode;
          resolve();
        },
      }
    )
      .then((s) => {
        sessionRef = s;
        // Handle case where prompt arrived before promise resolved
        if (!sentFirst && stdout.includes('Enter name:')) {
          sentFirst = true;
          s.sendStdin('Ada');
        }
      })
      .catch(reject);
  });

  assert.equal(exitCode, 0);
  assert.equal(stderr, '');
  assert.ok(stdout.includes('Enter name:'));
  assert.ok(stdout.includes('Result: Ada => 42'));
});

test('startInteractiveExecution runs C scanf interactively with unbuffered prompts', async () => {
  const code = `
#include <stdio.h>
int main() {
  int a = 0, b = 0;
  printf("Enter two numbers: ");
  scanf("%d %d", &a, &b);
  printf("Sum = %d\\n", a + b);
  return 0;
}
`.trim();

  let stdout = '';
  let exitCode = -1;
  let sent = false;

  await new Promise<void>((resolve, reject) => {
    let sessionRef: { sendStdin: (line: string) => void } | null = null;
    void startInteractiveExecution(
      { code, language: 'c', entryPath: 'main.c' },
      {
        onReady: () => {},
        onStdout: (chunk) => {
          stdout += chunk;
          if (!sent && stdout.includes('Enter two numbers:')) {
            sent = true;
            sessionRef?.sendStdin('12 30');
          }
        },
        onStderr: () => {},
        onExit: (info) => {
          exitCode = info.exitCode;
          resolve();
        },
      }
    )
      .then((s) => {
        sessionRef = s;
        if (!sent && stdout.includes('Enter two numbers:')) {
          sent = true;
          s.sendStdin('12 30');
        }
      })
      .catch(reject);
  });

  assert.equal(exitCode, 0);
  assert.ok(stdout.includes('Sum = 42'));
});
