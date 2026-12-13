function inBothCases(letters) {
  return new Set(letters + letters.toUpperCase());
}

const languages = new Map([
  ['ru', {
    vowels: inBothCases('аеёиоуыэюя'),
    consonants: inBothCases('бвгджзйклмнпрстфхцчшщ'),
  }],
  ['en', {
    vowels: inBothCases('aeiou'),
    consonants: inBothCases('bcdfghjklmnpqrstvwxz'),
  }],
]);

const otherBreaks = new Set('\u0085\u2028\u2029\v\f');

function categoryOf(sign, { vowels, consonants }) {
  if (vowels.has(sign)) return 'vowels';
  if (consonants.has(sign)) return 'consonants';
  if (/\p{L}/u.test(sign)) return 'otherLetters';
  if (/\p{Nd}/u.test(sign)) return 'digits';
  if (/\p{Zs}/u.test(sign)) return 'spaces';
  if (sign === '\t') return 'tabs';
  if (sign === '\n') return 'lf';
  if (sign === '\r') return 'cr';
  if (otherBreaks.has(sign)) return 'otherBreaks';
  if (/\p{P}/u.test(sign)) return 'punctuation';
  if (/\p{S}/u.test(sign)) return 'symbols';
  return 'other';
}

export function isSupportedLanguage(language) {
  return languages.has(language);
}

export function countCharacters(text, language) {
  const alphabet = languages.get(language);
  const counts = {
    vowels: 0, consonants: 0, otherLetters: 0, digits: 0, spaces: 0, tabs: 0,
    lf: 0, cr: 0, otherBreaks: 0, punctuation: 0, symbols: 0, other: 0,
  };
  let total = 0;
  let lineBreaks = 0;
  let previousSign = '';

  for (const sign of text) {
    const category = categoryOf(sign, alphabet);
    total += 1;
    counts[category] += 1;
    if (category === 'cr' || category === 'otherBreaks' || (category === 'lf' && previousSign !== '\r')) {
      lineBreaks += 1;
    }
    previousSign = sign;
  }

  return { language, total, lineBreaks, counts };
}
