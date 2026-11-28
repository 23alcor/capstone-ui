import { useEffect, useState } from 'react'

type LiveStatus = 'disconnected' | 'connecting' | 'live' | 'reconnecting' | 'error'

type LivePoint = {
  timestamp: string
  v_rms: number
  i_rms: number
}

export type LiveTwinSnapshot = {
  schema: 'capstone.twin.snapshot.v1'
  timestamp: string | null
  received_at?: string
  fault: {
    active: boolean
    confidence?: number
    type?: string | null
    type_confidence?: number | null
    location?: string | null
    location_confidence?: number | null
  }
  measurements: Record<string, LivePoint>
}

function initialEndpoint() {
  const configured = import.meta.env.VITE_LIVE_TWIN_URL?.trim()
  return (configured || localStorage.getItem('capstone-live-twin-url') || '').replace(/\/+$/, '')
}

export function useLiveTwinFeed() {
  const [apiUrl, setApiUrl] = useState(initialEndpoint)
  const [connectionUrl, setConnectionUrl] = useState(initialEndpoint)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<LiveStatus>(connectionUrl ? 'connecting' : 'disconnected')
  const [snapshot, setSnapshot] = useState<LiveTwinSnapshot | null>(null)

  useEffect(() => {
    if (!connectionUrl) {
      setStatus('disconnected')
      return
    }

    let endpoint: URL
    try {
      endpoint = new URL(connectionUrl)
    } catch {
      setStatus('error')
      return
    }
    if (!['http:', 'https:'].includes(endpoint.protocol) ||
        (window.location.protocol === 'https:' && endpoint.protocol !== 'https:')) {
      setStatus('error')
      return
    }

    setStatus('connecting')
    const source = new EventSource(`${connectionUrl}/events`)
    source.onopen = () => setStatus('live')
    source.onerror = () => setStatus('reconnecting')
    source.addEventListener('snapshot', (event) => {
      try {
        const next = JSON.parse((event as MessageEvent<string>).data) as LiveTwinSnapshot
        if (next.schema !== 'capstone.twin.snapshot.v1' || !next.fault) return
        setSnapshot(next)
        setStatus('live')
      } catch {
        setStatus('error')
      }
    })
    return () => source.close()
  }, [connectionUrl, attempt])

  const connect = () => {
    const normalized = apiUrl.trim().replace(/\/+$/, '')
    if (!normalized) {
      setStatus('error')
      return
    }
    setSnapshot(null)
    setApiUrl(normalized)
    setConnectionUrl(normalized)
    localStorage.setItem('capstone-live-twin-url', normalized)
    setAttempt((value) => value + 1)
  }

  const disconnect = () => {
    localStorage.removeItem('capstone-live-twin-url')
    setApiUrl('')
    setConnectionUrl('')
    setSnapshot(null)
    setStatus('disconnected')
  }

  return { apiUrl, setApiUrl, connect, disconnect, status, snapshot }
}

type PanelProps = ReturnType<typeof useLiveTwinFeed>

const STATUS_LABEL: Record<LiveStatus, string> = {
  disconnected: 'Disconnected',
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  error: 'Connection error',
}

const STATUS_COLOR: Record<LiveStatus, string> = {
  disconnected: 'text-slate-400',
  connecting: 'text-amber-300',
  live: 'text-emerald-400',
  reconnecting: 'text-amber-300',
  error: 'text-rose-400',
}

const percent = (value?: number | null) =>
  value == null ? '—' : `${(value * 100).toFixed(1)}%`

export function LiveTwinPanel({ apiUrl, setApiUrl, connect, disconnect, status, snapshot }: PanelProps) {
  return (
    <section className="rounded-2xl border border-cyan-500/30 bg-slate-900/60 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Live ML fault feed
        </h2>
        <span className={`text-xs font-semibold ${STATUS_COLOR[status]}`}>
          {STATUS_LABEL[status]}
        </span>
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          connect()
        }}
      >
        <input
          value={apiUrl}
          onChange={(event) => setApiUrl(event.target.value)}
          placeholder="https://your-live-api.example"
          aria-label="Live twin API URL"
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
        />
        <button
          type="submit"
          className="rounded-lg bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
        >
          Connect
        </button>
      </form>
      {status === 'error' && (
        <p className="mt-2 text-xs text-rose-300">
          Check the API URL, HTTPS, and the server’s allowed browser origin.
        </p>
      )}
      <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-slate-500">
        <span>Hosted pages need an HTTPS API; local dev can use http://127.0.0.1:8765.</span>
        {status !== 'disconnected' && (
          <button type="button" onClick={disconnect} className="shrink-0 hover:text-slate-300">
            Disconnect
          </button>
        )}
      </div>

      {snapshot && (
        <div className="mt-4 border-t border-slate-800 pt-4">
          <p className={`text-sm font-semibold ${snapshot.fault.active ? 'text-rose-300' : 'text-emerald-300'}`}>
            {snapshot.fault.active
              ? `Fault detected: ${snapshot.fault.type ?? 'type unknown'} · ${snapshot.fault.location ?? 'location unknown'}`
              : 'No fault detected'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Detection {percent(snapshot.fault.confidence)}
            {snapshot.fault.active && ` · type ${percent(snapshot.fault.type_confidence)} · location ${percent(snapshot.fault.location_confidence)}`}
          </p>
          <div className="mt-3 grid gap-1 text-xs text-slate-400 sm:grid-cols-3">
            {[1, 2, 3].map((phase) => {
              const point = snapshot.measurements?.[`632_${phase}`]
              return (
                <span key={phase}>
                  Phase {phase}: {point ? `V ${point.v_rms.toFixed(1)} V · I ${point.i_rms.toFixed(1)} A` : 'waiting'}
                </span>
              )
            })}
          </div>
          <p className="mt-2 text-[11px] text-slate-600">
            Sample {snapshot.timestamp ?? '—'} · advisory prediction
          </p>
        </div>
      )}
    </section>
  )
}
