import React, { useMemo } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'

const MathRenderer = React.memo(function MathRenderer({ math, block = false }) {
  const rendered = useMemo(() => {
    if (!math) return null
    const str = String(math)
    if (!str.includes('$')) return { plain: true, text: str }

    const parts = str.split(/(\$\$[\s\S]*?\$\$|\$[\s\S]*?\$)/g)
    return {
      plain: false,
      tokens: parts.map((part) => {
        if (part.startsWith('$$') && part.endsWith('$$')) {
          try {
            return { type: 'html', html: katex.renderToString(part.slice(2, -2), { displayMode: true, throwOnError: false }) }
          } catch {
            return { type: 'error', text: part }
          }
        }
        if (part.startsWith('$') && part.endsWith('$')) {
          try {
            return { type: 'html', html: katex.renderToString(part.slice(1, -1), { displayMode: false, throwOnError: false }) }
          } catch {
            return { type: 'error', text: part }
          }
        }
        return { type: 'text', text: part }
      }),
    }
  }, [math])

  if (!rendered) return null
  if (rendered.plain) {
    return <span style={{ whiteSpace: 'pre-wrap' }}>{rendered.text}</span>
  }

  return (
    <span
      style={{
        fontSize: block ? '1.1em' : '1em',
        lineHeight: '1.5',
        whiteSpace: 'pre-wrap',
      }}
      className="katex-wrapper"
    >
      {rendered.tokens.map((tok, i) => {
        if (tok.type === 'html') {
          return <span key={i} dangerouslySetInnerHTML={{ __html: tok.html }} />
        }
        if (tok.type === 'error') {
          return <span key={i} style={{ color: '#EF4444' }}>{tok.text}</span>
        }
        return <React.Fragment key={i}>{tok.text}</React.Fragment>
      })}
    </span>
  )
})

export default MathRenderer
