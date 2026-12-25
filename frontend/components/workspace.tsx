"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:4000/api/v1";
type Role = "platform_super_admin" | "organization_admin" | "building_admin" | "facility_manager" | "technician" | "read_only_owner";
type Membership = { id: string; organizationId: string; organizationName: string; role: Role; buildingId?: string };
type User = { id: string; email: string; fullName: string; platformRole?: string };
type Building = { id: string; name: string; address: string; timezone: string; status: string };
type Asset = { id: string; buildingId: string; name: string; assetType: "hvac" | "elevator"; manufacturer?: string; criticality: string; status: string };
type Alert = { id: string; assetId: string; severity: string; status: string; reason: string; createdAt: string };
type WorkOrder = { id: string; assetId: string; title: string; priority: string; status: string; assignedTo?: string; completionSummary?: string };
type Technician = { id: string; fullName: string; email: string };
type OnboardingRequest = { id: string; contactName: string; email: string; organizationName: string; buildingCount?: number; equipmentTypes: Array<"hvac" | "elevator">; message: string; status: "pending" | "approved" | "declined"; createdAt: string };
type Dashboard = { buildingCount: number; assetCount: number; activeAlertCount: number; openWorkOrderCount: number; healthLabel: string; dataSource: string };
type View = "Overview" | "Organizations" | "Buildings" | "Assets" | "Monitoring" | "Alerts" | "Work orders" | "Admin";

async function call<T>(path: string, token: string, organizationId?: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (organizationId) headers.set("X-Organization-Id", organizationId);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API}${path}`, { ...init, headers, cache: "no-store" });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message ?? data?.detail ?? `Request failed (${response.status})`);
  return data as T;
}

export default function Workspace() {
  const [token, setToken] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [view, setView] = useState<View>("Overview");
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [onboardingRequests, setOnboardingRequests] = useState<OnboardingRequest[]>([]);
  const [requestQueueLoading, setRequestQueueLoading] = useState(false);
  const [reviewingRequestId, setReviewingRequestId] = useState("");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const currentMembership = useMemo(() => memberships.find((m) => m.organizationId === organizationId) ?? memberships[0], [memberships, organizationId]);
  const role = currentMembership?.role;
  const canOperate = ["organization_admin", "building_admin", "facility_manager"].includes(role ?? "");
  const canAdmin = ["platform_super_admin", "organization_admin", "building_admin"].includes(role ?? "") || user?.platformRole === "platform_super_admin";

  const load = useCallback(async (authToken = token, orgId = organizationId) => {
    if (!authToken || !orgId) return;
    setError("");
    try {
      const [b, a, al, wo, stats] = await Promise.all([
        call<Building[]>("/buildings", authToken, orgId),
        call<Asset[]>("/assets", authToken, orgId),
        call<Alert[]>("/alerts", authToken, orgId),
        call<WorkOrder[]>("/work-orders", authToken, orgId),
        call<Dashboard>("/dashboard", authToken, orgId),
      ]);
      setBuildings(b); setAssets(a); setAlerts(al); setOrders(wo); setDashboard(stats);
      if (canAdmin) setTechnicians(await call<Technician[]>("/work-orders/assignees", authToken, orgId).catch(() => []));
    } catch (e) { setError((e as Error).message); }
  }, [token, organizationId, canAdmin]);

  useEffect(() => {
    if (!token || !organizationId) return;
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [token, organizationId, load]);

  useEffect(() => {
    if (!token || user?.platformRole !== "platform_super_admin") return;
    let active = true;
    const timer = window.setTimeout(() => {
      setRequestQueueLoading(true);
      void call<OnboardingRequest[]>("/admin/onboarding-requests?status=pending", token)
        .then((requests) => { if (active) setOnboardingRequests(requests); })
        .catch((cause) => { if (active) setError((cause as Error).message); })
        .finally(() => { if (active) setRequestQueueLoading(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, user?.platformRole]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await call<{ accessToken: string }>("/auth/login", "", undefined, { method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) });
      const identity = await call<{ user: User; memberships: Membership[] }>("/auth/me", result.accessToken);
      setToken(result.accessToken); setUser(identity.user); setMemberships(identity.memberships);
      if (identity.memberships[0]) setOrganizationId(identity.memberships[0].organizationId);
      else setView("Organizations");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>, path: string, success: string, method = "POST", transform?: (values: Record<string, FormDataEntryValue>) => unknown) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    const formElement = event.currentTarget;
    const values = Object.fromEntries(new FormData(formElement).entries());
    try {
      const payload = transform ? transform(values) : values;
      const result = await call<Record<string, unknown>>(path, token, organizationId || undefined, { method, body: JSON.stringify(payload) });
      setMessage(success);
      formElement.reset();
      if (path === "/organizations" && result.membership) {
        const next = result.membership as Membership;
        const all = [...memberships, next];
        setMemberships(all); setOrganizationId(next.organizationId); setView("Overview");
      }
      await load(token, organizationId);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function update(path: string, body: unknown, success: string) {
    setError(""); setMessage("");
    try { await call(path, token, organizationId, { method: "PATCH", body: JSON.stringify(body) }); setMessage(success); await load(); }
    catch (e) { setError((e as Error).message); }
  }

  async function reviewOnboardingRequest(id: string, status: "approved" | "declined") {
    setReviewingRequestId(id); setError(""); setMessage("");
    try {
      await call(`/admin/onboarding-requests/${id}`, token, undefined, { method: "PATCH", body: JSON.stringify({ status }) });
      setOnboardingRequests((current) => current.filter((item) => item.id !== id));
      setMessage(`Onboarding request ${status}. Organization access was not created.`);
    } catch (cause) { setError((cause as Error).message); }
    finally { setReviewingRequestId(""); }
  }

  if (!token) return <main className="login-page"><section className="login-card"><Brand /><p className="eyebrow">MAINTENANCE OPERATIONS</p><h1>Welcome to Ricoz</h1><p className="muted">Sign in with your provisioned account.</p><form onSubmit={signIn} className="stack"><label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label><button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></form>{error && <Notice kind="error">{error}</Notice>}<small className="footnote">Monitoring and maintenance coordination. Equipment controls are not available.</small></section></main>;

  if (memberships.length === 0) return <main className="login-page"><div className="platform-onboarding"><section className="login-card"><Brand /><p className="eyebrow">TENANT ONBOARDING</p><h1>Create an organization</h1><p className="muted">Platform administrators can create a tenant and become its organization administrator.</p><form className="stack" onSubmit={(e) => submit(e, "/organizations", "Organization created")}><label>Organization name<input name="name" minLength={2} maxLength={160} required /></label><label>Slug<input name="slug" pattern="[a-z0-9-]+" maxLength={80} required /></label><button disabled={busy}>Create organization</button></form>{error && <Notice kind="error">{error}</Notice>}<button className="link-button" onClick={() => { setToken(""); setUser(null); }}>Sign out</button></section>{user?.platformRole === "platform_super_admin" && <OnboardingQueue requests={onboardingRequests} loading={requestQueueLoading} reviewingId={reviewingRequestId} onReview={reviewOnboardingRequest}/>}</div></main>;

  const nav: View[] = ["Overview", "Organizations", "Buildings", "Assets", "Monitoring", "Alerts", "Work orders", "Admin"];
  return <div className="shell"><aside className="sidebar"><Brand /><div className="tenant-context"><span className="eyebrow">ORGANIZATION</span>{memberships.length > 1 ? <select aria-label="Organization" value={organizationId} onChange={(e) => setOrganizationId(e.target.value)}>{memberships.map((m) => <option key={m.id} value={m.organizationId}>{m.organizationName}</option>)}</select> : <b>{currentMembership?.organizationName}</b>}<small>{role?.replaceAll("_", " ")}</small></div><nav>{nav.filter((item) => item !== "Admin" || canAdmin).map((item) => <button key={item} className={item === view ? "nav-link selected" : "nav-link"} onClick={() => setView(item)}>{item}{item === "Alerts" && alerts.filter((a) => a.status === "new").length > 0 && <i>{alerts.filter((a) => a.status === "new").length}</i>}</button>)}</nav><div className="side-footer"><span className="online" />API workspace<button onClick={() => { setToken(""); setUser(null); setMemberships([]); setOrganizationId(""); }}>Sign out</button></div></aside>
    <main className="main"><header className="topbar"><div><p className="eyebrow">{currentMembership?.organizationName} / OPERATIONS</p><h1>{view}</h1></div><div className="identity"><span className="avatar">{(user?.fullName ?? "R").slice(0, 1).toUpperCase()}</span><span>{user?.fullName}</span><button className="ghost" onClick={() => void load()}>Refresh</button></div></header>
      {error && <Notice kind="error">{error}</Notice>}{message && <Notice kind="success">{message}</Notice>}
      {view === "Overview" && <section className="content"><div className="section-intro"><div><p className="eyebrow">LIVE ORGANIZATION RECORDS</p><h2>Maintenance at a glance</h2><p>Counts come from MongoDB. Equipment health is not inferred from missing alerts.</p></div></div><div className="stats">{[["Buildings", dashboard?.buildingCount], ["Assets", dashboard?.assetCount], ["Active alerts", dashboard?.activeAlertCount], ["Open work orders", dashboard?.openWorkOrderCount]].map(([label, value]) => <article className="stat" key={String(label)}><span>{label}</span><b>{value ?? "—"}</b></article>)}</div><div className="columns"><Panel title="Recent alerts" action={() => setView("Alerts")}>{alerts.slice(0, 5).map((a) => <div className="row" key={a.id}><span className={"dot " + a.severity} /><div><b>{assetName(a.assetId, assets)}</b><small>{a.reason}</small></div><Badge>{a.status}</Badge></div>)}{!alerts.length && <Empty>No alerts yet. Alerts appear after telemetry matches a rule.</Empty>}</Panel><Panel title="Work orders" action={() => setView("Work orders")}>{orders.slice(0, 5).map((w) => <div className="row" key={w.id}><div><b>{w.title}</b><small>{assetName(w.assetId, assets)} · {w.priority}</small></div><Badge>{w.status}</Badge></div>)}{!orders.length && <Empty>No work orders have been created.</Empty>}</Panel></div><p className="footnote">Source: live MongoDB records · Status: {dashboard?.healthLabel ?? "Loading"}.</p></section>}
      {view === "Organizations" && <section className="content"><div className="section-intro"><div><p className="eyebrow">TENANT ACCESS</p><h2>Organizations</h2><p>Your organization memberships and assigned roles.</p></div></div>{memberships.map((m) => <article className="panel organization-row" key={m.id}><div><b>{m.organizationName}</b><small>{m.role.replaceAll("_", " ")}{m.buildingId ? " · Building scoped" : " · Organization scope"}</small></div><button className="secondary" onClick={() => { setOrganizationId(m.organizationId); setView("Overview"); }}>Open</button></article>)}{user?.platformRole === "platform_super_admin" && <form className="form-panel" onSubmit={(e) => submit(e, "/organizations", "Organization created")}><h3>Create organization</h3><div className="form-grid"><label>Name<input name="name" required maxLength={160}/></label><label>Slug<input name="slug" pattern="[a-z0-9-]+" required maxLength={80}/></label></div><button disabled={busy}>Create</button></form>}</section>}
      {view === "Buildings" && <section className="content"><div className="section-intro"><div><p className="eyebrow">SITES</p><h2>Buildings</h2><p>Organization-scoped building registry; archiving preserves history.</p></div></div>{canAdmin && <form className="form-panel" onSubmit={(e) => submit(e, "/buildings", "Building created")}><h3>Add building</h3><div className="form-grid"><label>Name<input name="name" required maxLength={160}/></label><label>Address<input name="address" required maxLength={500}/></label><label>Timezone<input name="timezone" placeholder="Asia/Kolkata" required/></label><label>Type<input name="buildingType" maxLength={80}/></label></div><button disabled={busy}>Create building</button></form>}<div className="panel table-wrap"><table><thead><tr><th>Name</th><th>Address</th><th>Timezone</th><th>Assets</th><th>Status</th></tr></thead><tbody>{buildings.map((b) => <tr key={b.id}><td>{b.name}</td><td>{b.address}</td><td>{b.timezone}</td><td>{assets.filter((a) => a.buildingId === b.id).length}</td><td><Badge>{b.status}</Badge></td></tr>)}</tbody></table>{!buildings.length && <Empty>No buildings registered.</Empty>}</div></section>}
      {view === "Assets" && <section className="content"><div className="section-intro"><div><p className="eyebrow">EQUIPMENT REGISTRY</p><h2>HVAC & elevator assets</h2><p>Read-only equipment monitoring; no safety control or equipment command is available.</p></div></div>{canOperate && <form className="form-panel" onSubmit={(e) => submit(e, "/assets", "Asset registered")}><h3>Register asset</h3><div className="form-grid"><label>Name<input name="name" required maxLength={160}/></label><label>Building<select name="buildingId" required><option value="">Select building</option>{buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Type<select name="assetType"><option value="hvac">HVAC</option><option value="elevator">Elevator</option></select></label><label>Criticality<select name="criticality"><option>medium</option><option>low</option><option>high</option><option>critical</option></select></label><label>Manufacturer<input name="manufacturer" maxLength={120}/></label><label>Model<input name="model" maxLength={120}/></label></div><button disabled={busy}>Save asset</button></form>}<div className="panel table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>Building</th><th>Manufacturer</th><th>Criticality</th></tr></thead><tbody>{assets.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.assetType}</td><td>{buildings.find((b) => b.id === a.buildingId)?.name ?? "—"}</td><td>{a.manufacturer ?? "—"}</td><td>{a.criticality}</td></tr>)}</tbody></table>{!assets.length && <Empty>No assets registered.</Empty>}</div></section>}
      {view === "Monitoring" && <section className="content"><div className="section-intro"><div><p className="eyebrow">SIMULATOR</p><h2>Telemetry & rules</h2><p>Simulator submissions persist as readings; they are not physical sensor data.</p></div><Badge>DEMO INPUT</Badge></div>{canOperate && <div className="columns"><form className="form-panel" onSubmit={(e) => submit(e, "/rules", "Threshold rule saved", "POST", (v) => ({name:v.name,metric:v.metric,operator:v.operator,threshold:Number(v.threshold),severity:v.severity}))}><h3>Deterministic threshold</h3><div className="stack"><label>Rule name<input name="name" required/></label><label>Metric key<input name="metric" placeholder="supply_temp" required/></label><div className="form-grid"><label>Operator<select name="operator"><option value="&gt;">&gt;</option><option value="&gt;=">&gt;=</option><option value="&lt;">&lt;</option><option value="&lt;=">&lt;=</option></select></label><label>Threshold<input name="threshold" type="number" step="any" required/></label></div><label>Severity<select name="severity"><option>medium</option><option>high</option><option>critical</option></select></label></div><button disabled={busy}>Save rule</button></form><form className="form-panel" onSubmit={(e) => submit(e, "/telemetry/ingest", "Reading stored; rules evaluated", "POST", (v) => ({eventId:crypto.randomUUID(),assetId:v.assetId,metric:v.metric,value:Number(v.value),unit:v.unit,observedAt:new Date().toISOString(),source:"simulator"}))}><h3>Submit simulated reading</h3><div className="stack"><label>Asset<select name="assetId" required><option value="">Select asset</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Metric<input name="metric" placeholder="supply_temp" required/></label><div className="form-grid"><label>Value<input name="value" type="number" step="any" required/></label><label>Unit<input name="unit" placeholder="°C" required/></label></div></div><button disabled={busy}>Ingest</button></form></div>}<Panel title="Recent readings that raised alerts">{alerts.slice(0, 10).map((a) => <div className="row" key={a.id}><span className={"dot " + a.severity}/><div><b>{assetName(a.assetId, assets)}</b><small>{a.reason}</small></div><Badge>{a.status}</Badge></div>)}{!alerts.length && <Empty>Configure a rule and submit a reading above its threshold.</Empty>}</Panel></section>}
      {view === "Alerts" && <section className="content"><div className="section-intro"><div><p className="eyebrow">ALERT LIFECYCLE</p><h2>Alerts</h2><p>Acknowledgement means seen, not repaired.</p></div></div><Panel title="Active and historical alerts">{alerts.map((a) => <article className="alert-card" key={a.id}><div className="row"><span className={"dot " + a.severity}/><div><b>{assetName(a.assetId, assets)}</b><small>{a.reason}</small></div><Badge>{a.severity} · {a.status}</Badge></div>{canOperate && <div className="actions">{a.status === "new" && <button className="secondary" onClick={() => void update("/alerts/" + a.id, {status:"acknowledged"}, "Alert acknowledged")}>Acknowledge</button>}{!["resolved","dismissed"].includes(a.status) && <button className="secondary" onClick={() => void update("/alerts/" + a.id, {status:"resolved"}, "Alert resolved")}>Resolve</button>}<button className="secondary" onClick={() => {const title = "Inspect " + assetName(a.assetId, assets); void call("/work-orders", token, organizationId, {method:"POST",body:JSON.stringify({assetId:a.assetId,alertId:a.id,title,priority:a.severity})}).then(() => load()).catch((e) => setError(e.message));}}>Create work order</button></div>}</article>)}{!alerts.length && <Empty>No alerts.</Empty>}</Panel></section>}
      {view === "Work orders" && <section className="content"><div className="section-intro"><div><p className="eyebrow">MAINTENANCE COORDINATION</p><h2>Work orders</h2><p>Completion is separate from alert resolution.</p></div></div>{canOperate && <form className="form-panel" onSubmit={(e) => submit(e, "/work-orders", "Work order created", "POST", (v) => ({assetId:v.assetId,title:v.title,description:v.description,priority:v.priority}))}><h3>Create work order</h3><div className="form-grid"><label>Title<input name="title" required maxLength={200}/></label><label>Asset<select name="assetId" required><option value="">Select asset</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Priority<select name="priority"><option>normal</option><option>high</option><option>critical</option></select></label><label>Description<input name="description" maxLength={5000}/></label></div><button disabled={busy}>Create task</button></form>}<Panel title="Work queue">{orders.map((w) => <div className="row order-row" key={w.id}><div><b>{w.title}</b><small>{assetName(w.assetId, assets)} · {w.priority}{w.assignedTo ? " · assigned" : ""}</small></div><Badge>{w.status}</Badge>{canOperate && <select aria-label={"Change status for " + w.title} value={w.status} onChange={(e) => {const next = e.target.value;const completionSummary = next === "completed" ? (prompt("Completion summary") ?? "") : w.completionSummary;void update("/work-orders/" + w.id,{status:next,completionSummary},"Work order updated");}}>{["open","assigned","in_progress","on_hold","completed","verified","cancelled"].map((s) => <option key={s}>{s}</option>)}</select>}</div>)}{!orders.length && <Empty>No work orders.</Empty>}</Panel></section>}
      {view === "Admin" && <section className="content"><div className="section-intro"><div><p className="eyebrow">ACCESS MANAGEMENT</p><h2>Organization users</h2><p>Provision users with explicit building scope; email invitation delivery is not configured.</p></div></div>{canAdmin && <form className="form-panel" onSubmit={(e) => submit(e, "/admin/users", "User provisioned", "POST", (v) => ({email:v.email,fullName:v.fullName,password:v.password,role:v.role,buildingId:v.buildingId || undefined}))}><h3>Add user</h3><div className="form-grid"><label>Name<input name="fullName" required/></label><label>Email<input name="email" type="email" required/></label><label>Temporary password<input name="password" type="password" minLength={12} required/></label><label>Role<select name="role"><option value="facility_manager">Facility manager</option><option value="building_admin">Building admin</option><option value="technician">Technician</option><option value="read_only_owner">Read-only owner</option></select></label><label>Building scope<select name="buildingId" required><option value="">Select building</option>{buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div><button disabled={busy}>Create user</button></form>}<Panel title="Active technicians">{technicians.map((t) => <div className="row" key={t.id}><div><b>{t.fullName}</b><small>{t.email}</small></div></div>)}{!technicians.length && <Empty>No scoped technicians.</Empty>}</Panel>{user?.platformRole === "platform_super_admin" && <OnboardingQueue requests={onboardingRequests} loading={requestQueueLoading} reviewingId={reviewingRequestId} onReview={reviewOnboardingRequest}/>}</section>}
    </main></div>;
}

function assetName(id: string, assets: Asset[]) { return assets.find((a) => a.id === id)?.name ?? "Unknown asset"; }
function Brand() { return <div className="brand"><span className="brand-mark">R</span><b>RICOZ<small>MAINTENANCE INTELLIGENCE</small></b></div>; }
function OnboardingQueue({ requests, loading, reviewingId, onReview }: { requests: OnboardingRequest[]; loading: boolean; reviewingId: string; onReview: (id: string, status: "approved" | "declined") => void }) {
  return <section className="form-panel platform-request-queue"><div className="section-intro"><div><p className="eyebrow">PLATFORM ADMINISTRATION</p><h2>Customer onboarding requests</h2><p>Review the request, then coordinate tenant setup separately.</p></div><Badge>{requests.length} pending</Badge></div>{loading ? <Empty>Loading requests…</Empty> : requests.length ? requests.map((item) => <article className="platform-request" key={item.id}><div className="platform-request-copy"><b>{item.organizationName}</b><small>{item.contactName} · {item.email}</small><small>{item.buildingCount ? `${item.buildingCount} buildings · ` : ""}{item.equipmentTypes.join(" + ")}</small>{item.message && <p>{item.message}</p>}</div><div className="actions"><button className="secondary" disabled={reviewingId === item.id} onClick={() => onReview(item.id, "approved")}>Approve request</button><button className="secondary" disabled={reviewingId === item.id} onClick={() => onReview(item.id, "declined")}>Decline</button></div></article>) : <Empty>No pending onboarding requests.</Empty>}</section>;
}
function Notice({kind,children}:{kind:"error"|"success";children:React.ReactNode}) { return <p className={"notice " + kind} role={kind === "error" ? "alert" : "status"}>{children}</p>; }
function Badge({children}:{children:React.ReactNode}) { return <span className="badge">{children}</span>; }
function Empty({children}:{children:React.ReactNode}) { return <p className="empty">{children}</p>; }
function Panel({title,action,children}:{title:string;action?:()=>void;children:React.ReactNode}) { return <section className="panel"><header className="panel-head"><h3>{title}</h3>{action && <button className="link-button" onClick={action}>View all →</button>}</header>{children}</section>; }
