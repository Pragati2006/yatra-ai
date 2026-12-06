import React, { useEffect, useState } from 'react';
import { Shield, X, AlertTriangle, Mail, Clock, Lock, FileText } from 'lucide-react';
import { fetchPrivacyPolicy } from '../services/api';
import { DEFAULT_PRIVACY_BUNDLE } from '../utils/privacyConfig';

/**
 * PrivacyPolicyView
 * Displays Yatra AI Privacy Policy, Terms of Service, External AI (Groq) Disclosure,
 * Under-18 Policy, Configurable Grievance Contact, and Data Retention Overview.
 * Can be rendered inline or as a modal dialog via `asModal`.
 */
export default function PrivacyPolicyView({
  asModal = false,
  onClose = null,
}) {
  const [bundle, setBundle] = useState(DEFAULT_PRIVACY_BUNDLE);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPrivacyPolicy()
      .then((res) => {
        if (active && res?.privacy) {
          setBundle(res.privacy);
        }
      })
      .catch(() => {
        // Fallback silently to bundled transparency defaults when offline
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const grievance = bundle.grievance_contact || DEFAULT_PRIVACY_BUNDLE.grievance_contact;
  const retention = bundle.retention || DEFAULT_PRIVACY_BUNDLE.retention;

  const content = (
    <div
      data-testid="privacy-policy-content"
      style={{
        maxWidth: '820px',
        margin: asModal ? '0 auto' : '1.25rem auto',
        padding: '1.25rem 1.4rem',
        background: '#FFFFFF',
        borderRadius: '16px',
        border: '1.5px solid var(--gold-border, #E5D2AD)',
        color: '#2A2020',
        lineHeight: 1.55,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          borderBottom: '1px solid #EBE1D0',
          paddingBottom: '0.85rem',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Shield size={22} color="#58111A" />
          <div>
            <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#58111A' }}>
              Privacy Policy, Terms &amp; AI Transparency
            </h2>
            <div style={{ fontSize: '0.75rem', color: '#6B5C5C' }}>
              Policy v{bundle.policy_version} • Terms v{bundle.terms_version} • AI Disclosure v{bundle.ai_disclosure_version}
              {loading ? ' • Syncing live policy...' : ''}
            </div>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            data-testid="close-privacy-modal-btn"
            onClick={onClose}
            aria-label="Close Privacy Policy"
            style={{
              background: '#F8F4EC',
              border: '1px solid #E5D2AD',
              borderRadius: '10px',
              padding: '6px',
              cursor: 'pointer',
              color: '#58111A',
            }}
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Draft Legal Review Banner */}
      <div
        style={{
          background: '#FFFBEB',
          border: '1px solid #F59E0B',
          borderRadius: '10px',
          padding: '0.75rem 0.9rem',
          marginBottom: '1rem',
          fontSize: '0.8rem',
          color: '#92400E',
          display: 'flex',
          gap: '8px',
          alignItems: 'flex-start',
        }}
      >
        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
        <div>
          <strong>Transparency Draft (Requires Formal Legal Review):</strong> {bundle.legal_review_banner}
        </div>
      </div>

      {/* Simulation Notice */}
      <div
        style={{
          background: '#FEF2F2',
          border: '1px solid #FCA5A5',
          borderRadius: '10px',
          padding: '0.75rem 0.9rem',
          marginBottom: '1.1rem',
          fontSize: '0.8rem',
          color: '#991B1B',
        }}
      >
        <strong>Non-Official Prototype Notice:</strong> {bundle.simulation_notice}
      </div>

      {/* Privacy Policy Sections */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', marginBottom: '1.25rem' }}>
        {(bundle.privacy_sections || []).map((sec) => (
          <div key={sec.id} style={{ background: '#FBF9F4', borderRadius: '10px', padding: '0.8rem 1rem', border: '1px solid #EBE1D0' }}>
            <h3 style={{ margin: '0 0 6px 0', fontSize: '0.95rem', fontWeight: 800, color: '#58111A' }}>
              {sec.heading}
            </h3>
            <ul style={{ margin: 0, paddingLeft: '1.15rem', fontSize: '0.83rem' }}>
              {(sec.bullets || []).map((b, idx) => (
                <li key={idx} style={{ marginBottom: '4px' }}>{b}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Terms of Service */}
      <div style={{ marginBottom: '1.25rem', borderTop: '1px solid #EBE1D0', paddingTop: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          <FileText size={18} color="#58111A" />
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#58111A' }}>
            Terms of Service Summary
          </h3>
        </div>
        {(bundle.terms_sections || []).map((sec) => (
          <div key={sec.id} style={{ marginBottom: '8px', fontSize: '0.83rem' }}>
            <strong>{sec.heading}:</strong> {sec.text}
          </div>
        ))}
      </div>

      {/* Retention Summary */}
      <div style={{ marginBottom: '1.25rem', background: '#F8F4EC', borderRadius: '10px', padding: '0.85rem 1rem', border: '1px solid #E5D2AD' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <Clock size={17} color="#58111A" />
          <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800, color: '#58111A' }}>
            Configurable Data Retention Schedule
          </h3>
        </div>
        <div style={{ fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div><strong>OTP Verification Codes:</strong> ~{retention.otp_expiry_seconds}s validity (+~{retention.otp_purge_grace_seconds}s purge grace)</div>
          <div><strong>Guest Session Capability Tokens:</strong> {retention.guest_session_days} days</div>
          <div><strong>Authenticated Sessions:</strong> {retention.auth_session_days} days (or immediate upon Sign Out / Deletion)</div>
          <div><strong>Saved Trips, Chats &amp; Simulated Bookings:</strong> {retention.saved_records_policy}</div>
          <div style={{ fontSize: '0.76rem', color: '#6B5C5C', marginTop: '4px' }}>{retention.legal_review_note}</div>
        </div>
      </div>

      {/* Grievance Contact */}
      <div
        data-testid="grievance-contact-box"
        style={{ background: '#F0F9FF', borderRadius: '10px', padding: '0.85rem 1rem', border: '1px solid #BAE6FD' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <Mail size={17} color="#0369A1" />
          <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800, color: '#0369A1' }}>
            Privacy &amp; Grievance Contact (Configurable)
          </h3>
        </div>
        <div style={{ fontSize: '0.82rem', color: '#0C4A6E', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div><strong>Operator:</strong> {grievance.operator_name}</div>
          <div><strong>Desk / Role:</strong> {grievance.officer_title}</div>
          <div>
            <strong>Contact Email:</strong>{' '}
            {grievance.contact_email ? grievance.contact_email : 'Not configured in this environment (PRIVACY_GRIEVANCE_CONTACT_EMAIL)'}
          </div>
          {grievance.contact_phone && (
            <div><strong>Contact Phone:</strong> {grievance.contact_phone}</div>
          )}
          <div><strong>Response Window:</strong> {grievance.response_target}</div>
        </div>
      </div>
    </div>
  );

  if (!asModal) {
    return content;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="privacy-policy-modal"
      onClick={() => onClose && onClose()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: 'rgba(30, 8, 12, 0.65)',
        backdropFilter: 'blur(3px)',
        overflowY: 'auto',
        padding: '1.25rem 0.75rem',
      }}
    >
      <div onClick={(e) => e.stopPropagation()}>
        {content}
      </div>
    </div>
  );
}

