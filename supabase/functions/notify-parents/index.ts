// supabase/functions/notify-parents/index.ts
// Supabase Edge Function — triggered when admin saves attendance
// Verifies admin JWT, sends Telegram messages directly via Bot API, and marks notified_at.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const ATT_LABELS: Record<string, string> = {
  present: '✅ Keldi',
  absent:  '❌ Kelmadi',
  late:    '⏰ Kech keldi',
  excused: '📝 Sababli',
}

function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: CORS_HEADERS })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const botToken = Deno.env.get('BOT_TOKEN')

    if (!botToken) {
      return new Response(JSON.stringify({ error: 'BOT_TOKEN is not configured' }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey)

    // 1. Verify caller JWT and confirm admin role
    const authHeader = req.headers.get('Authorization') || ''
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim()
    if (!jwt) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const { data: { user }, error: authErr } = await supabase.auth.getUser(jwt)
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Invalid token' }), {
        status: 401,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (callerProfile?.role !== 'admin') {
      return new Response(JSON.stringify({ error: 'Forbidden: admin only' }), {
        status: 403,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    // 2. Parse request body
    const { group_id, lesson_date } = await req.json()
    if (!group_id || !lesson_date) {
      return new Response(JSON.stringify({ error: 'group_id and lesson_date required' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const { data: group } = await supabase
      .from('crm_groups')
      .select('name')
      .eq('id', group_id)
      .single()

    // 3. Fetch unnotified attendance records with student_id & parents
    const { data: records, error } = await supabase
      .from('crm_attendance')
      .select(`
        id, student_id, status, note,
        crm_students (
          id, full_name,
          crm_parents (telegram_chat_id, is_verified)
        )
      `)
      .eq('group_id', group_id)
      .eq('lesson_date', lesson_date)
      .is('notified_at', null)

    if (error) throw error

    const results = []
    for (const rec of records || []) {
      const student = rec.crm_students as any
      const parents = Array.isArray(student?.crm_parents)
        ? student.crm_parents
        : student?.crm_parents ? [student.crm_parents] : []

      const verifiedParents = parents.filter((p: any) => p?.is_verified && p?.telegram_chat_id)
      if (verifiedParents.length === 0) continue

      const statusLabel = ATT_LABELS[rec.status] || escapeHtml(rec.status)
      const noteLine = rec.note ? `\n💬 Izoh: ${escapeHtml(rec.note)}` : ''
      const text =
        `📋 <b>Davomat xabarnomasi</b>\n\n` +
        `👦 O'quvchi: <b>${escapeHtml(student.full_name)}</b>\n` +
        `🏫 Guruh: <b>${escapeHtml(group?.name || '—')}</b>\n` +
        `📅 Sana: <b>${escapeHtml(lesson_date)}</b>\n` +
        `📌 Holat: <b>${statusLabel}</b>${noteLine}`

      let anySent = false
      for (const parent of verifiedParents) {
        try {
          const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: parent.telegram_chat_id,
              text,
              parse_mode: 'HTML',
            }),
          })
          if (tgRes.ok) anySent = true
        } catch (err) {
          console.error('Telegram send error:', err)
        }
      }

      if (anySent) {
        await supabase
          .from('crm_attendance')
          .update({ notified_at: new Date().toISOString() })
          .eq('id', rec.id)

        results.push({ student: student.full_name, ok: true })
      } else {
        results.push({ student: student.full_name, ok: false })
      }
    }

    return new Response(JSON.stringify({ sent: results.filter((r) => r.ok).length, results }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Internal error' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  }
})
