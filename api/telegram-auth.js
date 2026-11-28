// api/telegram-auth.js
// Verifies Telegram Mini App initData using HMAC-SHA256 with BOT_TOKEN
// and mints a verified Supabase session token_hash without exposing passwords on the client.

import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const BOT_TOKEN = process.env.BOT_TOKEN;
const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabaseAdmin = (supabaseUrl && serviceRoleKey)
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  // Reject stale initData (> 24 hours old)
  const authDate = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authDate || Math.abs(nowSec - authDate) > 86400) {
    return null;
  }

  params.delete('hash');
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const hashBuf = Buffer.from(hash, 'hex');
  const computedBuf = Buffer.from(computedHash, 'hex');
  if (hashBuf.length !== computedBuf.length || !crypto.timingSafeEqual(hashBuf, computedBuf)) {
    return null;
  }

  const userStr = params.get('user');
  if (!userStr) return null;

  try {
    return JSON.parse(userStr);
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!BOT_TOKEN || !supabaseAdmin) {
    return res.status(500).json({ error: 'Server auth is not configured' });
  }

  try {
    const { initData } = req.body || {};
    const tgUser = verifyTelegramInitData(initData, BOT_TOKEN);

    if (!tgUser?.id) {
      return res.status(401).json({ error: 'Invalid Telegram initData signature' });
    }

    const email = `tg_${tgUser.id}@tgapp.io`;
    const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') || tgUser.username || 'Telegram User';
    const avatarUrl = tgUser.photo_url || null;

    // Generate magic link (works for existing users; if user doesn't exist, create first)
    let linkRes = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });

    let isNewUser = false;
    if (linkRes.error) {
      const randomPassword = crypto.randomBytes(32).toString('hex');
      const { error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: randomPassword,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          avatar_url: avatarUrl,
          telegram_id: String(tgUser.id),
          username: tgUser.username || '',
        },
      });
      if (createErr && !createErr.message?.toLowerCase().includes('already')) {
        throw createErr;
      }
      isNewUser = true;
      linkRes = await supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email,
      });
      if (linkRes.error) throw linkRes.error;
    }

    const userId = linkRes.data?.user?.id;
    const hashedToken = linkRes.data?.properties?.hashed_token;

    if (!userId || !hashedToken) {
      throw new Error('Failed to generate verified session token');
    }

    // Keep profile synced via service_role
    await supabaseAdmin.from('profiles').upsert({
      id: userId,
      full_name: fullName,
      avatar_url: avatarUrl,
      telegram_id: String(tgUser.id),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });

    return res.status(200).json({
      token_hash: hashedToken,
      email,
      is_new_user: isNewUser,
    });
  } catch (err) {
    console.error('Telegram auth error:', err);
    return res.status(500).json({ error: 'Authentication failed' });
  }
}
