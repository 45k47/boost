const categories = [
  ['vowels', 'Гласные буквы'],
  ['consonants', 'Согласные буквы'],
  ['otherLetters', 'Прочие буквы'],
  ['digits', 'Десятичные цифры'],
  ['spaces', 'Пробелы'],
  ['tabs', 'Горизонтальные табуляции'],
  ['lf', 'Символы перевода строки (LF)'],
  ['cr', 'Возвраты каретки (CR)'],
  ['otherBreaks', 'Другие разделители строк'],
  ['punctuation', 'Знаки препинания'],
  ['symbols', 'Специальные символы'],
  ['other', 'Прочие знаки'],
];

const form = document.querySelector('form');
const language = document.querySelector('#language');
const preview = document.querySelector('#preview');
const pasteButton = document.querySelector('#paste');
const countButton = document.querySelector('#count');
const categoryOptions = document.querySelector('#category-options');
const languageError = document.querySelector('#language-error');
const pasteError = document.querySelector('#paste-error');
const countError = document.querySelector('#count-error');
const restoreError = document.querySelector('#restore-error');
const resultPanel = document.querySelector('#result');
const resultHeading = document.querySelector('#result-heading');
const total = document.querySelector('#total');
const breaks = document.querySelector('#breaks');
const categoryTable = document.querySelector('#category-table');
const categoryRows = document.querySelector('#category-rows');
const status = document.querySelector('#status');
const formatNumber = new Intl.NumberFormat('ru-RU');

let sourceText = '';
let currentResult = null;
let busy = false;

for (const [key, name] of categories) {
  const label = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.value = key;
  checkbox.checked = true;
  label.append(checkbox, document.createTextNode(name));
  categoryOptions.append(label);
}

function renderRows() {
  if (!currentResult) return;
  const rows = [];
  const selected = new Set([...categoryOptions.querySelectorAll(':checked')].map((checkbox) => checkbox.value));

  for (const [key, name] of categories) {
    if (!selected.has(key)) continue;
    const row = document.createElement('tr');
    const label = document.createElement('th');
    const value = document.createElement('td');
    row.dataset.category = key;
    label.scope = 'row';
    label.textContent = name;
    value.textContent = formatNumber.format(currentResult.counts[key]);
    row.append(label, value);
    rows.push(row);
  }

  categoryRows.replaceChildren(...rows);
  categoryTable.hidden = rows.length === 0;
}

function showResult(result, restored = false) {
  currentResult = result;
  restoreError.textContent = '';
  const resultLanguage = result.language === 'ru' ? 'русский' : 'английский';
  const heading = restored ? `Последний результат · ${resultLanguage}` : 'Результат подсчёта';
  resultHeading.textContent = heading;
  total.textContent = formatNumber.format(result.total);
  breaks.textContent = formatNumber.format(result.lineBreaks);
  renderRows();
  resultPanel.hidden = false;
  status.textContent = `${heading}. Всего знаков ${total.textContent}, переносов строк ${breaks.textContent}.`;
}

function clearResult() {
  currentResult = null;
  restoreError.textContent = '';
  resultPanel.hidden = true;
  status.textContent = '';
}

function setBusy(isBusy) {
  busy = isBusy;
  language.disabled = isBusy;
  pasteButton.setAttribute('aria-disabled', String(isBusy));
  countButton.setAttribute('aria-disabled', String(isBusy));
}

document.querySelector('.theme-switch').addEventListener('change', (event) => {
  document.documentElement.dataset.theme = event.target.value;
});

categoryOptions.addEventListener('change', renderRows);

language.addEventListener('change', () => {
  language.removeAttribute('aria-invalid');
  languageError.textContent = '';
  if (currentResult?.language !== language.value) clearResult();
});

pasteButton.addEventListener('click', async () => {
  if (busy) return;
  pasteError.textContent = '';
  countError.textContent = '';
  setBusy(true);
  try {
    const clipboardText = await navigator.clipboard.readText();
    if (clipboardText.length === 0) {
      pasteError.textContent = 'В буфере обмена нет текста. Скопируйте текст и попробуйте ещё раз.';
      return;
    }
    // The preview normalizes line endings. Count using the unchanged clipboard string.
    sourceText = clipboardText;
    preview.value = sourceText;
    clearResult();
    status.textContent = 'Текст вставлен.';
  } catch {
    pasteError.textContent = 'Не удалось прочитать буфер обмена. Разрешите браузеру доступ к буферу и попробуйте ещё раз.';
  } finally {
    setBusy(false);
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  countError.textContent = '';
  if (language.value === '') {
    languageError.textContent = 'Выберите русский или английский язык.';
    language.setAttribute('aria-invalid', 'true');
    language.focus();
    return;
  }
  if (sourceText.length === 0) {
    pasteError.textContent = 'Вставьте текст для подсчёта.';
    pasteButton.focus();
    return;
  }

  setBusy(true);
  countButton.textContent = 'Считаем…';
  try {
    const response = await fetch('/api/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: sourceText, language: language.value }),
    });
    const result = await response.json();
    if (!response.ok) {
      countError.textContent = result.message;
      return;
    }
    showResult(result);
  } catch {
    countError.textContent = 'Связь с приложением прервалась. Попробуйте посчитать ещё раз.';
  } finally {
    countButton.textContent = 'Посчитать';
    setBusy(false);
  }
});

async function restoreResult() {
  try {
    const response = await fetch('/api/result');
    if (!response.ok) throw new Error('Result unavailable');
    const result = await response.json();
    if (result && language.value === '' && sourceText.length === 0 && !currentResult) {
      showResult(result, true);
    }
  } catch {
    if (sourceText.length === 0 && !currentResult) {
      restoreError.textContent = 'Не удалось загрузить последний результат. Обновите страницу или посчитайте новый текст.';
    }
  }
}

restoreResult();
