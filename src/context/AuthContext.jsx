// src/context/AuthContext.jsx
// Single source of truth for authentication state.
// Supports: email/password, Google OAuth, and verified Telegram Mini App auto-login.

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null)
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const fetchingProfileForRef = useRef(null)

  const fetchProfile = useCallback(async (userObj) => {
    if (!userObj?.id) return
    if (fetchingProfileForRef.current === userObj.id) return
    fetchingProfileForRef.current = userObj.id

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userObj.id)
        .single()

      if (data) {
        setProfile(data)
      } else if (error && error.code === 'PGRST116') {
        const email = userObj.email || ''
        const metaName = userObj.user_metadata?.full_name || userObj.user_metadata?.name || ''
        const fullName = metaName || email.split('@')[0] || "O'quvchi"
        const avatarUrl = userObj.user_metadata?.avatar_url || userObj.user_metadata?.picture || null

        const { data: newProfile } = await supabase
          .from('profiles')
          .upsert({
            id: userObj.id,
            full_name: fullName,
            avatar_url: avatarUrl,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'id' })
          .select()
          .single()

        if (newProfile) setProfile(newProfile)
      }
    } catch (err) {
      console.error('fetchProfile error:', err)
    } finally {
      fetchingProfileForRef.current = null
    }
  }, [])

  useEffect(() => {
    let isMounted = true

    const handleSession = async (nextSession) => {
      if (!isMounted) return
      setSession(nextSession)
      setUser(nextSession?.user ?? null)
      if (nextSession?.user) {
        await fetchProfile(nextSession.user)
      } else {
        setProfile(null)
      }
      if (isMounted) setLoading(false)
    }

    // Rely on onAuthStateChange (emits INITIAL_SESSION immediately in Supabase JS v2)
    // with a safe getSession() fallback only if needed.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        handleSession(nextSession)
      }
    )

    // Safety net: ensure loading never hangs permanently if network stalls
    supabase.auth.getSession()
      .then(({ data: { session: initialSession } }) => {
        if (isMounted && loading) {
          handleSession(initialSession)
        }
      })
      .catch((err) => {
        console.error('getSession error:', err)
        if (isMounted) setLoading(false)
      })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchProfile])

  // Real-time subscription to profile changes (scoped by user.id, UPDATE only)
  useEffect(() => {
    const userId = user?.id
    if (!userId) return

    const channel = supabase
      .channel(`profile-updates:${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        (payload) => {
          if (payload.new?.id) {
            setProfile(payload.new)
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user?.id])

  // Helper to process referral code
  const processReferral = useCallback(async () => {
    try {
      let refCode = new URLSearchParams(window.location.search).get('ref')
      if (!refCode) {
        const tgParam = window?.Telegram?.WebApp?.initDataUnsafe?.start_param
        if (tgParam && tgParam.startsWith('ref_')) {
          refCode = tgParam.replace('ref_', '')
        }
      }

      if (refCode && refCode.length === 36) {
        const { error } = await supabase.rpc('handle_referral', { p_referred_by_id: refCode })
        if (error) console.error('Referral error:', error)
      }
    } catch (err) {
      console.error('Referral processing error:', err)
    }
  }, [])

  // ── Standard auth ──────────────────────────────────────────────
  const signUp = async ({ email, password, fullName }) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName || '' } },
    })
    if (data?.user) {
      if (fullName) {
        await supabase.from('profiles').upsert({
          id: data.user.id,
          full_name: fullName,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'id' })
      }
      setTimeout(() => processReferral(), 1500)
    }
    return { data, error }
  }

  const signIn = async ({ email, password }) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    return { data, error }
  }

  const signInWithGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/dashboard` },
    })
    return { error }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
  }

  // ── Verified Telegram Mini App auto-login ──────────────────────
  // Sends raw signed initData to /api/telegram-auth for HMAC-SHA256 verification,
  // then exchanges the server-issued token_hash via supabase.auth.verifyOtp.
  const signInWithTelegram = useCallback(async (tgUser) => {
    const initData = window?.Telegram?.WebApp?.initData
    if (!tgUser?.id || !initData) {
      return { data: null, error: new Error('Telegram initData topilmadi') }
    }

    try {
      const resp = await fetch('/api/telegram-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData }),
      })

      const payload = await resp.json().catch(() => ({}))
      if (!resp.ok || !payload.token_hash) {
        return { data: null, error: new Error(payload.error || 'Telegram autentifikatsiya xatosi') }
      }

      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: payload.token_hash,
        type: 'magiclink',
      })

      if (error) return { data: null, error }

      localStorage.setItem('bma_tg_autologin', 'true')
      if (payload.is_new_user) {
        await processReferral()
      }

      return { data, error: null }
    } catch (err) {
      console.error('signInWithTelegram error:', err)
      return { data: null, error: err }
    }
  }, [processReferral])

  const value = {
    user, session, loading, profile, setProfile,
    isAdmin: profile?.role === 'admin',
    signIn, signUp, signOut,
    signInWithGoogle, signInWithTelegram,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>.')
  }
  return context
}
