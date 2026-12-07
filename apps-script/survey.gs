/**
 * SNEWS — опитування працівників (картка на головному екрані).
 * Вставте цей файл у проєкт Google Apps Script окремим файлом (наприклад, survey.gs).
 * Інструкція: apps-script/README.md, розділ «Опитування».
 *
 * Дії, які викликає застосунок:
 *   surveys       → активні опитування для працівника разом з його відповіддю
 *   surveyanswer  → { id, answer } зберегти або змінити відповідь, повертає оновлений список
 *
 * Стовпчик H «Показувати, якщо» (необовʼязковий): ID=відповідь, наприклад «lunch-1=Так — я за».
 * Тоді питання зʼявиться лише після такої відповіді на вказане опитування.
 * Стовпчик I «Ілюстрація» (необовʼязковий): назва картинки з папки img/ застосунку
 * (наприклад «survey-lunch.png») або повне посилання https://…
 *
 * emp — працівник, якого ваш скрипт уже знайшов за токеном: потрібні emp.code, emp.name, emp.dept.
 */

const SURVEY_SHEET = 'Опитування';
const SURVEY_ANS_SHEET = 'Опитування_відповіді';
const SURVEY_SUM_SHEET = 'Опитування_підсумок';

/** Таблиця. Якщо скрипт НЕ привʼязаний до таблиці — замініть на SpreadsheetApp.openById('ID_таблиці'). */
function surveyBook_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

/** Запустіть один раз вручну з редактора: створить листи і перше опитування про розмір взуття. */
function setupSurveySheets() {
  const ss = surveyBook_();
  let sh = ss.getSheetByName(SURVEY_SHEET);
  if (!sh) {
    sh = ss.insertSheet(SURVEY_SHEET);
    sh.appendRow(['ID', 'Питання', 'Пояснення', 'Варіанти (через кому; порожньо = вільна відповідь)', 'Активне', 'Показувати до', 'Для кого (відділи через кому)']);
    sh.setFrozenRows(1);
    sh.getRange('A1:G1').setFontWeight('bold');
    sh.getRange('E2:E1000').insertCheckboxes();
    sh.getRange('F2:F1000').setNumberFormat('dd.MM.yyyy');
    sh.setColumnWidth(2, 280); sh.setColumnWidth(3, 320); sh.setColumnWidth(4, 320);
    // setValues у рядок 2: appendRow після insertCheckboxes дописав би аж у рядок 1001
    sh.getRange(2, 1, 1, 7).setValues([['shoes-ng', 'Який у вас розмір взуття?',
      'Потрібно для підбору спецодягу та корпоративних речей. Відповідь бачить лише відділ кадрів.',
      '36-38, 39-41, 42-43, 44-46', true, '', '']]);
  }
  let ans = ss.getSheetByName(SURVEY_ANS_SHEET);
  if (!ans) {
    ans = ss.insertSheet(SURVEY_ANS_SHEET);
    ans.appendRow(['Час', 'ID опитування', 'Код працівника', 'Імʼя', 'Відділ', 'Відповідь']);
    ans.setFrozenRows(1);
    ans.getRange('A1:F1').setFontWeight('bold');
    ans.getRange('A2:A').setNumberFormat('dd.MM.yyyy HH:mm');
    ans.getRange('F2:F').setNumberFormat('@');
  }
  let sum = ss.getSheetByName(SURVEY_SUM_SHEET);
  if (!sum) {
    sum = ss.insertSheet(SURVEY_SUM_SHEET);
    sum.getRange('A1').setFormula(
      "=QUERY('" + SURVEY_ANS_SHEET + "'!B:F,\"select B, F, count(C) where B is not null group by B, F order by B, F label B 'Опитування', F 'Відповідь', count(C) 'Кількість'\",1)");
    sum.getRange('A1:C1').setFontWeight('bold');
  }
}

/** Дія "surveys" */
function surveyList_(emp) {
  const ss = surveyBook_();
  const sh = ss.getSheetByName(SURVEY_SHEET);
  if (!sh || sh.getLastRow() < 2) return { ok: true, items: [] };

  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues();
  const mine = surveyAnswersFor_(ss, emp.code);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const myDept = String(emp.dept || '').trim().toLowerCase();

  const items = [];
  rows.forEach(r => {
    const id = String(r[0] || '').trim(), q = String(r[1] || '').trim();
    if (!id || !q || !surveyYes_(r[4])) return;
    if (r[5] instanceof Date && r[5] < today) return;
    const forWho = String(r[6] || '').trim();
    if (forWho) {
      const depts = forWho.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      if (depts.length && depts.indexOf(myDept) < 0) return;
    }
    // Стовпчик H «Показувати, якщо»: lunch-1=Так — я за
    // питання видно лише тим, хто на опитування lunch-1 відповів «Так — я за»
    const cond = String(r[7] || '').trim();
    if (cond) {
      const eq = cond.indexOf('=');
      const needId = (eq < 0 ? cond : cond.slice(0, eq)).trim();
      const needAns = eq < 0 ? '' : cond.slice(eq + 1).trim().toLowerCase();
      const got = String(mine[needId] || '').trim().toLowerCase();
      if (!got) return;                                   // ще не відповів на попереднє
      if (needAns && got !== needAns) return;             // відповів інакше
    }
    items.push({
      id: id,
      question: q,
      hint: String(r[2] || ''),
      options: String(r[3] || '').split(',').map(s => s.trim()).filter(Boolean),
      answer: mine[id] || '',
      image: String(r[8] || '').trim()   // стовпчик I «Ілюстрація»: назва файлу з папки img/ або посилання
    });
  });
  return { ok: true, items: items };
}

/** Дія "surveyanswer": одна відповідь на працівника, повторна — замінює попередню. */
function surveyAnswer_(emp, id, answer) {
  id = String(id || '').trim();
  answer = String(answer || '').trim().slice(0, 500);
  if (!id || !answer) return { ok: false, msg: 'Оберіть відповідь' };
  const survey = surveyList_(emp).items.find(s => s.id === id);
  if (!survey) return { ok: false, msg: 'Опитування вже закрите' };
  if (survey.options.length && survey.options.indexOf(answer) < 0) return { ok: false, msg: 'Оберіть варіант зі списку' };

  const ss = surveyBook_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = ss.getSheetByName(SURVEY_ANS_SHEET);
    const row = [new Date(), id, String(emp.code), String(emp.name || ''), String(emp.dept || ''), answer];
    const n = sh.getLastRow() - 1;
    let at = -1;
    if (n > 0) {
      const keys = sh.getRange(2, 2, n, 2).getValues();
      for (let i = 0; i < n; i++) if (String(keys[i][0]).trim() === id && String(keys[i][1]) === String(emp.code)) { at = i + 2; break; }
    }
    if (at > 0) sh.getRange(at, 1, 1, 6).setValues([row]);
    else sh.appendRow(row);
  } finally {
    lock.releaseLock();
  }
  return surveyList_(emp);
}

/** { idОпитування: 'відповідь' } для одного працівника */
function surveyAnswersFor_(ss, code) {
  const out = {};
  const sh = ss.getSheetByName(SURVEY_ANS_SHEET);
  if (!sh || sh.getLastRow() < 2) return out;
  code = String(code);
  sh.getRange(2, 2, sh.getLastRow() - 1, 5).getValues().forEach(r => {
    if (String(r[1]) === code) out[String(r[0]).trim()] = String(r[4]);
  });
  return out;
}

function surveyYes_(v) {
  return v === true || /^(true|так|1|x|\+)$/i.test(String(v).trim());
}
