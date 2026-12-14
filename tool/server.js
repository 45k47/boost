import express from 'express';
import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { countCharacters, isSupportedLanguage } from './counter.js';

const app = express();
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
const dataDir = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : fileURLToPath(new URL('./data/', import.meta.url));
const dbFile = resolve(dataDir, 'db.json');

async function saveResult(result, onlyIfMissing) {
  await mkdir(dataDir, { recursive: true });
  const temporary = resolve(dataDir, `.db.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(result)}\n`, { flag: 'wx', mode: 0o600 });
    if (onlyIfMissing) {
      // Creating the link is atomic and fails if another result already exists.
      await link(temporary, dbFile);
    } else {
      await rename(temporary, dbFile);
    }
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

app.disable('x-powered-by');
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

app.get('/api/result', async (_request, response) => {
  try {
    response.json(JSON.parse(await readFile(dbFile, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return response.json(null);
    throw error;
  }
});

app.post('/api/result', express.json({ limit: '5mb' }), async (request, response) => {
  const { text, language } = request.body ?? {};
  if (!isSupportedLanguage(language)) {
    return response.status(400).json({ field: 'language', message: 'Выберите русский или английский язык.' });
  }
  if (typeof text !== 'string' || text.length === 0) {
    return response.status(400).json({ field: 'text', message: 'Вставьте текст для подсчёта.' });
  }

  const result = countCharacters(text, language);
  const onlyIfMissing = request.get('If-None-Match') === '*';
  try {
    await saveResult(result, onlyIfMissing);
  } catch (error) {
    if (onlyIfMissing && error.code === 'EEXIST') {
      return response.status(412).json({ message: 'Сохранённый результат уже есть.' });
    }
    throw error;
  }
  response.json(result);
});

app.use(express.static(publicDir));
app.use((error, _request, response, _next) => {
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ field: 'text', message: 'Текст слишком большой для подсчёта.' });
  }
  if (error.status >= 400 && error.status < 500) {
    return response.status(error.status).json({ message: 'Не удалось прочитать данные запроса.' });
  }
  console.error('Ошибка обработки запроса', error.code ?? error.name);
  response.status(500).json({ message: 'Не удалось обработать результат. Попробуйте ещё раз.' });
});

const server = app.listen(port, host);
server.on('listening', () => {
  console.log(`Счётчик символов: http://${host}:${server.address().port}`);
});
server.on('error', (error) => {
  console.error('Не удалось запустить счётчик', error.code ?? error.name);
  process.exitCode = 1;
});
