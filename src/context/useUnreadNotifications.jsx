import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

export function useUnreadNotifications() {
  const { user } = useAuth()
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    const userId = user?.id
    if (!userId) return

    const fetchCount = async () => {
      const { count } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false)

      setUnreadCount(count || 0)
    }

    fetchCount()

    const handleUpdate = () => {
      fetchCount()
    }

    window.addEventListener('bma:new-notification', handleUpdate)
    return () => {
      window.removeEventListener('bma:new-notification', handleUpdate)
    }
  }, [user?.id])

  return user?.id ? unreadCount : 0
}
