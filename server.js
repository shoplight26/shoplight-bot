require('dotenv').config();
const express = require('express');
const axios = require('axios');

const app = express();
app.use(express.json());

const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'shoplight_token';
const ACCESS_TOKEN = process.env.ACCESS_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;
const API_URL = `https://graph.facebook.com/v19.0/${PHONE_NUMBER_ID}/messages`;

// --- שעות פעילות ---
const TIMEZONE = 'Asia/Jerusalem';

// מפתח = יום בשבוע (0=ראשון ... 6=שבת), ערך = [פתיחה, סגירה] בשעות 24h, null = סגור
const BUSINESS_HOURS = {
  0: [9, 19],  // ראשון
  1: [9, 19],  // שני
  2: [9, 19],  // שלישי
  3: [9, 19],  // רביעי
  4: [9, 19],  // חמישי
  5: [9, 14],  // שישי
  6: null,     // שבת
};

const DAY_NAMES_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

const HOURS_INFO =
  `⏰ שעות פעילות:\n` +
  `ראשון–חמישי: 09:00–19:00\n` +
  `שישי: 09:00–14:00\n` +
  `שבת: סגור`;

function getIsraelDateTime() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(new Date());

  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const dayIndex = dayMap[parts.find(p => p.type === 'weekday').value];
  const hour    = parseInt(parts.find(p => p.type === 'hour').value);
  const minute  = parseInt(parts.find(p => p.type === 'minute').value);
  return { dayIndex, hour, minute };
}

function findNextOpen(fromDay) {
  let idx = fromDay;
  let daysAhead = 0;
  do {
    daysAhead++;
    idx = (idx + 1) % 7;
  } while (!BUSINESS_HOURS[idx] && daysAhead < 7);
  return { nextDayIndex: idx, daysAhead, nextOpenHour: BUSINESS_HOURS[idx][0] };
}

function getBusinessStatus() {
  const { dayIndex, hour, minute } = getIsraelDateTime();
  const hours = BUSINESS_HOURS[dayIndex];
  const totalMinutes = hour * 60 + minute;

  if (!hours) {
    const { nextDayIndex, daysAhead, nextOpenHour } = findNextOpen(dayIndex);
    const nextDayName = DAY_NAMES_HE[nextDayIndex];
    return {
      isOpen: false,
      isSaturday: true,
      nextOpen: daysAhead === 1
        ? `מחר בשעה ${nextOpenHour}:00`
        : `יום ${nextDayName} בשעה ${nextOpenHour}:00`,
    };
  }

  const [openHour, closeHour] = hours;

  if (totalMinutes >= openHour * 60 && totalMinutes < closeHour * 60) {
    return { isOpen: true };
  }

  if (totalMinutes < openHour * 60) {
    return { isOpen: false, nextOpen: `היום בשעה ${openHour}:00` };
  }

  const { nextDayIndex, daysAhead, nextOpenHour } = findNextOpen(dayIndex);
  const nextDayName = DAY_NAMES_HE[nextDayIndex];
  return {
    isOpen: false,
    nextOpen: daysAhead === 1
      ? `מחר בשעה ${nextOpenHour}:00`
      : `יום ${nextDayName} בשעה ${nextOpenHour}:00`,
  };
}

function buildClosedNotice(status) {
  if (status.isSaturday) {
    return (
      `🌟 שבת שלום!\n\n` +
      `החנות סגורה בשבת. נפתח שוב ${status.nextOpen}.\n` +
      `${HOURS_INFO}\n\n` +
      `תוכל לשלוח הודעה ונחזור אליך בתחילת השבוע. 🙏\n\n`
    );
  }
  return (
    `⏰ שעות הפעילות שלנו הסתיימו.\n` +
    `נפתח שוב ${status.nextOpen}.\n` +
    `${HOURS_INFO}\n\n` +
    `תוכל לשלוח הודעה ונחזור אליך בשעות הפעילות. 🙏\n\n`
  );
}

// --- מחלקות ותפריט ---
const DEPARTMENTS = {
  '1': { name: 'קביעת פגישת יעוץ תאורה', phone: '972542859999' },
  '2': { name: 'שירות לקוחות',            phone: '972547675423' },
  '3': { name: 'טיפול בהזמנה קיימת',      phone: '972547675423', requiresOrder: true },
  '4': { name: 'מחלקת גבייה',             phone: '972547675423' },
  '5': { name: 'הנהלת חשבונות',           phone: '972549122477' },
  '6': { name: 'בדיקת סטטוס הזמנה',       phone: '972549809969' },
  '7': { name: 'מחסן',                    phone: '972547675264' },
  '8': { name: 'דלפק מכירות',             phone: '972546405105' },
};

const MENU =
  `שלום וברוך הבא לשופ לייט תאורה! 💡\n\n` +
  `במה נוכל לעזור לך היום?\n\n` +
  `1️⃣  קביעת פגישת יעוץ תאורה\n` +
  `2️⃣  שירות לקוחות\n` +
  `3️⃣  טיפול בהזמנה קיימת\n` +
  `4️⃣  מחלקת גבייה\n` +
  `5️⃣  הנהלת חשבונות\n` +
  `6️⃣  בדיקת סטטוס הזמנה\n` +
  `7️⃣  מחסן\n` +
  `8️⃣  דלפק מכירות\n\n` +
  `אנא שלח את המספר המתאים לבחירתך.`;

function buildMenuMessage(withHoursCheck = false) {
  if (!withHoursCheck) return MENU;
  const status = getBusinessStatus();
  return status.isOpen ? MENU : buildClosedNotice(status) + MENU;
}

// שמירת מצב שיחה לכל משתמש (in-memory)
const sessions = new Map();

async function sendMessage(to, text) {
  await axios.post(
    API_URL,
    { messaging_product: 'whatsapp', to, type: 'text', text: { body: text } },
    { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } }
  );
}

function buildRoutingMessage(dept, orderNum = null) {
  const link = `https://wa.me/${dept.phone}?text=${encodeURIComponent(
    orderNum
      ? `שלום, פניתי דרך הבוט בנושא "${dept.name}". מספר הזמנה/הצעת מחיר: ${orderNum}`
      : `שלום, פניתי דרך הבוט בנושא "${dept.name}"`
  )}`;

  let msg = `מעביר אותך ל${dept.name}. 👇\n\nלחץ על הקישור לפתיחת שיחה עם הנציג:\n${link}`;

  const status = getBusinessStatus();
  if (!status.isOpen) {
    msg += `\n\n⏰ שים לב: החנות כרגע סגורה.\nהנציג יחזור אליך ${status.nextOpen}.`;
  }

  return msg;
}

// --- Webhook ---
app.get('/webhook', (req, res) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
  console.log(`[Verify] mode=${mode} token=${token}`);
  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('[Verify] ✅ אומת בהצלחה');
    res.status(200).send(challenge);
  } else {
    console.log('[Verify] ❌ נכשל — verify token לא תואם');
    res.sendStatus(403);
  }
});

app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  console.log('[Webhook] קריאה נכנסת:', JSON.stringify(req.body));

  try {
    const message = req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!message || message.type !== 'text') {
      console.log('[Webhook] לא הודעת טקסט — מדלג');
      return;
    }

    const from = message.from;
    const text = message.text.body.trim();
    console.log(`[Webhook] הודעה מ-${from}: "${text}"`);
    const session = sessions.get(from);

    // פקודת תפריט מכל שלב
    if (['תפריט', 'menu', '0'].includes(text.toLowerCase())) {
      sessions.delete(from);
      await sendMessage(from, buildMenuMessage(true));
      return;
    }

    const currentSession = session || { step: 'menu' };

    if (currentSession.step === 'menu') {
      if (DEPARTMENTS[text]) {
        const dept = DEPARTMENTS[text];
        if (dept.requiresOrder) {
          sessions.set(from, { step: 'awaiting_order', dept });
          await sendMessage(from, 'אנא הכנס את מספר ההזמנה או הצעת המחיר שלך:');
        } else {
          sessions.delete(from);
          await sendMessage(from, buildRoutingMessage(dept));
        }
      } else {
        // הודעה לא מזוהה — הצג תפריט (עם הודעת שעות אם אין סשן)
        await sendMessage(from, buildMenuMessage(!session));
      }

    } else if (currentSession.step === 'awaiting_order') {
      sessions.delete(from);
      await sendMessage(from, buildRoutingMessage(currentSession.dept, text));
    }

  } catch (err) {
    console.error('[שגיאה]', err.response?.data || err.message);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ Bot running on port ${PORT}`));
