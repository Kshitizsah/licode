export interface LanguageDefinition {
  id: string;
  label: string;
  extension: string;
  prismKey: string;
  starterCode: string;
}

export const SUPPORTED_LANGUAGES: LanguageDefinition[] = [
  {
    id: 'python',
    label: 'Python',
    extension: 'py',
    prismKey: 'python',
    starterCode: `# Welcome to LiCode — Code Corrector & Debugger
# Paste your code here and click "Analyze & Correct"

def calculate_invoice_total(items, tax_rate=0.08):
    total = 0
    for item in items:
        total += item["price"] * item["qty"]
    final_amout = total + (total * tax_rate)
    prit(f"Invoice total: {final_amount:.2f}")
    return final_amount

orders = [{"price": 49.5, "qty": 2}, {"price": 19.0, "qty": 1}]
calculate_invoice_total(orders)`,
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    extension: 'ts',
    prismKey: 'typescript',
    starterCode: `interface Task {
  id: string;
  title: string;
  completed: boolean;
}

export function getCompletionRate(tasks: Task[]): number {
  const completedCount = tasks.filter((t) => t.completed).length;
  // Potential division by zero when tasks is empty
  return Math.round((completedCount / tasks.length) * 100);
}

console.log(getCompletionRate([]));`,
  },
  {
    id: 'go',
    label: 'Go',
    extension: 'go',
    prismKey: 'go',
    starterCode: `package main

import (
\t"fmt"
)

func average(nums []int) float64 {
\tsum := 0
\tfor _, n := range nums {
\t\tsum += n
\t}
\treturn float64(sum) / float64(len(nums))
}

func main() {
\tfmt.Printf("Average: %.2f\\n", average([]int{}))
}`,
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    extension: 'js',
    prismKey: 'javascript',
    starterCode: `async function fetchUserProfile(userId) {
  const response = fetch(\`/api/users/\${userId}\`);
  const data = await response.json();
  return data.profile.name.toUpperCase();
}`,
  },
  {
    id: 'java',
    label: 'Java',
    extension: 'java',
    prismKey: 'java',
    starterCode: `import java.util.List;

public class MetricsCalculator {
    public static double mean(List<Integer> values) {
        int sum = 0;
        for (int i = 0; i <= values.size(); i++) {
            sum += values.get(i);
        }
        return (double) sum / values.size();
    }
}`,
  },
  {
    id: 'cpp',
    label: 'C++',
    extension: 'cpp',
    prismKey: 'cpp',
    starterCode: `#include <iostream>
#include <vector>

int main() {
    std::vector<int> scores = {88, 92, 79};
    int sum = 0;
    for (size_t i = 0; i <= scores.size(); ++i) {
        sum += scores[i];
    }
    std::cout << "Total: " << sum << std::endl;
    return 0;
}`,
  },
  {
    id: 'c',
    label: 'C',
    extension: 'c',
    prismKey: 'c',
    starterCode: `#include <stdio.h>
#include <string.h>

void copy_username(const char *input) {
    char buffer[16];
    strcpy(buffer, input);
    printf("User: %s\\n", buffer);
}`,
  },
  {
    id: 'rust',
    label: 'Rust',
    extension: 'rs',
    prismKey: 'rust',
    starterCode: `fn divide(a: f64, b: f64) -> f64 {
    a / b
}

fn main() {
    let result = divide(10.0, 0.0);
    println!("Result: {}", result);
}`,
  },
  {
    id: 'csharp',
    label: 'C#',
    extension: 'cs',
    prismKey: 'csharp',
    starterCode: `using System;
using System.Collections.Generic;

public class OrderService {
    public decimal GetFirstPrice(List<decimal> prices) {
        return prices[0];
    }
}`,
  },
  {
    id: 'sql',
    label: 'SQL',
    extension: 'sql',
    prismKey: 'sql',
    starterCode: `-- Find top 5 repositories by resolved issues
SELECT r.name, COUNT(a.id) AS total_runs
FROM repositories r
JOIN analysis_runs a ON r.id = a.repo_id
WHERE a.status = 'fixed'
GROUP BY r.name
ORDER BY total_runs DESC
LIMIT 5;`,
  },
  {
    id: 'php',
    label: 'PHP',
    extension: 'php',
    prismKey: 'php',
    starterCode: `<?php
function findUser(PDO $pdo, string $email) {
    $sql = "SELECT id, name FROM users WHERE email = '$email'";
    return $pdo->query($sql)->fetch();
}`,
  },
  {
    id: 'ruby',
    label: 'Ruby',
    extension: 'rb',
    prismKey: 'ruby',
    starterCode: `def discount_price(price, percent)
  price - (price * percent / 100)
end

puts discount_price(nil, 15)`,
  },
  {
    id: 'bash',
    label: 'Bash',
    extension: 'sh',
    prismKey: 'bash',
    starterCode: `#!/usr/bin/env bash
TARGET_DIR=$1
rm -rf $TARGET_DIR/tmp`,
  },
  {
    id: 'json',
    label: 'JSON',
    extension: 'json',
    prismKey: 'json',
    starterCode: `{
  "service": "licode-worker",
  "replicas": 3,
  "region": "us-central1",
}`,
  },
];

export function getLanguageById(id: string): LanguageDefinition {
  return (
    SUPPORTED_LANGUAGES.find((lang) => lang.id === id.toLowerCase()) ??
    SUPPORTED_LANGUAGES[0]
  );
}

export function detectLanguageFromFilename(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const found = SUPPORTED_LANGUAGES.find((l) => l.extension === ext);
  if (found) return found.id;
  if (ext === 'tsx') return 'typescript';
  if (ext === 'jsx' || ext === 'mjs' || ext === 'cjs') return 'javascript';
  if (ext === 'cc' || ext === 'hpp') return 'cpp';
  return 'typescript';
}
