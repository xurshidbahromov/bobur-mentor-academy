// src/hooks/useStreak.js
// Streak + Coin claim logic (UTC+5 Uzbekistan Time via server-side RPCs)

import { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import confetti from 'canvas-confetti'
import { toast } from 'sonner'

/**
 * Helper to get Uzbekistan (UTC+5) date string YYYY-MM-DD
 */
export const getUzDate = (offsetDays = 0) => {
  const now = new Date()
  const uzDate = new Date(now.getTime() + (5 * 60 * 60 * 1000) + (offsetDays * 24 * 60 * 60 * 1000))
  return uzDate.toISOString().split('T')[0]
}

export function useStreak() {
  const { user, profile, setProfile } = useAuth()
  const [claiming, setClaiming]       = useState(false)
  const [justClaimed, setJustClaimed] = useState(false)

  const streakCheckedForRef = useRef(null)

  const today = getUzDate()
  const canClaim = Boolean(user && profile && profile.last_claimed_date !== today)

  // 1. Automatic Streak Management on mount (via atomic RPC)
  useEffect(() => {
    const userId = user?.id
    const profileId = profile?.id
    if (!userId || !profileId) return
    if (streakCheckedForRef.current === userId) return
    streakCheckedForRef.current = userId

    if (profile.last_visit_date === getUzDate()) return

    supabase
      .rpc('record_daily_visit')
      .then(({ data, error }) => {
        if (!error && data && setProfile) {
          setProfile(data)
        }
      })
  }, [user?.id, profile?.id, profile?.last_visit_date, setProfile])

  // Reset when user logs out
  useEffect(() => {
    if (!user?.id) streakCheckedForRef.current = null
  }, [user?.id])

  // 2. Manual Claim Function (Atomic server-side RPC)
  const claimDailyReward = async () => {
    if (!user || !profile || claiming) return

    if (profile.last_claimed_date === getUzDate()) {
      toast.error("Bugun allaqachon mukofot olgansiz!")
      return
    }

    setClaiming(true)
    try {
      const { data, error } = await supabase.rpc('claim_daily_reward')
      if (error) throw error

      if (!data?.success) {
        if (data?.error === 'already_claimed') {
          toast.error("Bugun allaqachon mukofot olgansiz!")
        } else {
          toast.error("Xatolik yuz berdi. Qayta urinib ko'ring.")
        }
        return
      }

      if (data.profile && setProfile) {
        setProfile(data.profile)
      }
      setJustClaimed(true)

      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#F59E0B', '#10B981', '#3461FF']
      })

      toast.success("Muborak bo'lsin! 🎁", {
        description: "1 ta Coin balansingizga qo'shildi!",
        duration: 4000
      })

      setTimeout(() => setJustClaimed(false), 3000)
    } catch (err) {
      console.error('Claim Reward Error:', err)
      toast.error("Xatolik yuz berdi. Qayta urinib ko'ring.")
    } finally {
      setClaiming(false)
    }
  }

  return {
    canClaim,
    claiming,
    justClaimed,
    claimDailyReward,
    streak: profile?.streak_count || 0,
    coins: profile?.coins || 0
  }
}
