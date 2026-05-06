require('dotenv').config();
const express = require('express');
const axios = require('axios');

const app = express();
app.use(express.json());

const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'shoplight_token';
const ACCESS_TOKEN = process.env.ACCESS_TOKEN;
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID;
const API_URL = `https://graph.facebook.com/v19.0/${PHONE_NUMBER_ID}/messages`;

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

// שמירת מצב שיחה לכל משתמש (in-memory)
const sessions = new Map();

async function sendMessage(to, text) {
  await axios.post(
    API_URL,
    {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text },
    },
    { headers: { Authorization: `Bearer ${ACCESS_TOKEN}` } }
  );
}

function buildRoutingMessage(dept, orderNum = null) {
  const link = `https://wa.me/${dept.phone}?text=${encodeURIComponent(
    orderNum
      ? `שלום, פניתי דרך הבוט בנושא "${dept.name}". מספר הזמנה/הצעת מחיר: ${orderNum}`
      : `שלום, פניתי דרך הבוט בנושא "${dept.name}"`
  )}`;
  return `מעביר אותך ל${dept.name}. 👇\n\nלחץ על הקישור לפתיחת שיחה עם הנציג:\n${link}`;
}

// אימות Webhook
app.get('/webhook', (req, res) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// קבלת הודעות
app.post('/webhook', async (req, res) => {
  res.sendStatus(200);

  try {
    const message = req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!message || message.type !== 'text') return;

    const from = message.from;
    const text = message.text.body.trim();
    const session = sessions.get(from) || { step: 'menu' };

    // פקודת תפריט בכל שלב
    if (['תפריט', 'menu', '0'].includes(text.toLowerCase())) {
      sessions.delete(from);
      await sendMessage(from, MENU);
      return;
    }

    if (session.step === 'menu') {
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
        await sendMessage(from, MENU);
      }

    } else if (session.step === 'awaiting_order') {
      sessions.delete(from);
      await sendMessage(from, buildRoutingMessage(session.dept, text));
    }

  } catch (err) {
    console.error('שגיאה:', err.response?.data || err.message);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ Bot running on port ${PORT}`));
