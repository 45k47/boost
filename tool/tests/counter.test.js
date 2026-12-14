import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const toolDir = new URL('../', import.meta.url);
const dataDir = await mkdtemp(join(tmpdir(), 'counter-test-'));
let server;
let origin;

async function startServer() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: toolDir,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dataDir },
  });
  await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Сервер не запустился вовремя.')), 5000);
    server.once('error', (error) => { clearTimeout(timer); reject(error); });
    server.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Сервер завершился с кодом ${code}: ${output}`)); });
    server.stderr.on('data', (chunk) => { output += chunk; });
    server.stdout.on('data', (chunk) => {
      output += chunk;
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (address) {
        origin = address;
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

async function stopServer() {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const stopped = once(server, 'exit');
  server.kill();
  await stopped;
}

async function latest() {
  const response = await fetch(`${origin}/api/result`);
  assert.equal(response.status, 200);
  return response.json();
}

function submit(body, headers = {}) {
  return fetch(`${origin}/api/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function verifyCount(text, language, total, lineBreaks, counts) {
  const response = await submit({ text, language });
  assert.equal(response.status, 200);
  const result = await response.json();
  const nonzero = Object.fromEntries(Object.entries(result.counts).filter(([, value]) => value !== 0));
  assert.deepEqual({ language: result.language, total: result.total, lineBreaks: result.lineBreaks, counts: nonzero },
    { language, total, lineBreaks, counts });
  assert.equal(Object.keys(result.counts).length, 12);
  assert.equal(Object.values(result.counts).reduce((sum, count) => sum + count, 0), total);
  return result;
}

before(startServer);
after(async () => {
  await stopServer();
  await rm(dataDir, { recursive: true, force: true });
});

test('Страница доступна, пустая база возвращает пустой результат', async () => {
  const response = await fetch(origin);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<title>Счётчик символов<\/title>/);
  assert.equal(await latest(), null);
});

test('Восстановление записывает сводку только в пустое хранилище', async () => {
  const guard = { 'If-None-Match': '*' };
  const responses = await Promise.all([
    submit({ text: 'тест', language: 'ru' }, guard),
    submit({ text: 'a', language: 'en' }, guard),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 412]);
  const saved = await responses.find((response) => response.ok).json();
  assert.deepEqual(await latest(), saved);
});

test('Оба контрольных примера из брифа', async () => {
  await verifyCount('А,\t2\r\n', 'ru', 6, 1, { vowels: 1, digits: 1, tabs: 1, lf: 1, cr: 1, punctuation: 1 });
  await verifyCount('cAt Y👍🏽', 'en', 7, 0, { vowels: 1, consonants: 2, otherLetters: 1, spaces: 1, symbols: 2 });
});

test('Дополнительный случай: смешанные переносы строк', async () => {
  await verifyCount('А\r\nБ\rВ\nГ\u2028Д\u2029Е\u0085Ж\vЗ\f', 'ru', 17, 8,
    { vowels: 2, consonants: 6, lf: 2, cr: 2, otherBreaks: 5 });
});

test('Дополнительный случай: смешанный алфавит и составные символы', async () => {
  const text = 'ЁЯ yЬ\u00a0٣ «e\u0301» 👍🏽';
  const common = { digits: 1, spaces: 4, punctuation: 2, symbols: 2, other: 1 };
  await verifyCount(text, 'ru', 15, 0, { ...common, vowels: 2, otherLetters: 3 });
  await verifyCount(text, 'en', 15, 0, { ...common, vowels: 1, otherLetters: 4 });
  await verifyCount('А', 'ru', 1, 0, { vowels: 1 });
  await verifyCount('А', 'en', 1, 0, { otherLetters: 1 });
});

test('Некорректный запрос сохраняет предыдущий результат', async () => {
  const saved = await verifyCount('тест', 'ru', 4, 0, { vowels: 1, consonants: 3 });
  for (const body of [
    { language: 'ru' }, { text: 'тест' }, { text: '', language: 'ru' },
    { text: 'тест', language: 'fr' }, { text: 'тест', language: -1 }, { text: 10, language: 'ru' },
  ]) {
    const response = await submit(body);
    assert.equal(response.status, 400);
    assert.ok((await response.json()).message);
  }
  const malformed = await fetch(`${origin}/api/result`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(malformed.status, 400);
  assert.equal((await submit({ text: 'a'.repeat(5 * 1024 * 1024), language: 'en' })).status, 413);
  assert.deepEqual(await latest(), saved);
});

test('Пробелы, кавычки, числа, даты в тексте и длинный ввод', async () => {
  await verifyCount(' \u00a0\t', 'ru', 3, 0, { spaces: 2, tabs: 1 });
  await verifyCount('"«тест»"', 'ru', 8, 0, { vowels: 1, consonants: 3, punctuation: 4 });
  await verifyCount('-12 31/99/2026', 'ru', 14, 0, { digits: 10, spaces: 1, punctuation: 3 });
  await verifyCount('тест👍🏽\n'.repeat(30_000), 'ru', 210_000, 30_000,
    { vowels: 30_000, consonants: 90_000, symbols: 60_000, lf: 30_000 });
});

test('Последняя сводка восстанавливается после перезапуска, текст не записан', async () => {
  const saved = await verifyCount('тест', 'ru', 4, 0, { vowels: 1, consonants: 3 });
  assert.deepEqual(JSON.parse(await readFile(join(dataDir, 'db.json'), 'utf8')), saved);
  assert.deepEqual(Object.keys(saved).sort(), ['counts', 'language', 'lineBreaks', 'total']);
  await stopServer();
  await startServer();
  assert.deepEqual(await latest(), saved);
});
