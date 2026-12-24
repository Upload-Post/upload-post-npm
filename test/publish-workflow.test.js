// Publishing rights stay in a job that only handles the finished package, and
// every action is pinned to a commit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs
  .readFileSync(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8')
  .replace(/(^|\s)#.*$/gm, '');
const [head, build, tests, publish] = workflow.split(/^ {2}(?:build|test|publish):\n/m);

test('every action is pinned to a commit', () => {
  const uses = workflow.match(/uses: .*/g);
  assert.ok(uses.length > 0);
  for (const line of uses) assert.match(line, /@[0-9a-f]{40}\s*$/);
});

test('the build and test jobs have read-only access and no secrets', () => {
  assert.doesNotMatch(head, /permissions:/);
  for (const job of [build, tests]) {
    assert.match(job, /permissions:\n {6}contents: read\n {4}\S/);
    assert.doesNotMatch(job, /secrets\.|github\.token/);
  }
});

test('dependencies are only installed in the test job', () => {
  assert.doesNotMatch(build, /npx |npm (ci|install|run|test)/);
  assert.match(tests, /npm ci[^]*npm test/);
  assert.match(publish, /needs: \[build, test\]/);
});

test('the publish job takes the tarball by the ID the build job reported', () => {
  assert.match(build, /artifact_id: \$\{\{ steps\.upload\.outputs\.artifact-id \}\}/);
  assert.match(build, /id: upload\n(?: {8}if: .*\n)? {8}uses: actions\/upload-artifact@/);
  const download = publish.split('actions/download-artifact@')[1].split(/^ {6}- /m)[0];
  assert.match(download, /artifact-ids: \$\{\{ needs\.build\.outputs\.artifact_id \}\}/);
  assert.doesNotMatch(download, /^ +(name|pattern):/m);
});

test('the publish job runs no project code', () => {
  assert.match(publish, /id-token: write/);
  assert.doesNotMatch(publish, /actions\/checkout|npx |npm (ci|install|run|test|pack)/);
  for (const line of publish.match(/npm publish .*/g)) assert.match(line, /--ignore-scripts/);
});
