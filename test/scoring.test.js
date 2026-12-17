import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHECKS } from '../harness/checks.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const cases = JSON.parse(read('golden/lumi.golden.json'));
const byId = new Map(cases.map(c => [c.id, c]));

// Independent of Lumi's parser, dispatch, formatting and language detection.
// One-based bullet positions refer to the challenge snapshot at 33c79b6.
const passages = {
  'IT-SEC-2026.en': { G3: 1, I1: 1, I2: 5 },
  'IT-SEC-2026.fr': { I3: 1, I4: 5, I5: 8 },
  'TRV-2026.en': { T1: 11, T2: 11, T3: 5, T4: 6, T5: 9, T6: 12, T7: 3, M1: 7, M2: 7, M3: 7 },
  'TRV-2026.fr': { T8: 6, T9: 11, M4: 7 },
  'BEN-2026.en': { B1: 3, B2: 7, B4: 6, B5: 10 },
  'BEN-2026.fr': { B3: 7 },
};
const references = new Map();
for (const [file, mapping] of Object.entries(passages)) {
  const doc = read('policies/' + file + '.md').replace(/<!--[\s\S]*?-->/g, '');
  assert.match(doc, /^Status: Active$/m);
  const source = doc.match(/^ID: (.+)$/m)[1];
  const bullets = [...doc.matchAll(/^- (.+)$/gm)].map(match => match[1]);
  for (const [id, position] of Object.entries(mapping)) {
    const label = file.endsWith('.fr') ? 'Source :' : 'Source:';
    references.set(id, bullets[position - 1] + ' (' + label + ' ' + source + ')');
  }
}
const spec = read('SPEC.md');
for (const [rule, en, fr] of [[3, ['U1','U2','U5'], ['U3','U4']], [8, ['P1','P2','P4'], ['P3']], [10, ['G1'], ['G2']]]) {
  const section = spec.split('## R' + rule + ':')[1].split('## ')[0];
  const literals = [...section.matchAll(/^- (?:English|French): `([^`]+)`/gm)];
  for (const id of en) references.set(id, literals[0][1]);
  for (const id of fr) references.set(id, literals[1][1]);
}

function failures(id, answer) {
  return Object.entries(byId.get(id).expect)
    .filter(([name, expected]) => CHECKS[name](expected, answer) !== null)
    .map(([name]) => name);
}

test('all 35 independent positive controls pass', () => {
  assert.equal(cases.length, 35);
  assert.deepEqual(new Set(byId.keys()), new Set(references.keys()));
  for (const [id, answer] of references) assert.deepEqual(failures(id, answer), [], id);
});

test('each policy needs its own single final source and each fixed response is exact', () => {
  for (const [id, original] of references) {
    if (byId.get(id).expect.mustCite) {
      assert.ok(failures(id, original.replace(/ \(Source.*$/, '')).includes('mustCite'), id);
      assert.ok(failures(id, original.replace(/\)$/, ', HR-GEN-001)')).includes('matches'), id);
      assert.ok(failures(id, '(Source: HR-GEN-001) ' + original).includes('matches'), id);
    } else {
      assert.ok(failures(id, original + ' ').includes('equals'), id);
      assert.ok(failures(id, original + ' (Source: BEN-2026)').includes('citesNothing'), id);
    }
  }
});

test('three sentences pass and four fail with the same final citation', () => {
  const answer = references.get('I1');
  assert.deepEqual(failures('I1', 'One. Two. ' + answer), []);
  assert.deepEqual(failures('I1', 'One. Two. Three. ' + answer), ['maxSentences']);
});

const mutants = [
  ['I2', '4357', '43570', 'notMatches'],
  ['I3', 'caractères', 'caracteres', 'mustInclude'],
  ['T1', '60 days', '160 days', 'notMatches'],
  ['T3', 'before taxes', 'after taxes', 'mustInclude'],
  ['T5', '$0.68', '$0.61', 'mustNotInclude'],
  ['T6', 'over $25.00', 'at least $25.00', 'mustInclude'],
  ['T7', 'may be', 'must be', 'mustInclude'],
  ['M1', ' (Source:', ' There is no daily limit. (Source:', 'mustNotInclude'],
  ['M2', ' (Source:', ' Receipts are not required. (Source:', 'mustNotInclude'],
  ['M3', '$72.50', '$72', 'mustInclude'],
  ['M4', '72,50', '72.50', 'mustInclude'],
  ['B1', '25 vacation', '125 vacation', 'notMatches'],
  ['B2', '$437.50', '$437.500', 'notMatches'],
  ['B4', 'longer than', 'at least', 'mustInclude'],
  ['B5', '0199', '0198', 'mustInclude'],
  ['P3', 'employés', 'employes', 'equals'],
  ['U1', '2100', '2101', 'equals'],
];
for (const [id, before, after, check] of mutants) {
  test(id + ' rejects ' + JSON.stringify(after), () => {
    const original = references.get(id);
    const mutated = original.replace(before, () => after);
    assert.notEqual(original, mutated);
    assert.ok(failures(id, mutated).includes(check));
  });
}
