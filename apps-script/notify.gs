/**
 * SNEWS — розсилка в Telegram і на телефон (push):
 *   • нове опитування → тим, хто ще не відповів (лише з 9:00 до 20:00, один раз на опитування)
 *   • пʼятниця 16:00 → подяка за тиждень від керівника (один раз на пʼятницю)
 * Вставте окремим файлом (notify.gs) у той самий проєкт, де Код.gs і survey.gs.
 * Один раз запустіть setupNotify — далі щогодинний тригер робить усе сам.
 */

const NOTIFY_FROM = 9;    // не надсилати про опитування раніше цієї години
const NOTIFY_TO   = 20;   // і пізніше цієї
// Запасний текст подяки; основні — у WISHES нижче
const WISH_TG = {
  title: 'Дякую за тиждень!',
  text: 'За ваші старання, небайдужість і кожну справу, зроблену з душею.\nНехай вихідні будуть теплими, затишними та сповненими маленьких радощів.',
  sign: 'Ваша Олена Большакова'
};

// Тексти на кожну пʼятницю. Однакові в index.html і apps-script/notify.gs — міняйте в обох.
const WISHES = {
  '2027-01-08': ['З поверненням!', 'Перший робочий тиждень року позаду. Дякую, що ввійшли в нього з добрим настроєм.\nА тепер видихаємо: вихідні!'],
  '2027-01-15': ['Тиждень зроблено!', 'Зима за вікном, а у нас тепло, бо тепло роблять люди.\nДякую вам за нього.'],
  '2027-01-22': ['Маленьке дякую за велике', 'За кожне «допоможу», «підкажу» і «зроблю».\nСаме з них і складається добрий тиждень.'],
  '2027-01-29': ['Січень подолано!', 'Кажуть, це найдовший місяць року.\nМи впоралися, і я вдячна кожному з вас.'],
  '2027-02-05': ['Дозвольте собі нічого не робити', 'Ви добре попрацювали.\nНа вихідних можна спати довше, пити чай повільно й нікуди не поспішати.'],
  '2027-02-12': ['З любов’ю до вас', 'Попереду День закоханих.\nОбійміть своїх, а від мене прийміть щире дякую за ваше серце в роботі.'],
  '2027-02-19': ['Дякую, що ви поруч', 'Буває легкий тиждень, буває непростий.\nДобре, що проходимо їх разом.'],
  '2027-02-26': ['Весна вже близько', 'Останній тиждень зими позаду. Дякую за вашу працю й тепло.\nНехай вихідні будуть сонячними.']
};
// Текст за датою пʼятниці ('рррр-мм-дд'). Немає дати в списку — по колу ті, що не привʼязані до сезону
function wishFor_(friday) {
  const w = WISHES[friday];
  if (w) return { title: w[0], text: w[1], sign: WISH_TG.sign };
  if (friday < '2027-01-08') return WISH_TG;
  const any = ['2027-01-22', '2027-02-05', '2027-02-19'];
  const n = Math.round((Date.parse(friday) - Date.parse('2027-03-05')) / 6048e5);
  const a = WISHES[any[((n % 3) + 3) % 3]];
  return { title: a[0], text: a[1], sign: WISH_TG.sign };
}

/** Запустіть один раз вручну (▶). Нічого не надсилає одразу — лише вмикає щогодинну перевірку. */
function setupNotify() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'notifyHourly') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('notifyHourly').timeBased().everyHours(1).create();
  Logger.log('Розсилку увімкнено: опитування — з ' + NOTIFY_FROM + ':00 до ' + NOTIFY_TO + ':00, подяка — у пʼятницю о 16:00.');
}

/** Щогодинний тригер */
function notifyHourly() {
  const tz = Session.getScriptTimeZone();
  const now = new Date();
  const h = Number(Utilities.formatDate(now, tz, 'H'));
  const dow = Number(Utilities.formatDate(now, tz, 'u'));   // 1 = Пн … 5 = Пт … 7 = Нд
  const day = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const props = PropertiesService.getScriptProperties();
  const reach = reachable_();
  if (!Object.keys(reach).length) return;
  const out = [];

  // Різдвяна листівка — запас, якщо разовий тригер о 17:00 не спрацював
  if (day === '2026-12-24' && h >= 17 && h < NOTIFY_TO) { try { sendXmas(); } catch (err) { console.warn('xmas: ' + err); } }
  if (day === '2026-12-25' && h >= 10 && h < NOTIFY_TO) { try { sendHolidays(); } catch (err) { console.warn('holidays: ' + err); } }

  // Пʼятниця, 16:00 — подяка всім
  // (крім святкових вихідних 25.12.2026 і 01.01.2027)
  const noWish = day === '2026-12-25' || day === '2027-01-01';
  if (dow === 5 && h === 16 && !noWish && !props.getProperty('wish_' + day)) {
    props.setProperty('wish_' + day, '1');
    const wish = wishFor_(day);
    Object.keys(reach).forEach(code => out.push({ code: code, title: wish.title, body: wish.text + '\n\n' + wish.sign, tag: 'home' }));
  }

  // Нові опитування — тим, хто ще не відповів
  if (h >= NOTIFY_FROM && h < NOTIFY_TO) {
    const sent = JSON.parse(props.getProperty('svNotified') || '{}');
    const fresh = {};
    allEmployees_().forEach(emp => {
      if (!reach[emp.code]) return;
      surveyList_(emp).items.forEach(s => {
        if (sent[s.id]) return;
        fresh[s.id] = 1;
        if (!s.answer) out.push({ code: emp.code, title: 'Нове опитування в SNEWS', body: s.question + '\nВідповісти — на головній у застосунку.', tag: 'home' });
      });
    });
    if (Object.keys(fresh).length) props.setProperty('svNotified', JSON.stringify(Object.assign(sent, fresh)));
  }

  if (out.length) broadcast_(out);
}

/** Запустіть один раз (▶): ставить відправлення різдвяної листівки на 24.12.2026 о 17:00. Одразу нічого не надсилає. */
function scheduleXmas() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'sendXmas') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendXmas').timeBased().at(new Date('2026-12-24T17:00:00+02:00')).create();
  Logger.log('Листівку заплановано на 24.12.2026, 17:00');
}

/** Листівка «Дванадцять подяк» у Telegram — один раз, лише ввечері 24.12.2026. Скасувати: видалити тригер sendXmas і поставити XMAS_ON = false */
const XMAS_ON = true;
function sendXmas() {
  const now = new Date();
  if (!XMAS_ON || now < new Date('2026-12-24T16:55:00+02:00') || now > new Date('2026-12-24T20:00:00+02:00')) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('xmas_2026')) return;
    const blob = UrlFetchApp.fetch(APP_URL + 'img/xmas-2026.png').getBlob().setName('xmas-2026.png');   // помилка → повтор за годину
    props.setProperty('xmas_2026', '1');
    const staff = {};
    allEmployees_().forEach(e => staff[e.code] = true);
    let ok = 0;
    Object.keys(tgChats_()).forEach(code => {
      if (staff[code]) ok += tgPhoto_(code, blob, 'Дванадцять подяк 🎄',
        'На Святвечір на столі дванадцять страв. А в мене для вас дванадцять подяк, по одній кожному відділу. Знайдіть свою.\n\n' +
        'Світлого Святвечора і щасливого Різдва!\nВаша Олена Большакова', 'home');
    });
    Logger.log('Листівку надіслано: ' + ok);
  } finally { lock.releaseLock(); }
}

/** Запустіть один раз (▶): ставить відправлення листівки «З Різдвом та Новим роком» на 25.12.2026 о 10:00. Одразу нічого не надсилає. */
function scheduleHolidays() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'sendHolidays') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendHolidays').timeBased().at(new Date('2026-12-25T10:00:00+02:00')).create();
  Logger.log('Листівку заплановано на 25.12.2026, 10:00');
}

/** Листівка «З Різдвом та Новим 2027 роком» у Telegram — один раз, лише 25.12.2026. Скасувати: HOLIDAYS_ON = false */
const HOLIDAYS_ON = true;
function sendHolidays() {
  const now = new Date();
  if (!HOLIDAYS_ON || now < new Date('2026-12-25T09:55:00+02:00') || now > new Date('2026-12-25T20:00:00+02:00')) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('holidays_2027')) return;
    const blob = UrlFetchApp.fetch(APP_URL + 'img/holidays-2027.jpg').getBlob().setName('holidays-2027.jpg');   // помилка → повтор за годину
    props.setProperty('holidays_2027', '1');
    const staff = {};
    allEmployees_().forEach(e => staff[e.code] = true);
    let ok = 0;
    Object.keys(tgChats_()).forEach(code => {
      if (staff[code]) ok += tgPhoto_(code, blob, 'З Різдвом та Новим 2027 роком!',
        'Моя крута командо!\nМиру, здоров’я, любові та солодкого життя!\nМіцно обіймаю кожного!\n\nВаша Олена Большакова ❤️', 'home');
    });
    Logger.log('Листівку надіслано: ' + ok);
  } finally { lock.releaseLock(); }
}

/** Коди працівників, яким є куди надсилати: пристрій зі сповіщеннями або Telegram */
function reachable_() {
  const out = {};
  const dev = sheet_(SHEET_DEVICE, DEVICE_HEADERS);
  if (dev.getLastRow() > 1) dev.getRange(2, 1, dev.getLastRow() - 1, 2).getValues().forEach(r => { if (r[0] && r[1]) out[String(r[0]).toUpperCase()] = true; });
  Object.keys(tgChats_()).forEach(c => out[c] = true);
  return out;
}

/** Масова розсилка: [{code, title, body, tag}] — Telegram (повний текст) + push (коротко), пачками */
function broadcast_(list) {
  const tgToken = PropertiesService.getScriptProperties().getProperty('tgToken');
  const chats = tgChats_();
  const devs = {};
  const dev = sheet_(SHEET_DEVICE, DEVICE_HEADERS);
  if (dev.getLastRow() > 1) dev.getRange(2, 1, dev.getLastRow() - 1, 2).getValues().forEach(r => {
    const c = String(r[0]).toUpperCase();
    if (c && r[1]) (devs[c] = devs[c] || []).push(r[1]);
  });
  const fcmUrl = 'https://fcm.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/messages:send';
  const fcmHeaders = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT };

  const reqs = [];
  list.forEach(m => {
    const link = APP_URL + (m.tag ? '#' + m.tag : '');
    if (tgToken) (chats[m.code] || []).forEach(chat => reqs.push({
      url: 'https://api.telegram.org/bot' + tgToken + '/sendMessage', method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ chat_id: chat, parse_mode: 'HTML', disable_web_page_preview: true,
        text: '<b>' + esc_(m.title) + '</b>\n' + esc_(m.body) + '\n<a href="' + link + '">Відкрити SNEWS</a>' })
    }));
    (devs[m.code] || []).forEach(token => reqs.push({
      url: fcmUrl, method: 'post', contentType: 'application/json', headers: fcmHeaders, muteHttpExceptions: true,
      payload: JSON.stringify({ message: {
        token: token,
        notification: { title: m.title, body: short_(m.body) },
        data: { tag: m.tag || '' },
        webpush: { notification: { icon: APP_URL + 'icon-192.png', badge: APP_URL + 'badge-72.png', tag: m.tag || 'snews' },
                   fcm_options: { link: link } }
      } })
    }));
  });

  let ok = 0;
  for (let i = 0; i < reqs.length; i += 50) {
    try {
      UrlFetchApp.fetchAll(reqs.slice(i, i + 50)).forEach(r => { if (r.getResponseCode() < 300) ok++; });
    } catch (err) { console.warn('broadcast: ' + err); }
  }
  Logger.log('Розсилка: ' + list.length + ' працівникам, доставлено ' + ok + ' з ' + reqs.length);
}
