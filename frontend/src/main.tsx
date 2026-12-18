import React, { FormEvent, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'
type Building = { id: string; name: string; address: string; timezone: string; status: string }
type Asset = { id: string; building_id: string; name: string; asset_type: string; manufacturer?: string; criticality: string }
type Alert = { id: string; asset_id: string; severity: string; status: string; reason: string; created_at: string }
type WorkOrder = { id: string; asset_id: string; title: string; priority: string; status: string; completion_summary?: string }
type User = { id: string; email: string; full_name: string; active: boolean }
type Assignee = { id: string; email: string; full_name: string; building_id?: string }
type Membership = { organization_id: string; organization: string; role: string; building_id?: string }
type View = 'Overview' | 'Buildings' | 'Assets' | 'Monitoring' | 'Alerts' | 'Work Orders' | 'Admin'

function App() {
  const [token, setToken] = useState('')
  const [membership, setMembership] = useState<Membership | null>(null)
  const [view, setView] = useState<View>('Overview')
  const [buildings, setBuildings] = useState<Building[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [orders, setOrders] = useState<WorkOrder[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [assignees, setAssignees] = useState<Assignee[]>([])
  const [stats, setStats] = useState<Record<string, number | string> | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (token) headers.set('Authorization', `Bearer ${token}`)
    if (membership?.organization_id) headers.set('X-Organization-Id', membership.organization_id)
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    const response = await fetch(`${API}${path}`, { ...init, headers })
    const body = response.status === 204 ? null : await response.json().catch(() => null)
    if (!response.ok) throw new Error(body?.detail || `Request failed (${response.status})`)
    return body
  }, [token, membership])

  const refresh = useCallback(async () => {
    if (!token || !membership) return
    setError('')
    try {
      const [b, a, al, wo, d] = await Promise.all([
        api('/buildings'), api('/assets'), api('/alerts'), api('/work-orders'), api('/dashboard'),
      ])
      setBuildings(b); setAssets(a); setAlerts(al); setOrders(wo); setStats(d)
      if (['organization_admin', 'building_admin', 'facility_manager'].includes(membership.role)) {
        setAssignees(await api('/work-orders/assignees').catch(() => []))
      }
      if (membership.role === 'organization_admin' || membership.role === 'building_admin') {
        const u = await api('/admin/users').catch(() => [])
        setUsers(u)
      }
    } catch (e) { setError((e as Error).message) }
  }, [token, membership, api])

  useEffect(() => { void refresh() }, [refresh])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    try {
      const response = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.get('email'), password: form.get('password') }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not sign in')
      const meResponse = await fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${data.access_token}` } })
      const me = await meResponse.json()
      if (!meResponse.ok) throw new Error(me.detail || 'Could not load account')
      setToken(data.access_token); setMembership(me.memberships[0]); setMessage('Signed in successfully')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function submit(event: FormEvent<HTMLFormElement>, path: string, success: string, method = 'POST', convert?: (data: Record<string, FormDataEntryValue>) => unknown) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const raw = Object.fromEntries(form.entries())
    try {
      await api(path, { method, body: JSON.stringify(convert ? convert(raw) : raw) })
      setMessage(success); formElement.reset(); await refresh()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function action(path: string, body: unknown, success: string) {
    setError(''); setMessage('')
    try { await api(path, { method: 'PATCH', body: JSON.stringify(body) }); setMessage(success); await refresh() }
    catch (e) { setError((e as Error).message) }
  }

  if (!token) return <main className="login-shell"><div className="login-card"><div className="brand"><span className="brand-mark">R</span><span>RICOZ <small>MAINTENANCE INTELLIGENCE</small></span></div><p className="eyebrow">OPERATIONAL WORKSPACE</p><h1>Sign in to your portfolio</h1><p className="muted">Use the administrator account provisioned for this environment.</p><form onSubmit={login} className="stack"><label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label><button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form>{error && <p className="notice error">{error}</p>}<p className="login-foot">Monitoring and maintenance coordination · Read-only equipment posture</p></div></main>

  const canWrite = ['platform_super_admin', 'organization_admin', 'building_admin', 'facility_manager'].includes(membership?.role || '')
  const nav: View[] = ['Overview', 'Buildings', 'Assets', 'Monitoring', 'Alerts', 'Work Orders', 'Admin']
  return <div className="app-shell"><aside className="sidebar"><div className="brand"><span className="brand-mark">R</span><span>RICOZ<small>FACILITY SYSTEMS</small></span></div><div className="tenant"><span className="eyebrow">ORGANIZATION</span><b>{membership?.organization}</b><span className="role">{membership?.role.replaceAll('_', ' ')}</span></div><nav>{nav.filter(item => item !== 'Admin' || ['organization_admin', 'building_admin'].includes(membership?.role || '')).map(item => <button key={item} className={item === view ? 'nav-item active' : 'nav-item'} onClick={() => setView(item)}><span>{icon(item)}</span>{item}{item === 'Alerts' && alerts.filter(a => a.status === 'new').length > 0 && <i>{alerts.filter(a => a.status === 'new').length}</i>}</button>)}</nav><div className="sidebar-bottom"><span className="online-dot"/> API connected <button className="signout" onClick={() => { setToken(''); setMembership(null) }}>Sign out</button></div></aside>
    <main className="main"><header className="topbar"><div><span className="eyebrow">{membership?.organization} / OPERATIONS</span><h1>{view}</h1></div><div className="user-chip"><span className="avatar">{membership?.role.slice(0, 1).toUpperCase()}</span><span>{membership?.role.replaceAll('_', ' ')}</span></div></header>
      {error && <div className="notice error">{error}<button onClick={() => setError('')}>Dismiss</button></div>}{message && <div className="notice success">{message}<button onClick={() => setMessage('')}>Dismiss</button></div>}
      {view === 'Overview' && <section className="content"><div className="intro"><div><p className="eyebrow">PORTFOLIO SNAPSHOT</p><h2>Maintenance at a glance</h2><p>Live counts from your organization data. Equipment health is not inferred from missing alerts.</p></div><button className="secondary" onClick={() => void refresh()}>↻ Refresh</button></div><div className="stat-grid">{[['Buildings', stats?.building_count ?? '—', 'Registered sites'], ['Assets', stats?.asset_count ?? '—', 'Active equipment'], ['Active alerts', stats?.active_alert_count ?? '—', 'Needs review'], ['Open work orders', stats?.open_work_order_count ?? '—', 'Maintenance tasks']].map(([label, value, hint]) => <article className="stat-card" key={label}><span>{label}</span><strong>{value}</strong><small>{hint}</small></article>)}</div><div className="split-grid"><article className="panel"><div className="panel-head"><div><p className="eyebrow">ATTENTION QUEUE</p><h3>Recent alerts</h3></div><button className="text-button" onClick={() => setView('Alerts')}>View all →</button></div>{alerts.slice(0, 4).length ? alerts.slice(0, 4).map(a => <div className="list-row" key={a.id}><span className={`severity ${a.severity}`}/><div className="list-main"><b>{assetName(a.asset_id, assets)}</b><small>{a.reason}</small></div><span className="pill">{a.status}</span></div>) : <Empty title="No alerts yet" body="Rule matches will appear here when telemetry is received."/>}</article><article className="panel"><div className="panel-head"><div><p className="eyebrow">WORKFLOW</p><h3>Work orders</h3></div><button className="text-button" onClick={() => setView('Work Orders')}>View all →</button></div>{orders.slice(0, 4).length ? orders.slice(0, 4).map(w => <div className="list-row" key={w.id}><span className="task-icon">↗</span><div className="list-main"><b>{w.title}</b><small>{assetName(w.asset_id, assets)} · {w.priority}</small></div><span className="pill">{w.status}</span></div>) : <Empty title="No work orders" body="Create one from an alert or the work order page."/>}</article></div><p className="data-note">Data status: live database records · freshness reflects the latest received telemetry per asset.</p></section>}
      {view === 'Buildings' && <section className="content"><div className="intro"><div><p className="eyebrow">SITES</p><h2>Buildings</h2><p>Organization-scoped building registry. Archiving preserves associated maintenance history.</p></div></div>{['organization_admin'].includes(membership?.role || '') && <form className="form-panel inline-form" onSubmit={e => submit(e, '/buildings', 'Building created')}><h3>Add building</h3><div className="form-grid"><label>Building name<input name="name" required maxLength={160}/></label><label>Address<input name="address" required maxLength={500}/></label><label>Timezone<input name="timezone" placeholder="Asia/Kolkata" required/></label><label>Type<input name="building_type" placeholder="Office / campus"/></label></div><button disabled={busy}>Create building</button></form>}<div className="table-wrap"><table><thead><tr><th>Building</th><th>Address</th><th>Timezone</th><th>Assets</th><th>Status</th></tr></thead><tbody>{buildings.map(b => <tr key={b.id}><td><b>{b.name}</b><small className="sub-cell">{b.id.slice(0, 8)}</small></td><td>{b.address}</td><td>{b.timezone}</td><td>{assets.filter(a => a.building_id === b.id).length}</td><td><span className="pill">{b.status}</span></td></tr>)}</tbody></table>{!buildings.length && <Empty title="No buildings registered" body="Create a building to start organizing assets."/>}</div></section>}
      {view === 'Assets' && <section className="content"><div className="intro"><div><p className="eyebrow">EQUIPMENT REGISTER</p><h2>Assets</h2><p>Track HVAC and elevator equipment. Monitoring is read-only; status is not a safety certification.</p></div></div>{canWrite && <form className="form-panel" onSubmit={e => submit(e, '/assets', 'Asset registered', 'POST', d => ({...d, criticality: d.criticality || 'medium'}))}><h3>Register asset</h3><div className="form-grid"><label>Asset name<input name="name" required maxLength={160}/></label><label>Building<select name="building_id" required><option value="">Select a building</option>{buildings.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Equipment type<select name="asset_type"><option value="hvac">HVAC</option><option value="elevator">Elevator</option></select></label><label>Criticality<select name="criticality"><option value="medium">Medium</option><option value="low">Low</option><option value="high">High</option><option value="critical">Critical</option></select></label><label>Manufacturer<input name="manufacturer" maxLength={120}/></label><label>Model<input name="model" maxLength={120}/></label><label>Serial number<input name="serial_number" maxLength={120}/></label><label>Floor / zone<input name="zone" maxLength={120}/></label></div><button disabled={busy}>Save asset</button></form>}<div className="table-wrap"><table><thead><tr><th>Asset</th><th>Type</th><th>Building</th><th>Manufacturer</th><th>Criticality</th></tr></thead><tbody>{assets.map(a => <tr key={a.id}><td><b>{a.name}</b><small className="sub-cell">{a.id.slice(0, 8)}</small></td><td><span className="pill">{a.asset_type}</span></td><td>{buildings.find(b => b.id === a.building_id)?.name || '—'}</td><td>{a.manufacturer || '—'}</td><td>{a.criticality}</td></tr>)}</tbody></table>{!assets.length && <Empty title="No assets registered" body="Add an HVAC or elevator asset to begin monitoring."/>}</div></section>}
      {view === 'Monitoring' && <section className="content"><div className="intro"><div><p className="eyebrow">SIMULATED TELEMETRY</p><h2>Monitoring & rules</h2><p>Use sample readings to exercise ingestion and deterministic alerting. This does not connect to physical equipment.</p></div><span className="pill demo">SIMULATOR</span></div>{canWrite && <div className="split-grid"><form className="form-panel" onSubmit={e => submit(e, '/rules', 'Rule created', 'POST', d => ({...d, threshold: Number(d.threshold)}))}><h3>Configure threshold rule</h3><div className="stack"><label>Rule name<input name="name" required/></label><label>Metric key<input name="metric" placeholder="supply_temp" required/></label><div className="form-grid"><label>Operator<select name="operator"><option>&gt;</option><option>&gt;=</option><option>&lt;</option><option>&lt;=</option></select></label><label>Threshold<input name="threshold" type="number" step="any" required/></label></div><label>Severity<select name="severity"><option>medium</option><option>low</option><option>high</option><option>critical</option></select></label><button disabled={busy}>Save rule</button></div></form><form className="form-panel" onSubmit={e => submit(e, '/telemetry/ingest', 'Reading ingested and rules evaluated', 'POST', d => ({...d, value: Number(d.value), observed_at: new Date().toISOString()}))}><h3>Submit a simulated reading</h3><div className="stack"><label>Asset<select name="asset_id" required><option value="">Select an asset</option>{assets.map(a => <option key={a.id} value={a.id}>{a.name} · {a.asset_type}</option>)}</select></label><label>Metric<input name="metric" placeholder="supply_temp" required/></label><div className="form-grid"><label>Value<input name="value" type="number" step="any" required/></label><label>Unit<input name="unit" placeholder="°C" required/></label></div><button disabled={busy}>Ingest reading</button></div></form></div>}<article className="panel"><div className="panel-head"><div><p className="eyebrow">LATEST RECORDS</p><h3>Alerts generated from rules</h3></div></div>{alerts.slice(0, 8).map(a => <div className="list-row" key={a.id}><span className={`severity ${a.severity}`}/><div className="list-main"><b>{assetName(a.asset_id, assets)} · {a.severity}</b><small>{a.reason}</small></div><span className="pill">{a.status}</span></div>)}{!alerts.length && <Empty title="No rule matches" body="Create a rule, then submit a reading beyond its threshold."/>}</article></section>}
      {view === 'Alerts' && <section className="content"><div className="intro"><div><p className="eyebrow">ALERT LIFECYCLE</p><h2>Alerts</h2><p>Acknowledging marks an alert as seen; it does not indicate the equipment is fixed.</p></div></div><div className="panel">{alerts.map(a => <div className="alert-card" key={a.id}><div className="alert-title"><span className={`severity ${a.severity}`}/><div className="list-main"><b>{assetName(a.asset_id, assets)}</b><small>{a.reason}</small></div><span className={`pill ${a.severity}`}>{a.severity} · {a.status}</span></div><div className="alert-actions">{a.status === 'new' && <button className="secondary" onClick={() => action(`/alerts/${a.id}`, {status: 'acknowledged'}, 'Alert acknowledged')}>Acknowledge</button>}<button className="secondary" onClick={() => { const title = `Investigate ${assetName(a.asset_id, assets)}`; void api('/work-orders', {method:'POST', body:JSON.stringify({asset_id:a.asset_id, alert_id:a.id, title, priority:a.severity === 'critical' ? 'critical' : 'high'})}).then(() => { setMessage('Work order created from alert'); void refresh() }).catch(e => setError(e.message)) }}>Create work order</button>{a.status !== 'resolved' && <button className="text-button" onClick={() => action(`/alerts/${a.id}`, {status: 'resolved'}, 'Alert resolved')}>Resolve</button>}</div></div>)}{!alerts.length && <Empty title="No alerts" body="Alerts appear when valid telemetry meets an enabled rule."/>}</div></section>}
      {view === 'Work Orders' && <section className="content"><div className="intro"><div><p className="eyebrow">MAINTENANCE COORDINATION</p><h2>Work orders</h2><p>Record assignments and completion findings. Work-order closure remains separate from alert resolution.</p></div></div><form className="form-panel" onSubmit={e => submit(e, '/work-orders', 'Work order created')}><h3>Create work order</h3><div className="form-grid"><label>Title<input name="title" required maxLength={200}/></label><label>Asset<select name="asset_id" required><option value="">Select asset</option>{assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Priority<select name="priority"><option>normal</option><option>low</option><option>high</option><option>critical</option></select></label><label>Description<input name="description" maxLength={5000}/></label></div><button disabled={busy}>Create work order</button></form><div className="panel">{orders.map(w => <div className="order-card" key={w.id}><div className="list-main"><b>{w.title}</b><small>{assetName(w.asset_id, assets)} · {w.priority}{w.completion_summary ? ` · ${w.completion_summary}` : ''}</small></div><span className="pill">{w.status}</span><select aria-label={`Update ${w.title}`} value={w.status} onChange={e => {const status = e.target.value; const completion_summary = status === 'completed' || status === 'verified' ? (w.completion_summary || prompt('Enter the completion summary') || '') : w.completion_summary; void action(`/work-orders/${w.id}`, {status, completion_summary}, 'Work order updated')}}>{['open','assigned','accepted','in_progress','on_hold','completed','verified','cancelled'].map(s => <option key={s}>{s}</option>)}</select></div>)}{!orders.length && <Empty title="No work orders" body="Create a task or link one to an active alert."/>}</div></section>}
      {view === 'Admin' && <section className="content"><div className="intro"><div><p className="eyebrow">ACCESS FOUNDATION</p><h2>Organization users</h2><p>Provision scoped accounts. Invitation email delivery is not configured in this MVP.</p></div></div><form className="form-panel" onSubmit={e => submit(e, '/admin/users', 'User added to the organization')}><h3>Add user</h3><div className="form-grid"><label>Full name<input name="full_name" required maxLength={160}/></label><label>Email<input name="email" type="email" required/></label><label>Temporary password<input name="password" type="password" minLength={12} required/></label><label>Role<select name="role"><option value="facility_manager">Facility manager</option><option value="building_admin">Building admin</option><option value="technician">Technician</option><option value="read_only_owner">Read-only owner</option></select></label><label>Building scope<select name="building_id" required><option value="">Select building</option>{buildings.map(b => <option value={b.id} key={b.id}>{b.name}</option>)}</select></label></div><button disabled={busy}>Create user</button></form><div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Access</th></tr></thead><tbody>{users.map(u => <tr key={u.id}><td>{u.full_name}</td><td>{u.email}</td><td>{u.active ? 'Active' : 'Inactive'}</td></tr>)}</tbody></table></div></section>}
    </main></div>
}

function assetName(id: string, assets: Asset[]) { return assets.find(a => a.id === id)?.name || 'Unknown asset' }
function Empty({title, body}: {title: string; body: string}) { return <div className="empty"><span>◌</span><b>{title}</b><small>{body}</small></div> }
function icon(view: View) { return ({Overview:'◫',Buildings:'▦',Assets:'◇',Monitoring:'⌁',Alerts:'◉','Work Orders':'✓',Admin:'⚙'} as Record<View,string>)[view] }

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>)
