import { useState, useEffect } from 'react'
import { Users, Search, Coins, Flame, Calendar, CreditCard, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toast } from 'sonner'

export default function AdminUsers() {
  const [profiles, setProfiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [coinTarget, setCoinTarget] = useState(null)
  const [coinDelta, setCoinDelta] = useState('')
  const [savingCoins, setSavingCoins] = useState(false)

  async function fetchUsers() {
    setLoading(true)
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) toast.error('Foydalanuvchilarni yuklashda xatolik')
    else setProfiles(data || [])
    setLoading(false)
  }

  useEffect(() => {
    fetchUsers()
  }, [])

  const submitCoinAdjustment = async (e) => {
    e.preventDefault()
    if (!coinTarget || savingCoins) return
    const delta = parseInt(coinDelta, 10)
    if (!Number.isFinite(delta) || delta === 0) {
      toast.error("Noto'g'ri miqdor (masalan: +100 yoki -50)")
      return
    }

    setSavingCoins(true)
    try {
      const { data, error } = await supabase.rpc('adjust_user_coins', {
        p_target_user_id: coinTarget.id,
        p_delta: delta,
      })
      if (error) throw error
      if (!data?.success) throw new Error(data?.error || 'Xatolik yuz berdi')

      toast.success(`Coinlar yangilandi (yangi balans: ${data.coins})`)
      setCoinTarget(null)
      setCoinDelta('')
      fetchUsers()
    } catch (err) {
      toast.error(err.message || 'Coin yangilashda xatolik')
    } finally {
      setSavingCoins(false)
    }
  }

  const filteredUsers = profiles.filter(p =>
    p.full_name?.toLowerCase().includes(searchTerm.toLowerCase())
  )

  return (
    <div>
      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 800 }}>Foydalanuvchilar</h1>
        <p style={{ margin: '4px 0 0', color: '#94A3B8' }}>Platformadagi barcha o'quvchilar ro'yxati va ularning balansi.</p>
      </div>

      <div style={{ position: 'relative', marginBottom: '24px', maxWidth: '400px' }}>
        <Search size={18} style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
        <input
          type="text"
          placeholder="Ism bo'yicha qidirish..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ width: '100%', padding: '12px 16px 12px 48px', borderRadius: '12px', background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)', color: 'white', outline: 'none' }}
        />
      </div>

      <div style={{ background: '#1E293B', borderRadius: '20px', border: '1px solid rgba(255,255,255,0.05)', overflow: 'hidden' }}>
        <div className="admin-table-container">
          <table style={{ width: '100%', minWidth: '700px', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', color: '#94A3B8', fontSize: '0.875rem' }}>
                <th style={{ padding: '20px' }}>O'quvchi</th>
                <th style={{ padding: '20px' }}>Balans</th>
                <th style={{ padding: '20px' }}>Streak</th>
                <th style={{ padding: '20px' }}>Ro'yxatdan o'tdi</th>
                <th style={{ padding: '20px', textAlign: 'right' }}>Amallar</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <>
                  {[1, 2, 3, 4, 5].map(i => (
                    <tr key={i}>
                      <td style={{ padding: '16px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <div className="skeleton-loader" style={{ width: 40, height: 40, borderRadius: '50%', background: '#334155', flexShrink: 0 }} />
                          <div>
                            <div className="skeleton-loader" style={{ height: 14, width: 120, borderRadius: 6, marginBottom: 6, background: '#334155' }} />
                            <div className="skeleton-loader" style={{ height: 12, width: 70, borderRadius: 6, background: '#334155' }} />
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '16px 20px' }}><div className="skeleton-loader" style={{ height: 16, width: 60, borderRadius: 6, background: '#334155' }} /></td>
                      <td style={{ padding: '16px 20px' }}><div className="skeleton-loader" style={{ height: 16, width: 50, borderRadius: 6, background: '#334155' }} /></td>
                      <td style={{ padding: '16px 20px' }}><div className="skeleton-loader" style={{ height: 16, width: 90, borderRadius: 6, background: '#334155' }} /></td>
                      <td style={{ padding: '16px 20px', textAlign: 'right' }}><div className="skeleton-loader" style={{ height: 32, width: 36, borderRadius: 10, background: '#334155', marginLeft: 'auto' }} /></td>
                    </tr>
                  ))}
                </>
              ) : filteredUsers.length === 0 ? (
                <tr><td colSpan="5" style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>Foydalanuvchilar topilmadi.</td></tr>
              ) : filteredUsers.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.02)' }}>
                  <td style={{ padding: '20px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#334155', overflow: 'hidden' }}>
                        {p.avatar_url ? <img src={p.avatar_url} alt="av" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Users size={20} color="#64748B" style={{ margin: '10px' }} />}
                      </div>
                      <div>
                        <div style={{ fontWeight: 600 }}>{p.full_name || 'Ismsiz User'}</div>
                        <div style={{ fontSize: '0.75rem', color: '#64748B' }}>{p.role === 'admin' ? '🛡 Admin' : '🎓 Talaba'}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '20px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#F59E0B', fontWeight: 700 }}>
                      <Coins size={16} /> {(p.coins ?? 0).toLocaleString()}
                    </div>
                  </td>
                  <td style={{ padding: '20px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#EF4444', fontWeight: 700 }}>
                      <Flame size={16} /> {p.streak_count ?? 0} kun
                    </div>
                  </td>
                  <td style={{ padding: '20px' }}>
                    <div style={{ fontSize: '0.875rem', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Calendar size={14} /> {p.created_at ? new Date(p.created_at).toLocaleDateString('uz-UZ') : '—'}
                    </div>
                  </td>
                  <td style={{ padding: '20px', textAlign: 'right' }}>
                    <button
                      type="button"
                      onClick={() => { setCoinTarget(p); setCoinDelta('') }}
                      title="Balansni tahrirlash"
                      style={{ background: 'rgba(255,255,255,0.05)', border: 'none', color: '#3461FF', padding: '8px', borderRadius: '10px', cursor: 'pointer' }}
                    >
                      <CreditCard size={18} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Coin Adjustment Modal */}
      {coinTarget && (
        <div
          onClick={() => !savingCoins && setCoinTarget(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: '#1E293B', borderRadius: 24, padding: 28, width: '100%', maxWidth: 400, border: '1px solid rgba(255,255,255,0.08)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 800, color: '#FFFFFF' }}>Balansni tahrirlash</h3>
              <button type="button" onClick={() => !savingCoins && setCoinTarget(null)} style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: '0.875rem', color: '#94A3B8' }}>
              <strong style={{ color: '#FFFFFF' }}>{coinTarget.full_name || 'Ismsiz User'}</strong> — joriy balans: <strong style={{ color: '#F59E0B' }}>{(coinTarget.coins ?? 0).toLocaleString()} coin</strong>
            </p>
            <form onSubmit={submitCoinAdjustment} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <input
                type="number"
                required
                autoFocus
                placeholder="Masalan: 100 yoki -50"
                value={coinDelta}
                onChange={(e) => setCoinDelta(e.target.value)}
                style={{ width: '100%', padding: '12px 14px', borderRadius: 12, background: '#0F172A', border: '1px solid rgba(255,255,255,0.1)', color: 'white', outline: 'none', fontSize: '1rem', boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  disabled={savingCoins}
                  onClick={() => setCoinTarget(null)}
                  style={{ flex: 1, padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.06)', border: 'none', color: '#CBD5E1', fontWeight: 700, cursor: 'pointer' }}
                >
                  Bekor
                </button>
                <button
                  type="submit"
                  disabled={savingCoins}
                  style={{ flex: 1, padding: 12, borderRadius: 12, background: '#3461FF', border: 'none', color: 'white', fontWeight: 700, cursor: savingCoins ? 'not-allowed' : 'pointer', opacity: savingCoins ? 0.6 : 1 }}
                >
                  {savingCoins ? 'Saqlanmoqda...' : 'Saqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
