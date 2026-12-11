import assert from 'node:assert/strict';
import { test } from 'node:test';
import { refuseTarget } from './target.ts';

const LOCAL_DB = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const LOCAL_API = 'http://127.0.0.1:54321';
const HOSTED_DB =
  'postgresql://postgres.ref:hunter2@aws-0-eu-west-1.pooler.supabase.com:5432/postgres';
const HOSTED_API = 'https://ref.supabase.co';
const TLS = '?sslmode=verify-full&sslrootcert=scripts/import/data/prod-ca-2021.crt';

test('the local stack needs no flag', () => {
  assert.equal(refuseTarget(LOCAL_DB, LOCAL_API, false), null);
});

test('the hosted project needs --remote and verified TLS', () => {
  assert.equal(refuseTarget(HOSTED_DB + TLS, HOSTED_API, true), null);
  assert.match(refuseTarget(HOSTED_DB + TLS, HOSTED_API, false)!, /import:remote/);
  for (const weak of ['', '?sslmode=require', '?sslmode=no-verify', '?sslmode=verify-full']) {
    assert.match(refuseTarget(HOSTED_DB + weak, HOSTED_API, true)!, /verify-full/, weak);
  }
  assert.match(refuseTarget(HOSTED_DB + TLS, 'http://ref.supabase.co', true)!, /https/);
});

test('--remote with the local settings is refused', () => {
  assert.match(refuseTarget(LOCAL_DB, LOCAL_API, true)!, /this machine/);
});

test('a database and an API from different places are refused', () => {
  for (const remote of [true, false]) {
    assert.match(refuseTarget(HOSTED_DB + TLS, LOCAL_API, remote)!, /not the same project/);
    assert.match(refuseTarget(LOCAL_DB, HOSTED_API, remote)!, /not the same project/);
  }
});

test('messages never quote the URL (it holds the password)', () => {
  for (const message of [
    refuseTarget(HOSTED_DB, HOSTED_API, true),
    refuseTarget(HOSTED_DB, HOSTED_API, false),
    refuseTarget(HOSTED_DB, LOCAL_API, true),
  ]) {
    assert.doesNotMatch(message!, /hunter2/);
  }
});
