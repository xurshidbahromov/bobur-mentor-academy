// api/attendance-cron.js
// Dars tugashiga 15 daqiqa qolganida admin(lar)ga davomat eslatmasini yuboradi

import { createClient } from '@supabase/supabase-js';
import { Telegraf } from 'telegraf';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

const bot = process.env.BOT_TOKEN ? new Telegraf(process.env.BOT_TOKEN) : null;

const ADMIN_TG_IDS = (process.env.ADMIN_TG_IDS || '2064830631,930430910')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const ADMIN_URL = process.env.ADMIN_ATTENDANCE_URL || 'https://bobur-mentor-academy.vercel.app/admin/attendance';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getUzbekistanDateISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());
}

function getUzbekistanDateDisplay() {
  return new Date().toLocaleDateString('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Tashkent',
  });
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).end();
  }

  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!bot || !supabase) {
    return res.status(500).json({ error: 'Missing environment variables' });
  }

  try {
    const { data: groups, error } = await supabase.rpc('get_groups_needing_reminder');
    if (error) throw error;

    if (!groups || groups.length === 0) {
      return res.status(200).json({ message: 'No reminders needed right now.', checked_at: new Date().toISOString() });
    }

    const todayISO = getUzbekistanDateISO();
    const todayDisplay = getUzbekistanDateDisplay();
    let sentCount = 0;

    for (const group of groups) {
      const alreadyFull =
        Number(group.attendance_count) >= Number(group.student_count) &&
        Number(group.student_count) > 0;

      if (alreadyFull) {
        const { error: upsertErr } = await supabase.from('attendance_reminders').upsert({
          group_id: group.group_id,
          reminder_date: todayISO,
        }, { onConflict: 'group_id,reminder_date' });
        if (upsertErr) console.error('attendance_reminders upsert error:', upsertErr);
        continue;
      }

      const missing = Number(group.student_count) - Number(group.attendance_count);
      const message =
        `⏰ <b>Davomat eslatmasi!</b>\n\n` +
        `📚 Guruh: <b>${escapeHtml(group.group_name)}</b>\n` +
        `📅 Sana: ${todayDisplay}\n` +
        `⏱ Dars tugash vaqti: <b>${escapeHtml(group.end_time)}</b>\n\n` +
        (Number(group.attendance_count) === 0
          ? `❗ Bugungi davomat hali <b>olinmagan</b>.`
          : `⚠️ <b>${missing}</b> ta o'quvchining davomati belgilanmagan.`) +
        `\n\n👉 <a href="${ADMIN_URL}">Admin panelga o'tish</a>`;

      for (const adminId of ADMIN_TG_IDS) {
        try {
          await bot.telegram.sendMessage(adminId, message, {
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          });
          sentCount++;
        } catch (tgErr) {
          console.error(`Failed to send to admin ${adminId}:`, tgErr.message);
        }
      }

      const { error: upsertErr } = await supabase.from('attendance_reminders').upsert({
        group_id: group.group_id,
        reminder_date: todayISO,
      }, { onConflict: 'group_id,reminder_date' });
      if (upsertErr) console.error('attendance_reminders upsert error:', upsertErr);
    }

    return res.status(200).json({
      success: true,
      groups_reminded: groups.length,
      messages_sent: sentCount,
    });
  } catch (err) {
    console.error('Attendance cron error:', err);
    return res.status(500).json({ error: err.message });
  }
}
