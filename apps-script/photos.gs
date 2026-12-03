/**
 * SERGIO — автоочистка фото з термінала.
 * Вставте окремим файлом (photos.gs) у той самий проєкт, де Код.gs.
 * Один раз запустіть setupPhotoCleanup — далі щоночі о ~3:00 фото, старші за PHOTO_KEEP_DAYS,
 * переносяться в Кошик Google Диска (звідти Google сам видаляє їх через 30 днів).
 * Самі відмітки (час, хто, прихід/ухід) у таблиці залишаються назавжди.
 * Фото до звернень і повідомлень по роботі не чіпаються.
 */

const PHOTO_KEEP_DAYS = 60;   // скільки днів зберігати фото з термінала

/** Запустіть один раз вручну (▶): вмикає щонічну очистку і одразу прибирає старі фото. */
function setupPhotoCleanup() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'cleanOldPhotos') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('cleanOldPhotos').timeBased().everyDays(1).atHour(3).create();
  cleanOldPhotos();
}

/** Щонічний тригер. Працює до ~4,5 хв; якщо фото багато — решту прибере наступної ночі. */
function cleanOldPhotos() {
  const started = Date.now();
  const limit = new Date(started - PHOTO_KEEP_DAYS * 864e5);
  const tz = Session.getScriptTimeZone();
  const stamp = Utilities.formatDate(limit, tz, "yyyy-MM-dd'T'HH:mm:ss");
  const files = folder_(PHOTO_FOLDER).searchFiles('modifiedDate < "' + stamp + '" and trashed = false');
  let n = 0;
  while (files.hasNext()) {
    if (Date.now() - started > 270000) break;
    files.next().setTrashed(true);
    n++;
  }
  Logger.log('Фото з термінала старші за ' + PHOTO_KEEP_DAYS + ' днів: перенесено в Кошик ' + n +
             (files.hasNext() ? ' (решта — наступної ночі)' : ''));
}
