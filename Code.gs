/**
 * ระบบจัดครูสอนแทนอัตโนมัติ (Google Apps Script)
 *
 * โครงสร้างชีต (แถวที่ 1 เป็นหัวตารางทุกแผ่น)
 *   "ครู"        : A ชื่อครู | B สาขาวิชา | C จำนวนคาบที่เคยสอนแทน | D LINE userId (ระบบเติมให้เมื่อครูพิมพ์ชื่อตัวเองหา LINE OA)
 *   "ตารางสอน"   : A ชื่อครู | B วันที่สอน | C คาบเรียน | D รายวิชา | E ชั้น | F ห้องเรียน | G หมายเหตุ
 *                  (D-G ไม่บังคับ; ถ้า G มีคำว่า "ไม่ต้องจัดสอนแทน" เช่น ประชุม/เวร/ชุมนุม
 *                   ครูจะถือว่าไม่ว่างในคาบนั้น แต่เมื่อครูลาจะไม่จัดคนแทนให้คาบนั้น)
 *   "จัดสอนแทน"  : A1 ระบุวัน | B1 ระบุชื่อครูที่ลา | C1 เหตุผล (ไม่บังคับ: ลา / ไปราชการ / ไม่ว่าง)
 *                  -> กรอกวันที่ A2 และชื่อครูที่ลาตั้งแต่ B2 ลงไป (B2, B3, B4 ... คนละแถว)
 *                     หรือพิมพ์หลายชื่อในช่องเดียวโดยคั่นด้วยเครื่องหมายจุลภาค (,)
 *   "บันทึก"     : A เวลาที่บันทึก | B วันที่ | C ครูที่ลา | D คาบ | E ครูที่สอนแทน | F สาขา | G รายละเอียด | H เหตุผล
 *
 * ไฟล์ที่ต้องมีในโปรเจกต์: ไฟล์นี้ (.gs), ข้อมูลตารางสอน (.gs) และไฟล์ HTML ชื่อ index (หน้าเว็บแอป)
 *
 * หมายเหตุ: LINE Notify ปิดบริการแล้วตั้งแต่ 31 มี.ค. 2568
 * สคริปต์นี้จึงส่งแจ้งเตือนผ่าน LINE Messaging API (LINE Official Account) แทน
 */

// ====================== จุดที่ต้องแก้ไข ======================
const CONFIG = {
  // Channel access token (long-lived) ของ LINE Official Account
  LINE_CHANNEL_ACCESS_TOKEN: 'TIJ7jdXpjhGIzdZBbhDoGxOLYrIOi0kL70X2o6s1vWoMtmljdv9wW4jUyKt7hWyD+t6DpcRBI+U6rLkK8QU+XsopHJtw6Z6EMm+NzGdO7/d88BSdrPCoNGbL7mYi2Bm6SZ5bTVdTrBJwyhqRKJEAOgdB04t89/1O/w1cDnyilFU=',

  // ผู้รับข้อความ: userId (ขึ้นต้น U...) หรือ groupId (ขึ้นต้น C...)
  // ถ้าเว้นว่าง '' ระบบจะส่งแบบ broadcast ถึงทุกคนที่เพิ่ม OA เป็นเพื่อน
  LINE_TO: '',

  // ส่ง LINE ส่วนตัวหาครูที่ถูกจัดสอนแทนแต่ละคน (อ่าน userId จากคอลัมน์ D ของชีต "ครู")
  SEND_TO_SUBSTITUTES: true,

  // ลำดับการเลือกครูสอนแทน (ผ่านเฉพาะครูที่ว่างในคาบนั้น และไม่ผิดกฎภาระด้านล่าง)
  //   1 สอนรหัสวิชาเดียวกัน + ระดับชั้นเดียวกันกับคาบที่ลา
  //   2 สอนรหัสวิชาเดียวกัน แต่คนละระดับชั้น
  //   3 สอนระดับชั้นเดียวกัน แต่เป็นรายวิชา/สาขาอื่น
  //   4 ครูที่เคยลามาก่อน (ดูจากชีต "บันทึก") ไม่สนระดับ/วิชา
  //   5 ครูคนใดก็ได้ที่ว่างในคาบนั้น
  // ในแต่ละลำดับเลือกคนที่ "สอนแทนในภาคเรียนนี้" น้อยสุดก่อน แล้วดูคนที่ไม่ได้สอนแทนนานสุด แล้วจึงสุ่ม
  //
  // BALANCE_MARGIN: เพดานกันโดนหนัก — ถ้าครูในลำดับนั้นมียอดสอนแทนสูงกว่า "ค่าเฉลี่ยของทุกคน" เกินค่านี้
  // ให้ข้ามไปลำดับถัดไปก่อน (0 = ปิดเพดาน เคร่งครัดตามลำดับ) ถ้าทุกลำดับติดเพดานหมดจึงยอมให้เกินและแจ้งในหมายเหตุ
  BALANCE_MARGIN: 2,

  // ไม่จัดนิสิตฝึกสอน (สาขาวิชาในชีต "ครู" = ข้อความนี้) เป็นครูสอนแทน (เว้นว่าง '' = จัดได้)
  // คาบที่นิสิตสอนร่วมกับครูพี่เลี้ยงอยู่แล้วยังนับเป็น "สอนร่วมอยู่แล้ว" ตามเดิม
  TRAINEE_DEPT: 'นิสิตฝึกสอน',

  // จำกัดภาระของครูที่ถูกจัดสอนแทนในหนึ่งวัน (0 = ไม่จำกัด)
  // MAX_PERIODS_PER_DAY: จำนวนคาบสอนรวมต่อวัน (คาบสอนปกติ + คาบสอนแทน) ไม่เกินค่านี้
  // MAX_CONSECUTIVE_SUB: จำนวนคาบสอนแทนที่ติดกันได้สูงสุด (2 = ไม่จัดติดกัน 3 คาบขึ้นไป)
  // MAX_CONSECUTIVE_TOTAL: จำนวนคาบที่สอนติดกันรวมคาบสอนปกติ ต้องไม่เกินค่านี้ (กันครูไม่ได้พักกินข้าว)
  // ใช้กับครูทุกคนรวมถึงครูที่ลาบ่อย; ถ้าไม่มีครูคนอื่นว่างจริง ๆ จะผ่อนเงื่อนไขและแจ้งในหมายเหตุ
  MAX_PERIODS_PER_DAY: 6,
  MAX_CONSECUTIVE_SUB: 1,
  MAX_CONSECUTIVE_TOTAL: 3,

  // ส่งข้อความสรุปรวมทุกรายการไปที่ LINE_TO / broadcast ด้วยหรือไม่
  // (false = ส่งเฉพาะครูที่ถูกจัดสอนแทนเท่านั้น)
  SEND_SUMMARY: false,

  // ชื่อหน่วยงานที่แสดงบนหัวหน้าเว็บแอป
  SCHOOL_NAME: 'กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี โรงเรียนชลกันยานุกูล',

  // โลโก้บนหัวเว็บ: เว้นว่าง '' = ใช้โลโก้กลุ่มสาระที่ฝังในไฟล์ index.html
  // หรือใส่ลิงก์รูป (https://...) หรือ "ID ไฟล์ใน Google Drive" (ไฟล์ต้องแชร์เป็น "ทุกคนที่มีลิงก์")
  LOGO_URL: '',

  // รหัส PIN สำหรับหน้าเว็บแอป (เว้นว่าง '' = ไม่ต้องใส่รหัส)
  WEB_PIN: '',

  // ชื่อแผ่นงาน (แก้เฉพาะเมื่อชื่อชีตของคุณไม่ตรง)
  SHEET_TEACHER: 'ครู',
  SHEET_TIMETABLE: 'ตารางสอน',
  SHEET_DASHBOARD: 'จัดสอนแทน',
  SHEET_LOG: 'บันทึก',
  SHEET_SUMMARY: 'สรุปภาระ',

  // ช่องกรอกข้อมูลในชีต "จัดสอนแทน" (ชื่อครูที่ลาอ่านจากช่องนี้ลงไปจนสุดข้อมูล)
  CELL_DAY: 'A2',
  CELL_ABSENT: 'B2',

  NO_TEACHER_TEXT: 'ไม่มีครูว่าง',
};
// =============================================================

const REASON_LEAVE = 'ลา';
const REASON_DUTY = 'ไปราชการ';
const REASON_BUSY = 'ไม่ว่าง';

/** ทำเหตุผลให้เป็นหนึ่งในสามค่า: ลา (ค่าเริ่มต้น, ต้องจัดคนแทน) / ไปราชการ / ไม่ว่าง (ทั้งสองอย่างไม่ต้องจัดคนแทน) */
function normReason_(v) {
  const t = norm_(v);
  if (t.indexOf('ราชการ') !== -1 || t.indexOf('อบรม') !== -1 || t.indexOf('ประชุม') !== -1) return REASON_DUTY;
  if (t.indexOf('ไม่ว่าง') !== -1) return REASON_BUSY;
  return REASON_LEAVE;
}

const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const THAI_DAYS = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];

/** เมนูบนแถบเครื่องมือ (ปรากฏเมื่อเปิดไฟล์) */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🧑‍🏫 จัดสอนแทน')
    .addItem('จัดครูสอนแทน', 'assignSubstitutes')
    .addItem('ทดสอบส่ง LINE', 'testLine')
    .addItem('ดูครูที่ยังไม่ลงทะเบียน LINE', 'showUnregistered')
    .addItem('อัปเดตแท็บ สรุปภาระ', 'rebuildSummary')
    .addItem('เริ่มภาคเรียนใหม่ (รีเซ็ตยอดสอนแทน)', 'resetSemester')
    .addSeparator()
    .addItem('นำเข้าข้อมูลครูและตารางสอน', 'importTimetableData')
    .addItem('สร้างแผ่นงาน/หัวตารางที่ยังขาด', 'setupSheets')
    .addToUi();
}

/** รันจากปุ่ม/เมนูในชีต — ผูกกับปุ่มกดด้วยชื่อ assignSubstitutes */
function assignSubstitutes() {
  try {
    const shDash = getSheet_(SpreadsheetApp.getActiveSpreadsheet(), CONFIG.SHEET_DASHBOARD);
    const first = shDash.getRange(CONFIG.CELL_ABSENT);
    const numRows = Math.max(shDash.getLastRow() - first.getRow() + 1, 1);
    const vals = shDash.getRange(first.getRow(), first.getColumn(), numRows, 2).getValues();
    const names = [], reasons = {};
    vals.forEach(function (r) {
      uniqueNames_(r[0]).forEach(function (n) { names.push(n); reasons[n] = normReason_(r[1]); });
    });
    const res = runAssignment_(shDash.getRange(CONFIG.CELL_DAY).getValue(), names, reasons);
    notify_(res.message);
  } catch (err) {
    notify_('เกิดข้อผิดพลาด: ' + err.message);
  }
}

// ------------------------------ เว็บแอป ------------------------------

/** หน้าเว็บแอป (ต้องมีไฟล์ HTML ชื่อ index ในโปรเจกต์) */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('ระบบจัดครูสอนแทน')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** แปลง LOGO_URL (ลิงก์ หรือ ID ไฟล์ Drive) เป็นลิงก์รูปที่ใช้แสดงได้ */
function logoUrl_() {
  const v = norm_(CONFIG.LOGO_URL);
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) {
    const m = v.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=)([\w-]+)/);
    return m ? 'https://lh3.googleusercontent.com/d/' + m[1] : v;
  }
  return 'https://lh3.googleusercontent.com/d/' + v;
}

/** ข้อมูลตั้งต้นของฟอร์ม */
function getFormData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const teachers = dataRows_(getSheet_(ss, CONFIG.SHEET_TEACHER), 2)
    .map(function (r) { return { name: norm_(r[0]), dept: norm_(r[1]) }; })
    .filter(function (t) { return t.name; });
  return {
    teachers: teachers,
    needPin: !!CONFIG.WEB_PIN,
    schoolName: CONFIG.SCHOOL_NAME,
    logoUrl: logoUrl_(),
    today: Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd'),
  };
}

/** หน้าเว็บเรียกฟังก์ชันนี้เมื่อกดปุ่ม "จัดสอนแทน" (absentNames เป็นอาร์เรย์ของชื่อ) */
function submitFromWeb(dateStr, absentNames, pin, reasons) {
  try {
    if (CONFIG.WEB_PIN && String(pin) !== String(CONFIG.WEB_PIN)) {
      return { ok: false, message: 'รหัส PIN ไม่ถูกต้อง' };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) {
      return { ok: false, message: 'กรุณาเลือกวันที่' };
    }
    const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    return runAssignment_(Utilities.parseDate(dateStr, tz, 'yyyy-MM-dd'), absentNames, reasons);
  } catch (err) {
    return { ok: false, message: 'เกิดข้อผิดพลาด: ' + err.message };
  }
}

// --------------------------- ลอจิกหลัก ---------------------------

/**
 * จัดครูสอนแทน รองรับครูลาหลายคนในวันเดียวกัน ใช้ร่วมกันทั้งปุ่มในชีตและเว็บแอป
 * คืนค่า { ok, message, dayText, groups, notes, lineStatus }
 */
function runAssignment_(dayValue, absentInput, reasons) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { ok: false, message: 'มีผู้ใช้อื่นกำลังรันระบบอยู่ กรุณาลองใหม่อีกครั้ง' };
  }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tz = ss.getSpreadsheetTimeZone();
    const shTeacher = getSheet_(ss, CONFIG.SHEET_TEACHER);
    const shTable = getSheet_(ss, CONFIG.SHEET_TIMETABLE);
    const shLog = getSheet_(ss, CONFIG.SHEET_LOG);

    // 1) ตรวจค่าที่รับเข้ามา
    const dayInfo = parseDay_(dayValue, tz);
    const allNames = uniqueNames_(absentInput);
    const rmap = reasons || {};
    const reasonOf = function (n) { return normReason_(rmap[n]); };
    // ลา = ต้องจัดครูสอนแทนให้
    // ไปราชการ / ไม่ว่าง = ห้ามถูกเลือกเป็นครูสอนแทน แต่ไม่ต้องจัดคนแทน (แลกคาบไว้แล้ว)
    const absentNames = allNames.filter(function (n) { return reasonOf(n) === REASON_LEAVE; });
    const blockOnly = allNames.filter(function (n) { return reasonOf(n) !== REASON_LEAVE; });
    if (dayInfo.bad) {
      return { ok: false, message: 'วันที่ไม่ถูกต้อง (ปี ' + dayInfo.badYear + ') กรุณาเลือกวันที่ใหม่ให้ถูกต้อง' };
    }
    if (!dayInfo.text || allNames.length === 0) {
      return { ok: false, message: 'กรุณาระบุ "วัน" และ "ชื่อครูที่ลา" ให้ครบ' };
    }

    // 2) อ่านข้อมูลครู
    const teacherRows = dataRows_(shTeacher, 4);
    const teachers = teacherRows
      .map(function (r, i) {
        return { index: i, name: norm_(r[0]), dept: norm_(r[1]), count: Number(r[2]) || 0, lineId: norm_(r[3]), lastKey: 0, rand: Math.random() };
      })
      .filter(function (t) { return t.name; });
    const byName = {};
    teachers.forEach(function (t) { byName[t.name] = t; });
    const unknown = allNames.filter(function (n) { return !byName[n]; });
    if (unknown.length) {
      return { ok: false, message: 'ไม่พบชื่อต่อไปนี้ในชีต "' + CONFIG.SHEET_TEACHER + '": ' + unknown.join(', ') };
    }

    // ครูที่ลาทุกคนในวันนั้น ห้ามถูกจัดไปสอนแทน
    const unavailable = {};
    allNames.forEach(function (n) { unavailable[n] = true; });

    // 3) อ่านตารางสอนของวันนั้น -> busy[คาบ] = { ชื่อครู: true }
    //    slotInfo[ชื่อ|คาบ] = รายละเอียดคาบของครูที่ลา, coTeachers[คีย์คาบเรียน] = ครูทุกคนที่สอนคาบเรียนนั้นร่วมกัน
    const busy = {};
    const dayLoad = {};                          // ชื่อ -> { own: คาบสอนปกติ, subs: คาบสอนแทนของวันนั้น }
    const loadOf = function (n) { return dayLoad[n] || (dayLoad[n] = { own: [], subs: [] }); };
    const periodsOf = {};
    const slotInfo = {};
    const coTeachers = {};
    const teaches = {};                          // ชื่อ -> { subj: วิชาที่สอน, lvl: ระดับที่สอน, both: วิชา|ระดับ } (ทุกวัน)
    dataRows_(shTable, 7).forEach(function (r) {
      const name = norm_(r[0]);
      if (!name) return;
      const subj0 = norm_(r[3]), lv0 = levelOf_(r[4]);
      if (subj0 && norm_(r[6]).indexOf('ไม่ต้อง') === -1) {
        const P = teaches[name] || (teaches[name] = { subj: {}, lvl: {}, both: {} });
        P.subj[subj0] = true;
        if (lv0) { P.lvl[lv0] = true; P.both[subj0 + '|' + lv0] = true; }
      }
      if (!sameDay_(parseDay_(r[1], tz), dayInfo)) return;
      const subject = norm_(r[3]), cls = norm_(r[4]), room = norm_(r[5]);
      const noSub = norm_(r[6]).indexOf('ไม่ต้อง') !== -1;
      splitPeriods_(r[2]).forEach(function (p) {
        (busy[p] = busy[p] || {})[name] = true;
        if (noSub) return;                       // ประชุม/เวร/กิจกรรม: ไม่ว่าง แต่ไม่ต้องหาคนแทน
        const L = loadOf(name);                  // นับคาบสอนปกติของวันนั้น (ใช้จำกัดภาระ)
        if (L.own.indexOf(p) === -1) L.own.push(p);
        const key = subject && cls ? [p, subject, cls, room].join('|') : '';
        if (key) (coTeachers[key] = coTeachers[key] || []).push(name);
        if (unavailable[name]) {
          const list = (periodsOf[name] = periodsOf[name] || []);
          if (list.indexOf(p) === -1) list.push(p);
          slotInfo[name + '|' + p] = { subject: subject, cls: cls, room: room, key: key };
        }
      });
    });

    // 4) อ่านบันทึกเดิม: กันจัดซ้ำ, กันครูที่ถูกจัดสอนแทนคาบนั้นไปแล้ว, กันครูที่บันทึกว่าลาวันนั้นแล้ว
    const logRows = shLog.getLastRow() > 1
      ? shLog.getRange(2, 1, shLog.getLastRow() - 1, Math.min(8, shLog.getMaxColumns())).getDisplayValues()
        .map(function (r) { while (r.length < 8) r.push(''); return r; })
      : [];
    const tsVals = shLog.getLastRow() > 1 ? shLog.getRange(2, 1, shLog.getLastRow() - 1, 1).getValues() : [];
    logRows.forEach(function (r, i) {            // วันที่สอนแทนล่าสุดของแต่ละคน (ไว้ตัดสินเมื่อยอดเท่ากัน)
      const sub = norm_(r[4]);
      if (!sub || sub === CONFIG.NO_TEACHER_TEXT || sub === '-' || norm_(r[6]).indexOf('ครูสอนร่วม') !== -1) return;
      const k = tsKey_(tsVals[i] && tsVals[i][0], tz);
      if (byName[sub] && k > byName[sub].lastKey) byName[sub].lastKey = k;
    });
    const alreadyDone = {};
    const leaveDates = {};                       // ชื่อ -> { วันที่: true }
    logRows.forEach(function (r) {
      const who = norm_(r[2]);
      const why = norm_(r[7]);
      if (who && (why === '' || why === REASON_LEAVE)) (leaveDates[who] = leaveDates[who] || {})[norm_(r[1])] = true;
    });
    teachers.forEach(function (t) {
      t.leaves = leaveDates[t.name] ? Object.keys(leaveDates[t.name]).length : 0;
    });
    logRows.forEach(function (r) {
      if (norm_(r[1]) !== dayInfo.text && norm_(r[1]) !== dayInfo.legacy) return;
      const p = norm_(r[3]);
      const loggedAbsent = norm_(r[2]);
      if (loggedAbsent) {
        alreadyDone[loggedAbsent + '|' + p] = true;
        unavailable[loggedAbsent] = true;
      }
      const sub = norm_(r[4]);
      if (sub && sub !== CONFIG.NO_TEACHER_TEXT && sub !== '-') {
        (busy[p] = busy[p] || {})[sub] = true;
        loadOf(sub).subs.push(p);              // คาบที่ถูกจัดสอนแทนไปแล้วในวันนี้
      }
    });

    // 5) รวบรวมคาบที่ต้องจัด
    const tasks = [];
    const notes = [];
    const nowTs = new Date();
    const nowKey = tsKey_(nowTs, tz);
    const blockRows = [];
    blockOnly.forEach(function (n) {
      notes.push(n + ' ' + reasonOf(n) + ' (ไม่ถูกเลือกเป็นครูสอนแทน และไม่ต้องจัดคนแทน)');
      const logged = logRows.some(function (r) {
        return (norm_(r[1]) === dayInfo.text || norm_(r[1]) === dayInfo.legacy) && norm_(r[2]) === n && norm_(r[3]) === '-';
      });
      if (!logged) blockRows.push([nowTs, dayInfo.text, n, '-', '-', '-', reasonOf(n) + ' (ไม่ต้องจัดสอนแทน)', reasonOf(n)]);
    });
    const writeLog_ = function (rows) {
      if (!rows.length) return;
      if (shLog.getMaxColumns() < 8) shLog.insertColumnsAfter(shLog.getMaxColumns(), 8 - shLog.getMaxColumns());
      if (!norm_(shLog.getRange(1, 8).getValue())) shLog.getRange(1, 8).setValue('เหตุผล').setFontWeight('bold');
      const start = shLog.getLastRow() + 1;
      shLog.getRange(start, 2, rows.length, 1).setNumberFormat('@');
      shLog.getRange(start, 4, rows.length, 1).setNumberFormat('@');
      shLog.getRange(start, 7, rows.length, 2).setNumberFormat('@');
      shLog.getRange(start, 1, rows.length, 8).setValues(rows);
      shLog.getRange(start, 1, rows.length, 1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
      SpreadsheetApp.flush();
    };
    absentNames.forEach(function (n) {
      const all = (periodsOf[n] || []).slice().sort(comparePeriod_);
      if (all.length === 0) {
        notes.push(n + ' ไม่มีคาบสอนที่ต้องจัดแทนใน' + dayInfo.text);
        return;
      }
      const todo = all.filter(function (p) { return !alreadyDone[n + '|' + p]; });
      if (todo.length === 0) notes.push(n + ' ถูกจัดสอนแทนไปแล้วทั้งหมด');
      todo.forEach(function (p) { tasks.push({ absent: byName[n], period: p, sub: null }); });
    });
    if (tasks.length === 0) {
      writeLog_(blockRows);
      writeDashboard_(shDash_(ss), dayInfo.text, [], notes);
      return { ok: false, message: 'ไม่มีรายการที่ต้องจัดสอนแทน\n• ' + notes.join('\n• '), notes: notes };
    }

    // 6) จัดครูสอนแทนทีละคาบ
    //    รอบแรก: ให้ครูสาขาเดียวกันก่อน  รอบสอง: คาบที่ยังไม่มีคน ใช้ครูสาขาอื่น
    //    ทุกครั้งเลือกคนที่ยอดสอนแทนน้อยที่สุด และนับยอดทันทีเพื่อกระจายภาระ
    const eligible = teachers.filter(function (t) { return !isTrainee_(t.dept); });   // ครูที่เลือกเป็นครูสอนแทนได้
    const periods = [];
    tasks.forEach(function (t) { if (periods.indexOf(t.period) === -1) periods.push(t.period); });
    periods.sort(comparePeriod_);
    periods.forEach(function (p) {
      // tier: 1-5 ตามลำดับใน CONFIG; level 0 = ต้องผ่านทั้งเพดานคาบต่อวันและกฎคาบติดกัน, 1 = ผ่อนกฎคาบติดกัน, 2 = ผ่อนทั้งหมด
      // useCap: ข้ามครูที่ยอดสอนแทนสูงกว่าค่าเฉลี่ยเกิน BALANCE_MARGIN
      const pick = function (slot, tier, level, useCap) {
        const avg = eligible.reduce(function (s, t) { return s + t.count; }, 0) / (eligible.length || 1);
        const cap = useCap && CONFIG.BALANCE_MARGIN > 0 ? avg + CONFIG.BALANCE_MARGIN : Infinity;
        const free = eligible.filter(function (t) {
          if (unavailable[t.name] || (busy[p] && busy[p][t.name])) return false;
          if (tierFor_(teaches[t.name], t, slot) !== tier) return false;
          if (t.count > cap) return false;
          const L = loadOf(t.name);
          if (level < 2 && CONFIG.MAX_PERIODS_PER_DAY && L.own.length + L.subs.length >= CONFIG.MAX_PERIODS_PER_DAY) return false;
          if (level < 1) {
            if (CONFIG.MAX_CONSECUTIVE_SUB && runLength_(L.subs, p) > CONFIG.MAX_CONSECUTIVE_SUB) return false;
            if (CONFIG.MAX_CONSECUTIVE_TOTAL && runLength_(L.own.concat(L.subs), p) > CONFIG.MAX_CONSECUTIVE_TOTAL) return false;
          }
          return true;
        });
        free.sort(function (a, b) { return a.count - b.count || a.lastKey - b.lastKey || a.rand - b.rand; });
        const chosen = free[0] || null;
        if (chosen) {
          chosen.count++;
          chosen.lastKey = nowKey;
          loadOf(chosen.name).subs.push(p);
          (busy[p] = busy[p] || {})[chosen.name] = true;
        }
        return chosen;
      };
      const group = tasks.filter(function (t) { return t.period === p; });
      // คาบที่มีครูสอนร่วมอยู่แล้ว (เช่น ครูพี่เลี้ยงกับนิสิต) และครูร่วมไม่ได้ลา: ไม่ต้องจัดคนเพิ่ม ไม่นับยอด
      group.forEach(function (t) {
        const info = slotInfo[t.absent.name + '|' + p];
        const co = info && info.key
          ? (coTeachers[info.key] || []).filter(function (n) { return !unavailable[n]; })[0] : null;
        if (co) {
          t.sub = { name: co, dept: byName[co] ? byName[co].dept : '-' };
          t.co = true;
        }
      });
      // ถ้าครูที่สอนคาบเรียนเดียวกันลาพร้อมกัน (เช่น ครูพี่เลี้ยงและนิสิต) ใช้ครูสอนแทนคนเดียวกัน
      const shared = {};
      const assign = function (t, tier, level, useCap) {
        if (t.sub) return;
        const info = slotInfo[t.absent.name + '|' + p] || {};
        const key = info.key;
        if (key && shared[key]) { t.sub = shared[key]; t.tier = shared[key].tier; return; }
        const slot = { subject: info.subject || '', level: levelOf_(info.cls) };
        t.sub = pick(slot, tier, level, useCap);
        if (t.sub) {
          t.tier = tier;
          t.sub.tier = tier;
          if (level > 0) t.relaxed = level;
          if (!useCap) t.capRelaxed = true;
          if (key) shared[key] = t.sub;
        }
      };
      // ลำดับ: ตามกฎครบ + เพดานยอด -> ยอมเกินเพดานยอด -> ผ่อนกฎคาบติดกัน -> ผ่อนเพดานคาบต่อวัน
      // (ทุกขั้นไล่ลำดับ 1 -> 5)
      [[0, true], [0, false], [1, false], [2, false]].forEach(function (st) {
        for (let tier = 1; tier <= 5; tier++) group.forEach(function (t) { assign(t, tier, st[0], st[1]); });
      });
    });

    tasks.forEach(function (t) {
      if (t.sub && !t.co && !t.relaxed && t.capRelaxed) {
        notes.push('คาบ ' + t.period + ' ' + t.sub.name + ' ยอดสอนแทนสูงกว่าค่าเฉลี่ยเกิน ' + CONFIG.BALANCE_MARGIN + ' คาบ (ไม่มีครูคนอื่นที่เข้าเกณฑ์)');
      }
      if (!t.relaxed || !t.sub) return;
      notes.push('คาบ ' + t.period + ' ' + t.sub.name + (t.relaxed === 1
        ? ' ถูกจัดสอนแทนติดกันเกินกำหนด (สอนแทนติดกัน > ' + CONFIG.MAX_CONSECUTIVE_SUB + ' หรือสอนรวมติดกัน > ' + CONFIG.MAX_CONSECUTIVE_TOTAL + ' คาบ)'
        : ' ถูกจัดสอนแทนเกินเพดาน ' + CONFIG.MAX_PERIODS_PER_DAY + ' คาบต่อวัน') + ' (ไม่มีครูคนอื่นว่าง)');
    });

    // 7) อัปเดตจำนวนคาบสอนแทนในชีต "ครู"
    const counts = teacherRows.map(function (r) { return [r[2]]; });
    teachers.forEach(function (t) { counts[t.index] = [t.count]; });
    shTeacher.getRange(2, 3, counts.length, 1).setValues(counts);

    // 8) บันทึกประวัติลงชีต "บันทึก" และเตรียมผลลัพธ์แยกตามครูที่ลา
    const now = nowTs;
    const logOut = blockRows.slice();
    const groups = [];
    absentNames.forEach(function (n) {
      const items = tasks
        .filter(function (t) { return t.absent.name === n; })
        .sort(function (a, b) { return comparePeriod_(a.period, b.period); })
        .map(function (t) {
          const info = slotInfo[n + '|' + t.period] || {};
          return {
            period: t.period,
            subject: info.subject || '',
            cls: info.cls || '',
            room: info.room || '',
            sub: t.sub ? t.sub.name : CONFIG.NO_TEACHER_TEXT,
            dept: t.sub ? t.sub.dept : '-',
            co: !!t.co,
            tier: t.co || !t.sub ? 0 : t.tier || 0,
          };
        });
      if (items.length === 0) return;
      groups.push({ name: n, dept: byName[n].dept, reason: reasonOf(n), items: items });
      items.forEach(function (it) {
        logOut.push([now, dayInfo.text, n, it.period, it.sub, it.dept,
          [slotText_(it), it.co ? 'ครูสอนร่วม (ไม่นับยอด)' : '', it.tier ? 'ลำดับ ' + it.tier : ''].filter(String).join(' · '), reasonOf(n)]);
      });
    });
    writeLog_(logOut);
    writeDashboard_(shDash_(ss), dayInfo.text, groups, notes);
    writeSummary_(ss);

    // 9) ส่งแจ้งเตือน LINE
    const lineText = buildMessage_(dayInfo.text, groups);
    const status = [];
    if (CONFIG.SEND_TO_SUBSTITUTES) {
      status.push(notifySubstitutes_(dayInfo.text, tasks, slotInfo));
    }
    if (CONFIG.SEND_SUMMARY) {
      try {
        sendLine_(lineText);
        status.push('ส่งสรุปรวมสำเร็จ');
      } catch (e) {
        status.push('ส่งสรุปรวมไม่สำเร็จ: ' + e.message);
      }
    }
    const lineStatus = status.length ? status.join('\n') : 'ไม่ได้ส่ง LINE (ปิดการส่งทั้งหมดใน CONFIG)';
    return {
      ok: true,
      message: lineText + (notes.length ? '\n\nหมายเหตุ\n• ' + notes.join('\n• ') : '') + '\n\n' + lineStatus,
      dayText: dayInfo.text,
      groups: groups,
      notes: notes,
      lineStatus: lineStatus,
    };
  } catch (err) {
    return { ok: false, message: 'เกิดข้อผิดพลาด: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ส่ง LINE ส่วนตัวถึงครูที่ถูกจัดสอนแทนแต่ละคน (1 ข้อความต่อ 1 คน รวมทุกคาบของคนนั้น)
 * ไม่ส่งให้ครูที่ "สอนร่วมอยู่แล้ว" เพราะไม่ได้เป็นภาระเพิ่ม
 */
function notifySubstitutes_(dayText, tasks, slotInfo) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const idByName = {};
  dataRows_(getSheet_(ss, CONFIG.SHEET_TEACHER), 4).forEach(function (r) {
    idByName[norm_(r[0])] = norm_(r[3]);
  });
  const perSub = {}, order = [];
  tasks.forEach(function (t) {
    if (!t.sub || t.co) return;
    const n = t.sub.name;
    if (!perSub[n]) { perSub[n] = []; order.push(n); }
    perSub[n].push(t);
  });
  if (order.length === 0) return 'ไม่มีครูสอนแทนที่ต้องแจ้ง';
  let ok = 0;
  const noId = [], failed = [];
  order.forEach(function (n) {
    const id = idByName[n];
    if (!id) { noId.push(n); return; }
    const lines = ['📢 แจ้งสอนแทน', '📅 ' + dayText, '👤 ' + n, ''];
    perSub[n].sort(function (a, b) { return comparePeriod_(a.period, b.period); }).forEach(function (t) {
      const it = slotInfo[t.absent.name + '|' + t.period] || {};
      const detail = slotText_(it);
      lines.push('• คาบ ' + t.period + (detail ? ' [' + detail + ']' : '') + ' แทนครู' + t.absent.name);
    });
    try {
      pushLine_(id, lines.join('\n'));
      ok++;
    } catch (e) {
      failed.push(n + ' (' + e.message + ')');
    }
  });
  const out = ['ส่ง LINE ถึงครูสอนแทน ' + ok + '/' + order.length + ' คน'];
  if (noId.length) out.push('ยังไม่ลงทะเบียน LINE: ' + noId.join(', '));
  if (failed.length) out.push('ส่งไม่สำเร็จ: ' + failed.join('; '));
  return out.join('\n');
}

/** ความยาวของคาบสอนแทนที่ติดกัน ถ้าเพิ่มคาบ p เข้าไปในรายการคาบ subs */
function runLength_(subs, p) {
  const n = parseFloat(p);
  if (isNaN(n)) return 1;
  const set = {};
  subs.forEach(function (x) { const v = parseFloat(x); if (!isNaN(v)) set[v] = true; });
  set[n] = true;
  let len = 1, a = n - 1;
  while (set[a]) { len++; a--; }
  a = n + 1;
  while (set[a]) { len++; a++; }
  return len;
}

function shDash_(ss) {
  return ss.getSheetByName(CONFIG.SHEET_DASHBOARD);
}

/**
 * แสดงผลการจัดสอนแทนครั้งล่าสุดในแท็บ "จัดสอนแทน" (คอลัมน์ E เป็นต้นไป)
 * ไม่แตะช่องกรอกข้อมูล A–C; ข้อมูลถาวรอยู่ในแท็บ "บันทึก"
 */
function writeDashboard_(sh, dayText, groups, notes) {
  try {
    if (!sh) return;
    const COL = 5, WIDTH = 8;
    if (sh.getMaxColumns() < COL + WIDTH - 1) sh.insertColumnsAfter(sh.getMaxColumns(), COL + WIDTH - 1 - sh.getMaxColumns());
    const lastRow = Math.max(sh.getLastRow(), 60);
    sh.getRange(1, COL, lastRow, WIDTH).clearContent();
    const pad = function (arr) { while (arr.length < WIDTH) arr.push(''); return arr; };
    const rows = [pad(['ผลการจัดสอนแทนล่าสุด']), pad([dayText]),
      pad(['ครูที่ลา', 'คาบ', 'รายวิชา', 'ชั้น', 'ห้อง', 'ครูที่สอนแทน', 'สาขา', 'ลำดับที่ใช้'])];
    groups.forEach(function (g) {
      g.items.forEach(function (it) {
        rows.push([g.name, it.period, it.subject, it.cls, it.room,
          it.sub + (it.co ? ' (สอนร่วมอยู่แล้ว)' : ''), it.dept, it.tier ? TIER_LABELS[it.tier] : '']);
      });
    });
    (notes || []).forEach(function (n) { rows.push(pad(['หมายเหตุ: ' + n])); });
    sh.getRange(1, COL, rows.length, WIDTH).setNumberFormat('@');
    sh.getRange(1, COL, rows.length, WIDTH).setValues(rows);
    sh.getRange(1, COL, 1, 1).setFontWeight('bold');
    sh.getRange(3, COL, 1, WIDTH).setFontWeight('bold');
  } catch (e) {
    Logger.log('writeDashboard_ error: ' + e.message);
  }
}

/** สร้างข้อความสรุป */
function buildMessage_(dayText, groups) {
  const lines = ['📢 แจ้งจัดครูสอนแทน', '📅 ' + dayText];
  groups.forEach(function (g) {
    lines.push('', (g.reason === REASON_DUTY ? '🚗 ครูที่ไปราชการ: ' : '🙋 ครูที่ลา: ') + g.name + ' (' + g.dept + ')');
    g.items.forEach(function (r) {
      const detail = slotText_(r);
      lines.push('• คาบ ' + r.period + (detail ? ' [' + detail + ']' : '') + ' : ' + r.sub +
        (r.co ? ' (สอนร่วมอยู่แล้ว)' : ''));
    });
  });
  return lines.join('\n');
}

/** รายละเอียดคาบ เช่น "ว30102 ชั้น 6/8 ห้อง 423" */
function slotText_(it) {
  return [it.subject, it.cls ? 'ชั้น ' + it.cls : '', it.room ? 'ห้อง ' + it.room : '']
    .filter(String).join(' ');
}

/** ส่งข้อความผ่าน LINE Messaging API (push ถ้าระบุ LINE_TO, ไม่ระบุ = broadcast) */
function sendLine_(text) {
  const token = CONFIG.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token || token.indexOf('ใส่_') === 0) throw new Error('ยังไม่ได้ใส่ Channel access token');
  const payload = { messages: [{ type: 'text', text: text.substring(0, 5000) }] };
  let url = 'https://api.line.me/v2/bot/message/broadcast';
  if (CONFIG.LINE_TO) {
    url = 'https://api.line.me/v2/bot/message/push';
    payload.to = CONFIG.LINE_TO;
  }
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('HTTP ' + res.getResponseCode() + ' ' + res.getContentText());
  }
}

function lineToken_() {
  const token = CONFIG.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token || token.indexOf('ใส่_') === 0) throw new Error('ยังไม่ได้ใส่ Channel access token');
  return token;
}

/** ส่งข้อความหาผู้ใช้คนเดียว (userId) */
function pushLine_(userId, text) {
  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + lineToken_() },
    payload: JSON.stringify({ to: userId, messages: [{ type: 'text', text: text.substring(0, 5000) }] }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('HTTP ' + res.getResponseCode() + ' ' + res.getContentText());
  }
}

function replyLine_(replyToken, text) {
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + lineToken_() },
    payload: JSON.stringify({ replyToken: replyToken, messages: [{ type: 'text', text: text }] }),
    muteHttpExceptions: true,
  });
}

/**
 * Webhook ของ LINE (ใช้ URL ของเว็บแอปเป็น Webhook URL)
 * ครูพิมพ์ "ชื่อ-นามสกุล" ส่งหา LINE OA -> ระบบเก็บ userId ลงคอลัมน์ D ของชีต "ครู"
 */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    (body.events || []).forEach(function (ev) {
      if (!ev.replyToken || !ev.source || !ev.source.userId) return;
      if (ev.type === 'follow') {
        replyLine_(ev.replyToken, 'สวัสดีครับ/ค่ะ 🙏 กรุณาพิมพ์ "ชื่อ-นามสกุล" ของท่าน (ไม่ต้องใส่คำนำหน้า) เพื่อลงทะเบียนรับแจ้งเตือนสอนแทน');
      } else if (ev.type === 'message' && ev.message && ev.message.type === 'text') {
        replyLine_(ev.replyToken, registerLineUser_(ev.message.text, ev.source.userId));
      }
    });
  } catch (err) {
    Logger.log('doPost error: ' + err.message);
  }
  return ContentService.createTextOutput('OK');
}

/** จับคู่ข้อความที่ครูพิมพ์กับชื่อในชีต "ครู" แล้วบันทึก userId */
function registerLineUser_(text, userId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return 'ระบบไม่ว่าง กรุณาลองใหม่อีกครั้ง';
  try {
    const sh = getSheet_(SpreadsheetApp.getActiveSpreadsheet(), CONFIG.SHEET_TEACHER);
    const q = norm_(String(text).replace(/[\u200B-\u200D\uFEFF]/g, '')).replace(/^(นาย|นางสาว|นาง|น\.ส\.|ว่าที่\s?ร\.ต\.|ว่าที่ร้อยตรี)\s?/, '');
    if (q.length < 3) return 'กรุณาพิมพ์ "ชื่อ-นามสกุล" ของท่าน';
    if (sh.getMaxColumns() < 4) sh.insertColumnsAfter(sh.getMaxColumns(), 4 - sh.getMaxColumns());
    const rows = dataRows_(sh, 4);
    let hits = [];
    rows.forEach(function (r, i) {
      const name = norm_(r[0]);
      if (name && name.replace(/\s/g, '').indexOf(q.replace(/\s/g, '')) !== -1) hits.push(i);
    });
    if (hits.length === 0) {
      // ไม่เจอตรงตัว: ลองหาชื่อที่ใกล้เคียง (ตัดอักขระล่องหน/วรรณยุกต์ออกก่อนเทียบ)
      const key = function (v) { return String(v).replace(/[\u200B-\u200D\uFEFF\s]/g, '').replace(/[\u0E48-\u0E4C]/g, ''); };
      const parts = q.split(/\s+/).filter(function (x) { return x.length >= 3; });
      const near = [];
      rows.forEach(function (r, i) {
        const k = key(r[0]);
        if (!k) return;
        if (parts.some(function (x) { return k.indexOf(key(x)) !== -1; })) near.push(i);
      });
      if (near.length) {
        return 'ไม่พบชื่อ "' + q + '" ตรงตัว ลองพิมพ์ชื่อตามนี้:\n' +
          near.slice(0, 5).map(function (i) { return '• ' + norm_(rows[i][0]); }).join('\n');
      }
      return 'ไม่พบชื่อ "' + q + '" ในระบบ กรุณาพิมพ์ชื่อและนามสกุลให้ตรงกับตารางสอน';
    }
    if (hits.length > 1) {
      return 'พบหลายชื่อ กรุณาพิมพ์ให้ครบทั้งชื่อและนามสกุล:\n' +
        hits.slice(0, 5).map(function (i) { return '• ' + norm_(rows[i][0]); }).join('\n');
    }
    const i = hits[0], cur = norm_(rows[i][3]);
    if (cur && cur !== userId) return 'ชื่อนี้ลงทะเบียนกับบัญชี LINE อื่นแล้ว กรุณาติดต่อผู้ดูแลระบบ';
    sh.getRange(i + 2, 4).setNumberFormat('@').setValue(userId);
    if (!norm_(sh.getRange(1, 4).getValue())) sh.getRange(1, 4).setValue('LINE userId').setFontWeight('bold');
    return '✅ ลงทะเบียนสำเร็จ: ' + norm_(rows[i][0]) + '\nท่านจะได้รับแจ้งเมื่อถูกจัดสอนแทน';
  } finally {
    lock.releaseLock();
  }
}

/** แสดงรายชื่อครูที่ยังไม่มี LINE userId */
function showUnregistered() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rows = dataRows_(getSheet_(ss, CONFIG.SHEET_TEACHER), 4)
    .filter(function (r) { return norm_(r[0]) && !norm_(r[3]); })
    .map(function (r) { return norm_(r[0]); });
  notify_(rows.length ? 'ยังไม่ลงทะเบียน LINE (' + rows.length + ' คน):\n' + rows.join('\n') : 'ทุกคนลงทะเบียนแล้ว');
}

/** ทดสอบการเชื่อมต่อ LINE */
function testLine() {
  try {
    sendLine_('✅ ทดสอบระบบจัดครูสอนแทน: เชื่อมต่อ LINE สำเร็จ');
    notify_('ส่งข้อความทดสอบสำเร็จ');
  } catch (e) {
    notify_('ส่ง LINE ไม่สำเร็จ: ' + e.message);
  }
}

/** สร้างแผ่นงานและหัวตารางที่ยังไม่มี (ไม่แตะข้อมูลเดิม) */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const spec = {};
  spec[CONFIG.SHEET_TEACHER] = ['ชื่อครู', 'สาขาวิชา', 'จำนวนคาบที่เคยสอนแทน', 'LINE userId'];
  spec[CONFIG.SHEET_TIMETABLE] = ['ชื่อครู', 'วันที่สอน', 'คาบเรียน', 'รายวิชา', 'ชั้น', 'ห้องเรียน', 'หมายเหตุ'];
  spec[CONFIG.SHEET_DASHBOARD] = ['ระบุวัน', 'ระบุชื่อครูที่ลา', 'เหตุผล (ลา / ไปราชการ / ไม่ว่าง)'];
  spec[CONFIG.SHEET_LOG] = ['เวลาที่บันทึก', 'วันที่', 'ครูที่ลา', 'คาบ', 'ครูที่สอนแทน', 'สาขา', 'รายละเอียด', 'เหตุผล'];
  Object.keys(spec).forEach(function (name) {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, spec[name].length).setValues([spec[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  notify_('ตรวจสอบ/สร้างแผ่นงานเรียบร้อย');
}

// ---------------------------- ลำดับ / สรุปภาระ ----------------------------

const TIER_LABELS = ['', '1 วิชาเดียวกัน/ระดับเดียวกัน', '2 วิชาเดียวกัน/ต่างระดับ', '3 ระดับเดียวกัน/ต่างวิชา',
  '4 เคยลามาก่อน', '5 ครูที่ว่าง'];

function isTrainee_(dept) {
  return !!CONFIG.TRAINEE_DEPT && norm_(dept) === norm_(CONFIG.TRAINEE_DEPT);
}

/** ระดับชั้นจากช่อง "ชั้น" เช่น "6/8" -> "6", "ม.4/1" -> "4", "เลือก ม.5" -> "5" (ไม่พบ = '') */
function levelOf_(cls) {
  const s = norm_(cls);
  const m = s.match(/ม\.?\s*(\d)/) || s.match(/^(\d)\s*\//);
  return m ? m[1] : '';
}

/** ครู t อยู่ลำดับที่เท่าไรสำหรับคาบ slot {subject, level}; P = โปรไฟล์วิชา/ระดับที่ครูสอน */
function tierFor_(P, t, slot) {
  P = P || { subj: {}, lvl: {}, both: {} };
  if (slot.subject && slot.level && P.both[slot.subject + '|' + slot.level]) return 1;
  if (slot.subject && P.subj[slot.subject]) return 2;
  if (slot.level && P.lvl[slot.level]) return 3;
  if (t.leaves > 0) return 4;
  return 5;
}

/** เวลาที่บันทึก (Date) -> เลข yyyyMMddHHmmss สำหรับเทียบก่อนหลัง; ค่าอื่น = 0 */
function tsKey_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) {
    return Number(Utilities.formatDate(v, tz, 'yyyyMMddHHmmss'));
  }
  return 0;
}

function rebuildSummary() {
  writeSummary_(SpreadsheetApp.getActiveSpreadsheet());
  notify_('อัปเดตแท็บ "' + CONFIG.SHEET_SUMMARY + '" เรียบร้อย');
}

/** รีเซ็ตยอดสอนแทนของภาคเรียนนี้เป็น 0 (ประวัติในชีต "บันทึก" ยังอยู่ครบ) */
function resetSemester() {
  const ui = SpreadsheetApp.getUi();
  const ans = ui.alert('เริ่มภาคเรียนใหม่',
    'ยอด "จำนวนคาบที่เคยสอนแทน" ในชีต "' + CONFIG.SHEET_TEACHER + '" ของทุกคนจะเป็น 0 เพื่อเริ่มเกลี่ยใหม่\n' +
    '(ประวัติในชีต "' + CONFIG.SHEET_LOG + '" ไม่ถูกลบ)\n\nต้องการดำเนินการต่อหรือไม่', ui.ButtonSet.YES_NO);
  if (ans !== ui.Button.YES) return;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = getSheet_(ss, CONFIG.SHEET_TEACHER);
  if (sh.getLastRow() > 1) sh.getRange(2, 3, sh.getLastRow() - 1, 1).setValue(0);
  writeSummary_(ss);
  ui.alert('รีเซ็ตยอดสอนแทนเรียบร้อย');
}

/**
 * แท็บ "สรุปภาระ": ประวัติการลา + ประวัติการสอนแทนของครูแต่ละคน (คำนวณใหม่จากชีต "ครู" และ "บันทึก")
 * ไฮไลต์แดง = สูงกว่าค่าเฉลี่ยเกิน BALANCE_MARGIN, เขียว = ต่ำกว่าค่าเฉลี่ยเกิน BALANCE_MARGIN
 */
function writeSummary_(ss) {
  try {
    const teachers = dataRows_(getSheet_(ss, CONFIG.SHEET_TEACHER), 3)
      .map(function (r) { return { name: norm_(r[0]), dept: norm_(r[1]), term: Number(r[2]) || 0 }; })
      .filter(function (t) { return t.name; });
    const shLog = ss.getSheetByName(CONFIG.SHEET_LOG);
    const leaveDays = {}, otherDays = {}, total = {}, last = {};
    if (shLog && shLog.getLastRow() > 1) {
      const cols = Math.min(8, shLog.getMaxColumns());
      shLog.getRange(2, 1, shLog.getLastRow() - 1, cols).getValues().forEach(function (r) {
        while (r.length < 8) r.push('');
        const who = norm_(r[2]), why = norm_(r[7]), day = norm_(r[1]);
        if (who) {
          const bag = (why === '' || why === REASON_LEAVE) ? leaveDays : otherDays;
          (bag[who] = bag[who] || {})[day] = true;
        }
        const sub = norm_(r[4]);
        if (!sub || sub === CONFIG.NO_TEACHER_TEXT || sub === '-' || norm_(r[6]).indexOf('ครูสอนร่วม') !== -1) return;
        total[sub] = (total[sub] || 0) + 1;
        last[sub] = day;      // แถวเรียงตามเวลาบันทึก แถวท้ายสุดคือครั้งล่าสุด
      });
    }
    const pool = teachers.filter(function (t) { return !isTrainee_(t.dept); });
    const avg = pool.length ? pool.reduce(function (s, t) { return s + t.term; }, 0) / pool.length : 0;
    const m = CONFIG.BALANCE_MARGIN;
    const head = ['ครู', 'สาขา', 'วันที่ลา', 'ไปราชการ/ไม่ว่าง (วัน)', 'สอนแทนภาคเรียนนี้ (คาบ)',
      'สอนแทนสะสมทั้งหมด (คาบ)', 'สอนแทนล่าสุด', 'เทียบค่าเฉลี่ย'];
    const rows = teachers.map(function (t) {
      const st = isTrainee_(t.dept) ? 'นิสิต (ไม่จัดสอนแทน)' : m > 0 && t.term > avg + m ? 'สูงกว่าค่าเฉลี่ย' : (m > 0 && t.term < avg - m ? 'ต่ำกว่าค่าเฉลี่ย' : 'ปกติ');
      return [t.name, t.dept, Object.keys(leaveDays[t.name] || {}).length, Object.keys(otherDays[t.name] || {}).length,
        t.term, total[t.name] || 0, last[t.name] || '-', st];
    });
    rows.push(['ค่าเฉลี่ย', '', '', '', Math.round(avg * 100) / 100, '', '', '']);
    const sh = ss.getSheetByName(CONFIG.SHEET_SUMMARY) || ss.insertSheet(CONFIG.SHEET_SUMMARY);
    sh.clear();
    if (sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.getRange(2, 7, rows.length, 1).setNumberFormat('@');
    sh.getRange(2, 1, rows.length, head.length).setValues(rows);
    sh.getRange(rows.length + 1, 1, 1, head.length).setFontWeight('bold');
    rows.forEach(function (r, i) {
      if (r[7] === 'สูงกว่าค่าเฉลี่ย') sh.getRange(i + 2, 1, 1, head.length).setBackground('#f4c7c3');
      else if (r[7] === 'ต่ำกว่าค่าเฉลี่ย') sh.getRange(i + 2, 1, 1, head.length).setBackground('#d9ead3');
    });
    sh.setFrozenRows(1);
  } catch (e) {
    Logger.log('writeSummary_ error: ' + e.message);
  }
}

// ---------------------------- ฟังก์ชันช่วย ----------------------------

function getSheet_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh) throw new Error('ไม่พบแผ่นงานชื่อ "' + name + '"');
  return sh;
}

/** อ่านข้อมูลตั้งแต่แถวที่ 2 จำนวน numCols คอลัมน์ (ถ้าชีตมีคอลัมน์น้อยกว่า จะเติมค่าว่างให้ครบ) */
function dataRows_(sh, numCols) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const have = Math.min(numCols, sh.getMaxColumns());
  return sh.getRange(2, 1, last - 1, have).getValues().map(function (r) {
    while (r.length < numCols) r.push('');
    return r;
  });
}

function norm_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
}

/** รับชื่อเป็นข้อความหรืออาร์เรย์ แยกด้วย , ; หรือขึ้นบรรทัดใหม่ แล้วตัดชื่อซ้ำออก */
function uniqueNames_(input) {
  const out = [];
  (Array.isArray(input) ? input : [input]).forEach(function (v) {
    String(v === null || v === undefined ? '' : v).split(/[,;\n]/).forEach(function (s) {
      const n = norm_(s);
      if (n && out.indexOf(n) === -1) out.push(n);
    });
  });
  return out;
}

/**
 * แปลงค่า "วัน" ให้เทียบกันได้ รองรับทั้งวันที่จริง (13/11/2569) และชื่อวัน (จันทร์ / วันจันทร์)
 * คืนค่า { text: ข้อความแสดงผล, date: 'yyyy-MM-dd' หรือ '', dayName: ชื่อวันไทย }
 */
function parseDay_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) {
    let y = Number(Utilities.formatDate(v, tz, 'yyyy'));
    const mo = Number(Utilities.formatDate(v, tz, 'M')), d = Number(Utilities.formatDate(v, tz, 'd'));
    if (y > 2400) { y -= 543; v = new Date(y, mo - 1, d, 12); }   // ผู้ใช้กรอกเป็น พ.ศ.
    if (y < 2000 || y > 2100) return { text: '', date: '', dayName: '', bad: true, badYear: y };
    const dayName = THAI_DAYS[Number(Utilities.formatDate(v, tz, 'u')) - 1];
    return {
      // ข้อความแสดงผล: วันพฤหัสบดีที่ 18 พฤษภาคม พ.ศ. 2569
      text: 'วัน' + dayName + 'ที่ ' + d + ' ' + THAI_MONTHS[mo - 1] + ' พ.ศ. ' + (y + 543),
      legacy: 'วัน' + dayName + ' ' + Utilities.formatDate(v, tz, 'dd/MM/yyyy'),   // รูปแบบเก่าในชีต "บันทึก"
      date: Utilities.formatDate(v, tz, 'yyyy-MM-dd'),
      dayName: dayName,
    };
  }
  const s = norm_(v);
  let name = s.replace(/^วัน/, '').replace(/ฯ|\./g, '');
  if (name === 'พฤหัส') name = 'พฤหัสบดี';
  return { text: s, date: '', dayName: name };
}

/** ถ้าทั้งสองฝั่งเป็นวันที่จริงให้เทียบวันที่ตรงตัว มิฉะนั้นเทียบด้วยชื่อวันในสัปดาห์ */
function sameDay_(a, b) {
  if (a.date && b.date) return a.date === b.date;
  return a.dayName !== '' && a.dayName === b.dayName;
}

/** รองรับช่องคาบที่ใส่หลายคาบ เช่น "1,2,5" */
function splitPeriods_(v) {
  return norm_(v).split(/[,،、\/]/).map(norm_).filter(function (p) { return p; });
}

function comparePeriod_(a, b) {
  const na = parseFloat(a), nb = parseFloat(b);
  if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
  return String(a).localeCompare(String(b), 'th');
}

function notify_(msg) {
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch (e) {
    Logger.log(msg); // กรณีรันจากตัวแก้ไขสคริปต์/ทริกเกอร์ที่ไม่มีหน้าจอ
  }
}
