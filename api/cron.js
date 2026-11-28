import { createClient } from '@supabase/supabase-js';
import { Telegraf, Markup } from 'telegraf';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

const BOT_TOKEN = process.env.BOT_TOKEN;
const bot = BOT_TOKEN ? new Telegraf(BOT_TOKEN) : null;
const WEB_APP_URL = process.env.WEB_APP_URL || 'https://bobur-mentor-academy.vercel.app/';

const MESSAGES = [
  "🎓 Oliy ta'limga kirish imkoniyatini qo'ldan boy bermang! Bugungi kunlik bonusingizni oling va darslarni davom ettiring! 🚀",
  "👀 Raqobatchilaringiz allaqachon dars qilishyapti! Bugungi tangalarni yig'ib, bilimingizni oshirish vaqti keldi.",
  "🎁 Qattiq mehnat — omad kalitidir! Platformaga kiring va bugungi sovg'angizni oling!",
  "🔥 O'z ustingizda ishlashdan to'xtamang. Ketma-ketlikni (streak) saqlab qolish uchun bugungi darsingizni bajaring!",
  "💰 Kunlik bepul tangalaringiz sizni kutmoqda! Ularni yig'ib reytingda yuqoriga ko'tariling."
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).end();
  }

  // Enforce CRON_SECRET when configured
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!bot || !supabase) {
    return res.status(500).json({ error: 'Missing environment variables' });
  }

  try {
    const { data: users, error } = await supabase.rpc('get_users_for_daily_reminder');
    if (error) throw error;
    if (!users || users.length === 0) {
      return res.status(200).json({ message: 'No users to remind today.' });
    }

    let successCount = 0;
    const validUsers = users.filter((u) => Boolean(u.telegram_id));
    const CHUNK_SIZE = 20;

    // Send in paced chunks to respect Telegram's 30 msg/s limit and avoid serverless timeout
    for (let i = 0; i < validUsers.length; i += CHUNK_SIZE) {
      const chunk = validUsers.slice(i, i + CHUNK_SIZE);
      const results = await Promise.allSettled(
        chunk.map((user) => {
          const randomMsg = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];
          const greeting = `Assalomu alaykum, <b>${escapeHtml(user.full_name || "do'stim")}</b>!\n\n`;
          return bot.telegram.sendMessage(
            user.telegram_id,
            greeting + randomMsg,
            {
              parse_mode: 'HTML',
              ...Markup.inlineKeyboard([
                Markup.button.webApp('🔥 Tangalarni olish', WEB_APP_URL)
              ])
            }
          );
        })
      );
      successCount += results.filter((r) => r.status === 'fulfilled').length;
      if (i + CHUNK_SIZE < validUsers.length) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }

    return res.status(200).json({
      success: true,
      message: `Reminders sent to ${successCount}/${validUsers.length} users.`
    });
  } catch (err) {
    console.error('Cron Error:', err);
    return res.status(500).json({ error: err.message });
  }
}
