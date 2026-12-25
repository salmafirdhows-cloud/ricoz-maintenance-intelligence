"use client";

import Link from "next/link";
import { FormEvent, type ReactNode, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:4000/api/v1";

const benefits = [
  { icon: "signal", title: "Catch service signals earlier", text: "Use clear, configurable rules to surface readings that need attention before they become a larger maintenance issue." },
  { icon: "monitor", title: "See equipment in context", text: "Bring HVAC and elevator assets, building details, and incoming telemetry into one operational view." },
  { icon: "alert", title: "Turn readings into action", text: "Keep explainable alerts with the observed value, threshold, and equipment that triggered them." },
  { icon: "work", title: "Coordinate the next step", text: "Create and track work orders from maintenance signals, with ownership and completion notes." },
  { icon: "visibility", title: "Improve portfolio visibility", text: "Give facilities teams a consistent view of sites, assets, open alerts, and work in progress." },
];

const onboardingSteps = [
  { number: "01", title: "Share organization details", text: "Send a short onboarding request so the Ricoz team can prepare your workspace." },
  { number: "02", title: "Confirm your organization", text: "A platform administrator reviews the request and coordinates secure account access." },
  { number: "03", title: "Register buildings and assets", text: "Your organization team adds buildings, then records the HVAC and elevator equipment at each site." },
  { number: "04", title: "Set up monitoring", text: "Choose metrics and deterministic thresholds. Start with clearly labelled simulated readings if hardware data is not connected." },
  { number: "05", title: "Work from the dashboard", text: "Review alerts, coordinate work orders, and follow maintenance activity across your portfolio." },
];

type IconName = (typeof benefits)[number]["icon"];

function Mark() {
  return <span className="ricoz-mark" aria-hidden="true"><span /><span /><span /></span>;
}

function Icon({ name }: { name: IconName }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const paths: Record<IconName, ReactNode> = {
    signal: <><path d="M4 17.5a11 11 0 0 1 16 0"/><path d="M7.5 14a6.3 6.3 0 0 1 9 0"/><path d="M11 10.5a1.5 1.5 0 0 1 2 0"/><path d="M12 20v.01"/></>,
    monitor: <><rect x="3.5" y="4" width="17" height="13" rx="2"/><path d="M8 21h8M12 17v4M7 12l3-3 2 2 4-4"/></>,
    alert: <><path d="M12 3 2.8 19h18.4L12 3Z"/><path d="M12 9v4M12 16h.01"/></>,
    work: <><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/></>,
    visibility: <><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" {...common}>{paths[name]}</svg>;
}

export default function LandingPage() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState("");

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const form = event.currentTarget;
    setSubmitting(true);
    setError("");
    const data = new FormData(event.currentTarget);
    const buildingCountValue = String(data.get("buildingCount") ?? "").trim();
    const payload = {
      contactName: String(data.get("contactName") ?? "").trim(),
      email: String(data.get("email") ?? "").trim(),
      organizationName: String(data.get("organizationName") ?? "").trim(),
      ...(buildingCountValue ? { buildingCount: Number(buildingCountValue) } : {}),
      equipmentTypes: data.getAll("equipmentTypes").map(String),
      message: String(data.get("message") ?? "").trim(),
    };

    try {
      const response = await fetch(`${API}/onboarding-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => null) as { id?: string; message?: string; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(result?.message ?? result?.error?.message ?? "Your request could not be submitted. Please try again.");
      if (!result?.id) throw new Error("The server did not confirm the request. Please contact the Ricoz team.");
      setRequestId(result.id);
      form.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your request could not be submitted. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return <div className="landing-page">
    <header className="landing-nav">
      <a className="landing-brand" href="#top" aria-label="Ricoz home"><Mark /><span>RICOZ<small>BUILDING OPERATIONS</small></span></a>
      <nav aria-label="Main navigation" className="landing-links">
        <a href="#platform">Platform</a>
        <a href="#how-it-works">How it works</a>
        <a href="#trust">Our approach</a>
      </nav>
      <div className="landing-nav-actions"><Link className="landing-login" href="/login">Log in</Link><a className="button button-small" href="#onboarding">Get started <span aria-hidden="true">↗</span></a></div>
    </header>

    <main id="top">
      <section className="landing-hero">
        <div className="hero-copy">
          <p className="landing-eyebrow"><span /> MAINTENANCE, WITH MORE CLARITY</p>
          <h1>Welcome to <span>Ricoz</span></h1>
          <p className="hero-tagline">Predictive maintenance for HVAC and elevator systems.</p>
          <p className="hero-description">Bring building equipment, monitoring signals, alerts, and maintenance work into one clear workspace. Help your team see what needs attention and coordinate the next step.</p>
          <div className="hero-actions"><a className="button" href="#onboarding">Get started <span aria-hidden="true">↗</span></a><a className="button button-outline" href="#platform">Explore platform <span aria-hidden="true">↓</span></a></div>
          <div className="hero-note"><span className="note-icon">✓</span><span>Read-only equipment monitoring<br/><small>No elevator or equipment controls</small></span></div>
        </div>
        <div className="hero-visual" aria-label="Monitoring workflow from building equipment to maintenance action">
          <div className="visual-grid" />
          <div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" />
          <div className="visual-label visual-label-top"><span className="visual-pulse" /> SIGNALS IN CONTEXT</div>
          <div className="system-node node-hvac"><span className="node-symbol">HV</span><div><b>HVAC systems</b><small>Equipment telemetry</small></div><span className="node-line" /></div>
          <div className="system-node node-lift"><span className="node-symbol node-symbol-teal">EL</span><div><b>Elevator systems</b><small>Read-only monitoring</small></div><span className="node-line" /></div>
          <div className="insight-node"><div className="insight-mark"><Mark /></div><span>RICOZ</span><strong>Signals to<br/>maintenance action</strong><small>Observe · understand · coordinate</small></div>
          <div className="visual-caption"><span className="caption-bar" /> One view for the work behind every building.</div>
        </div>
      </section>

      <section className="landing-proof" aria-label="Ricoz operating principles"><span>BUILT FOR FACILITIES TEAMS</span><i /> <span>HVAC + ELEVATOR ASSETS</span><i /> <span>EXPLAINABLE ALERTS</span><i /> <span>COORDINATED WORK</span></section>

      <section id="platform" className="landing-section platform-section">
        <div className="section-heading"><div><p className="landing-eyebrow">A CLEARER OPERATIONS PICTURE</p><h2>From equipment signals<br/>to a plan your team can act on.</h2></div><p>Ricoz connects the maintenance workflow around your buildings, so teams can move from a reading that matters to the work that follows.</p></div>
        <div className="benefit-grid">{benefits.map((benefit, index) => <article className={`benefit-card ${index === 0 ? "benefit-featured" : ""}`} key={benefit.title}><div className="benefit-icon"><Icon name={benefit.icon}/></div><span className="card-index">0{index + 1}</span><h3>{benefit.title}</h3><p>{benefit.text}</p></article>)}</div>
      </section>

      <section id="trust" className="trust-section">
        <div className="trust-copy"><p className="landing-eyebrow">A PRACTICAL OPERATING LAYER</p><h2>Know what changed.<br/>Know what happens next.</h2><p>Ricoz gives maintenance teams a shared place to understand equipment signals and organize follow-up. Every alert carries context. Every work order has a status. Every portfolio view is based on records in your workspace.</p><div className="trust-points"><div><span>01</span><p><b>Make signals understandable</b><small>See the metric, threshold, asset, and reason behind an alert.</small></p></div><div><span>02</span><p><b>Keep people in the loop</b><small>Coordinate work with clear ownership and completion notes.</small></p></div></div></div>
        <div className="workflow-panel"><div className="workflow-top"><span>THE RICOZ WORKFLOW</span><span className="workflow-status"><i/> CONNECTED THINKING</span></div><div className="workflow-step"><div className="workflow-icon">01</div><div><small>OBSERVE</small><b>Equipment & readings</b><p>HVAC and elevator assets</p></div><span className="workflow-chevron">→</span></div><div className="workflow-connector"/><div className="workflow-step"><div className="workflow-icon icon-teal">02</div><div><small>UNDERSTAND</small><b>Rules & alerts</b><p>Evidence your team can review</p></div><span className="workflow-chevron">→</span></div><div className="workflow-connector"/><div className="workflow-step"><div className="workflow-icon icon-light">03</div><div><small>COORDINATE</small><b>Maintenance work</b><p>Assignments, status, completion</p></div><span className="workflow-chevron">✓</span></div><div className="workflow-foot"><span>BUILT AROUND YOUR OPERATIONS</span><span>RICOZ / 01</span></div></div>
      </section>

      <section id="how-it-works" className="landing-section steps-section">
        <div className="section-heading steps-heading"><div><p className="landing-eyebrow">GETTING STARTED</p><h2>A straightforward path<br/>to your first maintenance view.</h2></div><p>Access is set up with the Ricoz team. Your organization administrator can then build the workspace around your sites and equipment.</p></div>
        <div className="steps-list">{onboardingSteps.map((step) => <article className="onboarding-step" key={step.number}><span>{step.number}</span><h3>{step.title}</h3><p>{step.text}</p></article>)}</div>
      </section>

      <section id="onboarding" className="request-section">
        <div className="request-copy"><p className="landing-eyebrow">START A CONVERSATION</p><h2>Let’s set up a workspace<br/>for your buildings.</h2><p>Tell us a little about your organization and equipment. A Ricoz platform administrator will review the request and coordinate next steps.</p><div className="request-assurance"><span>↗</span><p><b>Your request does not create an account.</b><small>Organization access is provisioned by an authorized Ricoz platform administrator.</small></p></div><div className="request-signin">Already have access? <Link href="/login">Log in to Ricoz <span aria-hidden="true">→</span></Link></div></div>
        <div className="request-card">
          {requestId ? <div className="request-success" role="status"><div className="success-mark">✓</div><p className="landing-eyebrow">REQUEST RECEIVED</p><h3>Your onboarding request is in the queue.</h3><p>The Ricoz team will review your details and coordinate account setup. Nothing has been provisioned automatically.</p><small>Request reference <code>{requestId}</code></small><button className="button button-outline" type="button" onClick={() => setRequestId("")}>Send another request</button></div> : <><div className="request-card-head"><div><p className="landing-eyebrow">CUSTOMER ONBOARDING</p><h3>Tell us about your organization</h3></div><span className="secure-label"><span>✓</span> PRIVATE REQUEST</span></div>
            <form className="request-form" onSubmit={submitRequest}>
              <div className="request-field-grid"><label>Your name<input name="contactName" autoComplete="name" minLength={2} maxLength={160} placeholder="Full name" required/></label><label>Work email<input name="email" autoComplete="email" type="email" maxLength={320} placeholder="you@company.com" required/></label></div>
              <label>Organization name<input name="organizationName" autoComplete="organization" minLength={2} maxLength={160} placeholder="Company or organization" required/></label>
              <div className="request-field-grid"><label>Buildings to onboard <span className="field-optional">Optional</span><input name="buildingCount" type="number" inputMode="numeric" min={1} max={10000} placeholder="e.g. 8"/></label><fieldset><legend>Equipment types</legend><label className="check-option"><input type="checkbox" name="equipmentTypes" value="hvac"/> HVAC</label><label className="check-option"><input type="checkbox" name="equipmentTypes" value="elevator"/> Elevators</label></fieldset></div>
              <label>Anything we should know? <span className="field-optional">Optional</span><textarea name="message" rows={3} maxLength={1200} placeholder="Sites, monitoring goals, or onboarding questions"/></label>
              {error && <p className="request-error" role="alert">{error}</p>}
              <button className="button request-submit" type="submit" disabled={submitting}>{submitting ? "Submitting request…" : "Request onboarding"}<span aria-hidden="true">↗</span></button>
              <p className="request-privacy">Your details are stored in Ricoz for the platform team to review this request.</p>
            </form></>}
        </div>
      </section>
    </main>

    <footer className="landing-footer"><a className="landing-brand" href="#top"><Mark/><span>RICOZ<small>BUILDING OPERATIONS</small></span></a><p>Clearer maintenance operations for the buildings people rely on.</p><span>© {new Date().getFullYear()} Ricoz</span></footer>
  </div>;
}
