// src/components/ui/ErrorBoundary.jsx
import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, info) {
    console.error('ErrorBoundary caught:', error, info)
  }

  handleReload = () => {
    window.location.reload()
  }

  handleGoHome = () => {
    this.setState({ hasError: false, error: null })
    window.location.href = '/'
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: '#F8FAFC',
          textAlign: 'center',
        }}>
          <div style={{
            maxWidth: 420,
            width: '100%',
            background: '#FFFFFF',
            borderRadius: 24,
            padding: '32px 24px',
            boxShadow: '0 16px 40px rgba(15,23,42,0.08)',
            border: '1px solid #E2E8F0',
          }}>
            <div style={{ fontSize: '2.5rem', marginBottom: 12 }}>⚠️</div>
            <h2 className="outfit-font" style={{ margin: '0 0 8px', fontSize: '1.375rem', fontWeight: 800, color: '#0F172A' }}>
              Kutilmagan xatolik yuz berdi
            </h2>
            <p style={{ margin: '0 0 24px', fontSize: '0.9375rem', color: '#64748B', lineHeight: 1.5 }}>
              Sahifani yangilab ko'ring. Muammo davom etsa, bosh sahifaga qayting.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={this.handleGoHome}
                style={{
                  flex: 1, padding: '12px 16px', borderRadius: 14,
                  background: '#F1F5F9', color: '#334155', border: 'none',
                  fontWeight: 700, cursor: 'pointer', fontSize: '0.9375rem',
                }}
              >
                Bosh sahifa
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                style={{
                  flex: 1, padding: '12px 16px', borderRadius: 14,
                  background: '#3461FF', color: '#FFFFFF', border: 'none',
                  fontWeight: 700, cursor: 'pointer', fontSize: '0.9375rem',
                }}
              >
                Yangilash
              </button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
