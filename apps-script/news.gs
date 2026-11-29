/**
 * SNEWS — новини на головному екрані.
 * Вставте цей файл у проєкт Google Apps Script окремим файлом (наприклад, news.gs).
 * Інструкція: apps-script/README.md
 *
 * Дії, які викликає застосунок:
 *   news      → список новин для працівника
 *   newsread  → { id } позначити новину прочитаною
 *   newsack   → { id } підтвердити ознайомлення (для важливих новин), повертає оновлений список
 *
 * Кожна функція отримує emp — працівника, якого ваш скрипт уже знайшов за токеном
 * (так само, як для дій messages / appeals). Потрібні поля: emp.code, emp.name, emp.dept.
 */

const NEWS_SHEET = 'Новини';
const NEWS_LOG_SHEET = 'Новини_прочитання';
const NEWS_MAX = 50;

/** Таблиця, у якій лежать новини. Якщо скрипт НЕ привʼязаний до таблиці — замініть на SpreadsheetApp.openById('ID_таблиці'). */
function newsBook_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

/** Запустіть один раз вручну з редактора: створить обидва листи із заголовками і прапорцями. */
function setupNewsSheets() {
  const ss = newsBook_();
  let sh = ss.getSheetByName(NEWS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(NEWS_SHEET);
    sh.appendRow(['ID', 'Дата', 'Заголовок', 'Текст', 'Фото (посилання)', 'Закріпити', 'Важлива', 'Для кого (відділи через кому)', 'Показувати до']);
    sh.setFrozenRows(1);
    sh.getRange('A1:I1').setFontWeight('bold');
    sh.getRange('F2:G1000').insertCheckboxes();
    sh.getRange('B2:B1000').setNumberFormat('dd.MM.yyyy HH:mm');
    sh.getRange('I2:I1000').setNumberFormat('dd.MM.yyyy');
    sh.setColumnWidth(3, 260); sh.setColumnWidth(4, 420);
  }
  let log = ss.getSheetByName(NEWS_LOG_SHEET);
  if (!log) {
    log = ss.insertSheet(NEWS_LOG_SHEET);
    log.appendRow(['Час', 'ID новини', 'Код працівника', 'Імʼя', 'Дія']);
    log.setFrozenRows(1);
    log.getRange('A1:E1').setFontWeight('bold');
  }
}

/** Дія "news" */
function newsList_(emp) {
  const ss = newsBook_();
  const sh = ss.getSheetByName(NEWS_SHEET);
  if (!sh || sh.getLastRow() < 2) return { ok: true, items: [] };

  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues();
  const log = newsLogFor_(ss, emp.code);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const myDept = String(emp.dept || '').trim().toLowerCase();

  const items = [];
  rows.forEach(r => {
    const id = String(r[0] || '').trim(), date = r[1], title = String(r[2] || '').trim();
    if (!id || !title) return;
    if (date instanceof Date && date > now) return;                 // запланована на майбутнє — ще не показуємо
    if (r[8] instanceof Date && r[8] < today) return;               // "Показувати до" минуло
    const forWho = String(r[7] || '').trim();
    if (forWho) {
      const depts = forWho.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      if (depts.length && depts.indexOf(myDept) < 0) return;        // новина не для цього відділу
    }
    const st = log[id] || {};
    items.push({
      id: id,
      date: date instanceof Date ? date.toISOString() : String(date || ''),
      title: title,
      text: String(r[3] || ''),
      photo: newsPhoto_(r[4]),
      pinned: newsYes_(r[5]),
      important: newsYes_(r[6]),
      dept: forWho,
      read: !!(st.read || st.ack),
      ack: st.ack || ''
    });
  });

  items.sort((a, b) => (b.pinned - a.pinned) || String(b.date).localeCompare(String(a.date)));
  return { ok: true, items: items.slice(0, NEWS_MAX) };
}

/** Дії "newsread" (kind = 'Прочитано') і "newsack" (kind = 'Підтверджено') */
function newsMark_(emp, id, kind) {
  id = String(id || '').trim();
  if (!id) return { ok: false, msg: 'Не вказано новину' };
  const ss = newsBook_();
  const sh = ss.getSheetByName(NEWS_SHEET);
  if (!sh) return { ok: false, msg: 'Новину не знайдено' };
  const ids = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues().map(r => String(r[0]).trim());
  if (ids.indexOf(id) < 0) return { ok: false, msg: 'Новину не знайдено' };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const st = newsLogFor_(ss, emp.code)[id] || {};
    const already = kind === 'Підтверджено' ? st.ack : (st.read || st.ack);
    if (!already) {
      ss.getSheetByName(NEWS_LOG_SHEET).appendRow([new Date(), id, String(emp.code), String(emp.name || ''), kind]);
    }
  } finally {
    lock.releaseLock();
  }
  return kind === 'Підтверджено' ? newsList_(emp) : { ok: true };
}

/** { idНовини: { read: true, ack: 'ISO-дата' } } для одного працівника */
function newsLogFor_(ss, code) {
  const out = {};
  const log = ss.getSheetByName(NEWS_LOG_SHEET);
  if (!log || log.getLastRow() < 2) return out;
  const rows = log.getRange(2, 1, log.getLastRow() - 1, 5).getValues();
  code = String(code);
  rows.forEach(r => {
    if (String(r[2]) !== code) return;
    const id = String(r[1]).trim();
    const st = out[id] || (out[id] = {});
    if (r[4] === 'Підтверджено') st.ack = r[0] instanceof Date ? r[0].toISOString() : String(r[0]);
    else st.read = true;
  });
  return out;
}

function newsYes_(v) {
  return v === true || /^(true|так|1|x|\+)$/i.test(String(v).trim());
}

/** Посилання на фото: пряме https або файл з Google Диска (доступ "усі, хто має посилання"). */
function newsPhoto_(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  const m = s.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
  if (m) return 'https://lh3.googleusercontent.com/d/' + m[1] + '=w1200';
  return /^https:\/\//.test(s) ? s : '';
}
