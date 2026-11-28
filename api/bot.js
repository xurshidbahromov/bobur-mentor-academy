import crypto from 'crypto';
import { Telegraf, Markup } from 'telegraf';
import { createClient } from '@supabase/supabase-js';

const BOT_TOKEN = process.env.BOT_TOKEN;
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
const bot = BOT_TOKEN ? new Telegraf(BOT_TOKEN) : null;
const WEB_APP_URL = process.env.WEB_APP_URL || 'https://bobur-mentor-academy.vercel.app/';
const ADMIN_TG_IDS = (process.env.ADMIN_TG_IDS || '2064830631,930430910')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Use SUPABASE_SERVICE_ROLE_KEY for backend bot operations (fallback to anon only for local dev)
const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildMainKeyboard({ isParent, isAdmin }) {
  const keyboardButtons = [['👤 Profil', '🎁 Taklifnoma']];
  if (isParent) {
    keyboardButtons.push(['📊 Farzandim davomati', "📋 Guruh ma'lumotlari"]);
  } else {
    keyboardButtons.push(["👨‍👩‍👧 Ota-ona sifatida ro'yxatdan o'tish"]);
  }
  keyboardButtons.push(['ℹ️ Yordam']);
  if (isAdmin) {
    keyboardButtons.push(['📊 Statistika']);
  }
  return keyboardButtons;
}

function verifySecretToken(received, expected) {
  if (!expected) return true; // If secret is not configured yet, don't break existing webhook
  if (!received) return false;
  const a = Buffer.from(String(received));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

if (bot) {
  // ── 1. /start ──
  bot.start(async (ctx) => {
    try {
      const isAdmin = ADMIN_TG_IDS.includes(String(ctx.from.id));

      let isParent = false;
      if (supabase) {
        const { data } = await supabase
          .from('crm_parents')
          .select('id')
          .eq('telegram_chat_id', ctx.from.id)
          .eq('is_verified', true)
          .limit(1)
          .maybeSingle();
        if (data) isParent = true;
      }

      const keyboardButtons = buildMainKeyboard({ isParent, isAdmin });

      await ctx.reply(
        'Asosiy menyu aktivlashtirildi 👇',
        Markup.keyboard(keyboardButtons).resize()
      );

      await ctx.reply(
        `Assalomu alaykum, <b>${escapeHtml(ctx.from.first_name)}</b>! 👋\n\n<b>Bobur Mentor</b> platformasiga xush kelibsiz.\n\nDarslarni davom ettirish va bilimlaringizni oshirish uchun pastdagi tugmani bosing:`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            [Markup.button.webApp("🚀 O'QISHNI BOSHLASH", WEB_APP_URL)]
          ])
        }
      );
    } catch (err) {
      console.error('/start error:', err);
      await ctx.reply("❌ Xatolik yuz berdi. Qayta urinib ko'ring.");
    }
  });

  // ── 2. /profile va "👤 Profil" tugmasi ──
  const handleProfile = async (ctx) => {
    if (!supabase) return await ctx.reply('❌ Tizimda xatolik (Baza ulanmagan).');
    const tgId = String(ctx.from.id);

    try {
      const { data: profile, error } = await supabase.rpc('get_profile_by_telegram_id', { p_tg_id: tgId });
      if (error) throw error;
      if (!profile || profile.length === 0) {
        return await ctx.reply(
          "Siz hali platformaga kirmagansiz yoki profilingiz Telegramingizga ulanmagan.\n\nIltimos, quyidagi tugma orqali platformaga kiring:",
          Markup.inlineKeyboard([
            [Markup.button.webApp('🚀 Platformaga kirish', WEB_APP_URL)]
          ])
        );
      }

      const p = profile[0];
      const coins = p.coins ?? 0;
      const xp = p.xp ?? 0;
      const streak = p.streak_count ?? 0;
      const longestStreak = p.longest_streak ?? 0;
      const fullName = escapeHtml(p.full_name || ctx.from.first_name || 'Kiritilmagan');

      const msg =
        `👤 <b>Sizning Profilingiz</b>\n\n` +
        `Ism: <b>${fullName}</b>\n` +
        `Tangalar: <b>${coins} 🪙</b>\n` +
        `XP: <b>${xp} ⚡</b>\n` +
        `Streak: <b>${streak} 🔥</b>\n` +
        `Eng uzun streak: <b>${longestStreak} 🏆</b>`;

      return await ctx.reply(msg, { parse_mode: 'HTML' });
    } catch (err) {
      console.error('handleProfile error:', err);
      return await ctx.reply("❌ Ma'lumotlarni olishda xatolik yuz berdi.");
    }
  };
  bot.command('profile', handleProfile);
  bot.hears('👤 Profil', handleProfile);

  // ── 3. /referral va "🎁 Taklifnoma" tugmasi ──
  const handleReferral = async (ctx) => {
    if (!supabase) return;
    const tgId = String(ctx.from.id);

    try {
      const { data: profile, error } = await supabase.rpc('get_profile_by_telegram_id', { p_tg_id: tgId });
      if (error || !profile || profile.length === 0) {
        return await ctx.reply('Referral link olish uchun avval platformaga kiring.');
      }

      const userId = profile[0].id;
      const shareText = encodeURIComponent(
        `Men "Bobur Mentor" platformasida bilim olyapman! 🎉\n\nQuyidagi ssilka orqali o'tib, o'qishni boshla va bonuslarga ega bo'l!`
      );
      const referralLink = `https://t.me/share/url?url=${WEB_APP_URL}?startapp=ref_${userId}&text=${shareText}`;

      return await ctx.reply(
        `🎁 <b>Do'stlarni taklif qilish</b>\n\n` +
        `Sizning shaxsiy ssilkangiz:\n<code>${escapeHtml(WEB_APP_URL)}?startapp=ref_${escapeHtml(userId)}</code>\n\n` +
        `Yoki quyidagi tugmani bosib darhol do'stlaringizga ulashing:`,
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([
            Markup.button.url("↗️ Do'stlarga yuborish", referralLink)
          ])
        }
      );
    } catch (err) {
      console.error('handleReferral error:', err);
      return await ctx.reply('❌ Xatolik yuz berdi.');
    }
  };
  bot.command('referral', handleReferral);
  bot.hears('🎁 Taklifnoma', handleReferral);

  // ── 4. /stats va "📊 Statistika" tugmasi (Faqat Admin) ──
  const handleStats = async (ctx) => {
    if (!ADMIN_TG_IDS.includes(String(ctx.from.id))) {
      return await ctx.reply("Sizda bu buyruqni ishlatish huquqi yo'q.");
    }
    if (!supabase) return await ctx.reply('❌ Tizim xatosi (Supabase).');

    try {
      const { data: stats, error } = await supabase.rpc('get_bot_stats');
      if (error) throw error;

      const s = stats || {};
      const msg =
        `📊 <b>Platforma Statistikasi</b>\n\n` +
        `👤 Jami o'quvchilar: <b>${s.total_users ?? 0}</b>\n` +
        `🔥 Bugun qo'shilganlar: <b>${s.today_new_users ?? 0}</b>\n` +
        `🪙 Tarqatilgan tangalar: <b>${s.total_coins ?? 0}</b>\n` +
        `⚡ Jami XP: <b>${s.total_xp ?? 0}</b>`;

      return await ctx.reply(msg, { parse_mode: 'HTML' });
    } catch (err) {
      console.error('handleStats error:', err);
      return await ctx.reply('❌ Statistika olinmadi.');
    }
  };
  bot.command('stats', handleStats);
  bot.hears('📊 Statistika', handleStats);

  const handleHelp = async (ctx) => {
    return await ctx.reply(
      `Mavjud tugmalar va buyruqlar:\n` +
      `👤 Profil - Shaxsiy ma'lumotlar va tangalar\n` +
      `🎁 Taklifnoma - Do'stlarni taklif qilish\n` +
      `👨‍👩‍👧 Ota-ona sifatida ro'yxatdan o'tish - Farzandingiz davomatini kuzatish\n` +
      `/stats - Platforma statistikasi (Faqat Adminlar uchun)`
    );
  };
  bot.help(handleHelp);
  bot.hears('ℹ️ Yordam', handleHelp);

  // ── 5. Ota-ona ro'yxatdan o'tish va funksiyalar ──
  bot.hears("👨‍👩‍👧 Ota-ona sifatida ro'yxatdan o'tish", async (ctx) => {
    return await ctx.reply(
      '📱 Iltimos, telefon raqamingizni tasdiqlash uchun pastdagi "Raqamni ulashish" tugmasini bosing:',
      Markup.keyboard([
        [Markup.button.contactRequest('📱 Raqamni ulashish')]
      ]).resize().oneTime()
    );
  });

  bot.on('contact', async (ctx) => {
    if (!supabase) return await ctx.reply('❌ Tizimda xatolik.');
    try {
      const contact = ctx.message.contact;
      const tgId = ctx.from.id;
      const isAdmin = ADMIN_TG_IDS.includes(String(tgId));

      // Prevent contact card spoofing: must be the sender's own Telegram contact
      if (contact.user_id && contact.user_id !== tgId) {
        return await ctx.reply(
          '❌ Faqat o\'zingizning telefon raqamingizni "Raqamni ulashish" tugmasi orqali yuboring.',
          Markup.keyboard(buildMainKeyboard({ isParent: false, isAdmin })).resize()
        );
      }

      let p = contact.phone_number.replace(/\D/g, '');
      if (p.startsWith('9') && p.length === 9) p = '998' + p;

      const phoneList = [p, contact.phone_number];
      if (!contact.phone_number.startsWith('+')) phoneList.push('+' + contact.phone_number);

      if (p.length === 12 && p.startsWith('998')) {
        const formatted = `+998 (${p.substring(3, 5)}) ${p.substring(5, 8)}-${p.substring(8, 10)}-${p.substring(10, 12)}`;
        phoneList.push(formatted);
        phoneList.push(formatted.replace(/\s+/g, ''));
      }

      const { data: students, error } = await supabase.rpc('bot_verify_parent_phone', {
        p_phones: phoneList,
        p_tg_id: tgId
      });

      if (error || !students || students.length === 0) {
        return await ctx.reply(
          "❌ Kechirasiz, bu raqam tizimda topilmadi.\nIltimos mentorga murojaat qiling (bog'lanish uchun: @Bobur_mentor) va farzandingizga raqamingiz to'g'ri kiritilganiga ishonch hosil qiling.",
          Markup.keyboard(buildMainKeyboard({ isParent: false, isAdmin })).resize()
        );
      }

      const studentNames = students.map((s) => escapeHtml(s.student_name)).join(', ');

      return await ctx.reply(
        `🎉 Muvaffaqiyatli ro'yxatdan o'tdingiz!\n\nQuyidagi o'quvchilar profiliga ulandingiz:\n<b>${studentNames}</b>`,
        {
          parse_mode: 'HTML',
          ...Markup.keyboard(buildMainKeyboard({ isParent: true, isAdmin })).resize()
        }
      );
    } catch (err) {
      console.error('contact handler error:', err);
      return await ctx.reply("❌ Raqamni tekshirishda xatolik yuz berdi.");
    }
  });

  bot.hears('📊 Farzandim davomati', async (ctx) => {
    if (!supabase) return;
    try {
      const tgId = Number(ctx.from.id);
      const { data: parents, error } = await supabase.rpc('bot_get_parent_students', { p_tg_id: tgId });

      if (error || !parents || parents.length === 0) {
        return await ctx.reply("Siz ota-ona sifatida tasdiqlanmagansiz yoki farzandlaringiz tizimda topilmadi.");
      }

      const ATT_LABELS = { present: '✅ Keldi', absent: '❌ Kelmadi', late: '⏰ Kech keldi', excused: '📝 Sababli' };
      const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
      const fmtDate = (d) => {
        const [, m, day] = String(d).split('-');
        return `${parseInt(day, 10)}-${MONTHS[parseInt(m, 10) - 1] || m}`;
      };

      for (const p of parents) {
        const [{ data: records, error: attErr }, { data: hwRecords, error: hwErr }] = await Promise.all([
          supabase.rpc('bot_get_student_attendance', { p_student_id: p.student_id }),
          supabase.rpc('bot_get_student_homework', { p_student_id: p.student_id }),
        ]);
        if (attErr) console.error('attErr:', attErr);
        if (hwErr) console.error('hwErr:', hwErr);

        const hwMap = {};
        (hwRecords || []).forEach((h) => { hwMap[h.lesson_date] = { done: h.done, note: h.note }; });
        const hwDone = (hwRecords || []).filter((h) => h.done === true).length;
        const hwNotDone = (hwRecords || []).filter((h) => h.done === false).length;

        const recent = (records || []).map((r) => {
          const attLabel = ATT_LABELS[r.status] || escapeHtml(r.status);
          const attLine = r.note ? `${attLabel} (${escapeHtml(r.note)})` : attLabel;
          const hw = hwMap[r.lesson_date];
          let hwLine = '';
          if (hw !== undefined) {
            hwLine = hw.done ? '📚 Vazifani bajargan' : '📚 Vazifani bajarmagan';
            if (hw.note) hwLine += ` (${escapeHtml(hw.note)})`;
          }
          const parts = [attLine, hwLine].filter(Boolean).join(' · ');
          return `<b>${fmtDate(r.lesson_date)}</b>: ${parts}`;
        }).join('\n');

        const counts = (records || []).reduce((acc, r) => {
          acc[r.status] = (acc[r.status] || 0) + 1;
          return acc;
        }, {});

        const msg =
          `📊 <b>${escapeHtml(p.student_name)} — Davomat va vazifalar</b>\n\n` +
          `✅ Keldi: <b>${counts.present || 0}</b>  ❌ Kelmadi: <b>${counts.absent || 0}</b>  ⏰ Kech: <b>${counts.late || 0}</b>  📝 Sababli: <b>${counts.excused || 0}</b>\n` +
          `📚 Vazifa bajargan: <b>${hwDone}</b>  Vazifa bajarmagan: <b>${hwNotDone}</b>\n\n` +
          `<b>So'nggi darslar:</b>\n${recent || "Ma'lumot yo'q"}`;

        await ctx.reply(msg, { parse_mode: 'HTML' });
      }
    } catch (err) {
      console.error('attendance hears error:', err);
      await ctx.reply("❌ Davomat ma'lumotlarini olishda xatolik yuz berdi.");
    }
  });

  bot.hears("📋 Guruh ma'lumotlari", async (ctx) => {
    if (!supabase) return;
    try {
      const tgId = Number(ctx.from.id);
      const { data: parents, error } = await supabase.rpc('bot_get_parent_students', { p_tg_id: tgId });
      if (error || !parents || parents.length === 0) return await ctx.reply('Topilmadi.');

      for (const p of parents) {
        const msg =
          `📚 <b>Guruh ma'lumotlari</b>\n\n` +
          `👦 O'quvchi: <b>${escapeHtml(p.student_name)}</b>\n` +
          `🏫 Guruh: <b>${escapeHtml(p.group_name || '—')}</b>\n` +
          `📅 Kunlar: ${escapeHtml(p.schedule_days?.join(', ') || '—')}\n` +
          `🕐 Vaqt: ${escapeHtml(p.start_time || '—')}`;
        await ctx.reply(msg, { parse_mode: 'HTML' });
      }
    } catch (err) {
      console.error('group info error:', err);
      await ctx.reply("❌ Guruh ma'lumotlarini olishda xatolik yuz berdi.");
    }
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('Bot is running');
  }

  if (!verifySecretToken(req.headers['x-telegram-bot-api-secret-token'], WEBHOOK_SECRET)) {
    return res.status(401).send('Unauthorized');
  }

  if (!bot) {
    console.error('BOT_TOKEN missing.');
    return res.status(500).send('Misconfigured');
  }

  try {
    await bot.handleUpdate(req.body);
    return res.status(200).send('OK');
  } catch (error) {
    console.error('Update error:', error);
    // Return 200 to prevent Telegram infinite retry storms on bad updates
    return res.status(200).send('Handled');
  }
}
