import React, { useState, useEffect } from 'react';
import {
  User,
  Shield,
  Globe,
  Mic,
  Settings,
  Info,
  LogOut,
  LogIn,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Volume2,
  Square,
} from 'lucide-react';
import {
  getApiBaseUrl,
  isApiConfigured,
  deleteUserAccount,
  clearLocalGuestConversations,
} from '../services/api';
import PrivacyPolicyView from './PrivacyPolicyView';
import { ACCOUNT_DELETION_PHRASE, clearLocalConsentRecords } from '../utils/privacyConfig';
import { useLanguage } from '../i18n/LanguageContext';
import { SUPPORTED_UI_LANGUAGES, AI_CHAT_LANGUAGES, getShortLang } from '../i18n/translations';
import {
  TTS_PREVIEW_SAMPLES,
  getWebTtsSnapshot,
  inspectWebVoiceSupport,
  previewWebLanguageVoice,
  stopWebSpeech,
  subscribeWebTts,
} from '../utils/tts';

/**
 * Dedicated, professional Settings View for Yatra AI Web.
 * Organized into clear, purposeful sections:
 * A. Account
 * B. Authentication
 * C. Profile
 * D. Preferences
 * E. Voice Settings
 * F. Privacy & Security
 * G. About Yatra AI
 */
export default function SettingsView({
  user = null,
  onOpenAuthModal,
  onLogout,
  onReturnToAssistant,
}) {
  const {
    appLanguage,
    setAppLanguage,
    voiceLanguage: voiceLang,
    setVoiceLanguage,
    chatLanguagePref,
    setChatLanguagePref,
    resetLanguages,
    isRTL,
    t,
  } = useLanguage();
  const [isSpeechAvailable, setIsSpeechAvailable] = useState(true);
  const [storageStatusMsg, setStorageStatusMsg] = useState('');
  const [previewLang, setPreviewLang] = useState(voiceLang || 'en-IN');
  const [voiceSupport, setVoiceSupport] = useState(null);
  const [ttsSnapshot, setTtsSnapshot] = useState(() => getWebTtsSnapshot());
  const [previewError, setPreviewError] = useState('');
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePhraseInput, setDeletePhraseInput] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleteSuccess, setDeleteSuccess] = useState('');

  const handleConfirmAccountDeletion = async (e) => {
    if (e) e.preventDefault();
    if (deletePhraseInput.trim().toUpperCase() !== ACCOUNT_DELETION_PHRASE) {
      setDeleteError(`Please type "${ACCOUNT_DELETION_PHRASE}" to confirm permanent deletion.`);
      return;
    }
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await deleteUserAccount({
        confirmDeletion: true,
        confirmationPhrase: deletePhraseInput.trim(),
      });
      clearLocalGuestConversations();
      clearLocalConsentRecords();
      try {
        sessionStorage.removeItem('yatra_chat_messages');
        sessionStorage.removeItem('yatra_chat_messages_session_id');
        sessionStorage.removeItem('yatra_guest_itinerary_session');
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('yatra_booking_draft') || k.startsWith('yatra_ai_')) {
            localStorage.removeItem(k);
          }
        });
      } catch {
        // ignore storage errors
      }
      setShowDeleteConfirm(false);
      setDeletePhraseInput('');
      setDeleteSuccess('Your account and personal data have been permanently deleted.');
      if (onLogout) {
        await onLogout();
      }
    } catch (err) {
      const msg = err?.response?.data?.detail?.message || err?.response?.data?.detail || 'Failed to delete account. Please try again.';
      setDeleteError(String(msg));
    } finally {
      setDeleteBusy(false);
    }
  };
  const previewOwnerId = `settings-preview-${previewLang}`;
  const isPreviewSpeaking = Boolean(ttsSnapshot.isSpeaking && ttsSnapshot.ownerId === previewOwnerId);

  useEffect(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    setIsSpeechAvailable(Boolean(SR));
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeWebTts(setTtsSnapshot);
    return () => {
      unsubscribe();
      stopWebSpeech();
    };
  }, []);

  useEffect(() => {
    let active = true;
    inspectWebVoiceSupport(previewLang).then((info) => {
      if (active) setVoiceSupport(info);
    });
    return () => {
      active = false;
    };
  }, [previewLang]);

  const handleLanguageChange = (code) => {
    setAppLanguage(code);
  };

  const handleVoiceLanguageChange = (code) => {
    setVoiceLanguage(code);
    setPreviewLang(code);
    setPreviewError('');
  };

  const handlePreviewVoice = async () => {
    setPreviewError('');
    if (isPreviewSpeaking) {
      stopWebSpeech();
      return;
    }
    const result = await previewWebLanguageVoice(previewLang, {
      ownerId: previewOwnerId,
    });
    if (result && !result.ok && result.reason !== 'cancelled') {
      const langMeta = SUPPORTED_UI_LANGUAGES.find((l) => l.code === previewLang);
      const label = langMeta ? `${langMeta.nativeLabel} (${langMeta.label})` : previewLang;
      if (result.reason === 'unsupported') {
        setPreviewError(t('chat.ttsUnsupported', 'Text-to-speech playback is not supported in this browser.'));
      } else {
        setPreviewError(
          t(
            'settings.ttsVoiceUnavailable',
            'No suitable {lang} voice is installed on this browser/device. Install {lang} voice data in system text-to-speech settings.',
            { lang: label }
          )
        );
      }
    }
  };

  const handleClearCache = () => {
    if (window.confirm(t('settings.clearCacheConfirm', 'Clear local consultation cache and saved search preferences? Your active session messages will be reset.'))) {
      try {
        sessionStorage.removeItem('yatra_chat_messages');
        sessionStorage.removeItem('yatra_chat_state');
        sessionStorage.removeItem('yatra_chat_messages_session_id');
        resetLanguages();
        setStorageStatusMsg(t('settings.clearCacheSuccess', 'Local consultation cache cleared successfully.'));
        setTimeout(() => setStorageStatusMsg(''), 4000);
      } catch (e) {
        setStorageStatusMsg(e.message);
      }
    }
  };

  return (
    <div
      data-testid="settings-view"
      style={{
        maxWidth: '820px',
        margin: '0 auto',
        width: '100%',
        padding: '1.5rem 1rem 3rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.5rem',
      }}
    >
      {/* Settings Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--border-default, #E9DED6)',
          paddingBottom: '1rem',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              background: 'var(--soft-plum-surface, #F0E3E7)',
              border: '1px solid var(--border-default, #E9DED6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--royal-plum, #54152D)',
            }}
          >
            <Settings size={22} strokeWidth={2} />
          </div>
          <div>
            <h1
              style={{
                fontFamily: 'var(--font-sans)',
                fontSize: '1.45rem',
                fontWeight: 800,
                color: 'var(--royal-plum, #54152D)',
                margin: 0,
                lineHeight: 1.2,
              }}
            >
              {t('settings.title', 'Settings & Preferences')}
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary, #796D69)' }}>
              {t('settings.subtitle', 'Manage your devotee account, voice recognition, preferences, and privacy.')}
            </p>
          </div>
        </div>

        {onReturnToAssistant && (
          <button
            type="button"
            onClick={onReturnToAssistant}
            className="btn btn-secondary"
            style={{
              padding: '0.45rem 1rem',
              fontSize: '0.8rem',
              borderRadius: '999px',
              border: '1.5px solid var(--gold-border, #E5D2AD)',
              background: '#FFFFFF',
              color: 'var(--burgundy, #58111A)',
              cursor: 'pointer',
              fontWeight: 700,
            }}
          >
            {t('common.backToAssistant', 'Return to Assistant')}
          </button>
        )}
      </div>

      {storageStatusMsg && (
        <div
          role="status"
          style={{
            background: '#F0FDF4',
            border: '1.5px solid #16A34A',
            color: '#15803D',
            padding: '0.65rem 1rem',
            borderRadius: '10px',
            fontSize: '0.82rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={16} />
          <span>{storageStatusMsg}</span>
        </div>
      )}

      {/* SECTION A & B: ACCOUNT & AUTHENTICATION */}
      <section
        style={{
          background: '#FFFFFF',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
          <User size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('settings.accountSection', 'Account & Authentication')}
          </h2>
        </div>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #6B5C5C)', marginBottom: '1.15rem' }}>
          {t('settings.accountDesc', 'Signed-in devotees benefit from cloud-synced itineraries, saved consultation history, and simulated booking passes across sessions.')}
        </p>

        {user ? (
          <div
            style={{
              background: 'var(--bg-subtle, #F8F4EC)',
              border: '1px solid var(--gold-border, #E5D2AD)',
              borderRadius: '12px',
              padding: '1rem 1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #6B5C5C)', textTransform: 'uppercase', fontWeight: 800 }}>
                  Account Identifier
                </div>
                <div style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--burgundy, #58111A)' }}>
                  {user.email || user.name || 'Authenticated Devotee'}
                </div>
              </div>
              <div
                style={{
                  background: '#ECFDF5',
                  border: '1px solid #10B981',
                  color: '#065F46',
                  borderRadius: '999px',
                  padding: '4px 12px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <CheckCircle2 size={13} />
                <span>Verified Devotee Session</span>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle, #EBE1D0)', paddingTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                data-testid="settings-open-delete-account-btn"
                onClick={() => {
                  setShowDeleteConfirm((prev) => !prev);
                  setDeleteError('');
                }}
                style={{
                  background: '#FEF2F2',
                  border: '1.5px solid #FCA5A5',
                  color: '#991B1B',
                  borderRadius: '999px',
                  padding: '6px 14px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Trash2 size={14} />
                <span>Delete Account &amp; Data</span>
              </button>

              <button
                type="button"
                data-testid="settings-logout-btn"
                onClick={onLogout}
                style={{
                  background: '#FFFFFF',
                  border: '1.5px solid #E74C3C',
                  color: '#C0392B',
                  borderRadius: '999px',
                  padding: '6px 16px',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease',
                }}
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>

            {showDeleteConfirm && (
              <form
                onSubmit={handleConfirmAccountDeletion}
                data-testid="settings-delete-account-form"
                style={{
                  marginTop: '6px',
                  padding: '0.9rem',
                  borderRadius: '10px',
                  background: '#FEF2F2',
                  border: '1.5px solid #FCA5A5',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#991B1B' }}>
                  Permanent Account Deletion
                </div>
                <div style={{ fontSize: '0.78rem', color: '#7F1D1D', lineHeight: 1.45 }}>
                  This permanently deletes your account, active sessions, saved conversations, private saved itineraries, and simulated bookings. Collaborators on shared trips retain their access cleanly with your personal attribution removed.
                </div>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#7F1D1D' }}>
                  Type <code>{ACCOUNT_DELETION_PHRASE}</code> to confirm:
                </label>
                <input
                  type="text"
                  data-testid="settings-delete-phrase-input"
                  value={deletePhraseInput}
                  onChange={(e) => setDeletePhraseInput(e.target.value)}
                  placeholder={ACCOUNT_DELETION_PHRASE}
                  style={{
                    padding: '0.5rem 0.7rem',
                    borderRadius: '8px',
                    border: '1px solid #FCA5A5',
                    fontSize: '0.84rem',
                    background: '#FFFFFF',
                  }}
                />
                {deleteError && (
                  <div style={{ fontSize: '0.76rem', color: '#B91C1C', fontWeight: 700 }}>
                    {deleteError}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteConfirm(false);
                      setDeletePhraseInput('');
                      setDeleteError('');
                    }}
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid #D1D5DB',
                      borderRadius: '8px',
                      padding: '6px 12px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="settings-confirm-delete-account-btn"
                    disabled={deleteBusy}
                    style={{
                      background: '#B91C1C',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '6px 14px',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: deleteBusy ? 'wait' : 'pointer',
                    }}
                  >
                    {deleteBusy ? 'Deleting...' : 'Permanently Delete Account'}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div
            style={{
              background: 'var(--bg-subtle, #F8F4EC)',
              border: '1px solid var(--gold-border, #E5D2AD)',
              borderRadius: '12px',
              padding: '1rem 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted, #6B5C5C)', textTransform: 'uppercase', fontWeight: 800 }}>
                  {t('settings.currentStatus', 'Current Status')}
                </div>
                <div style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--text-dark, #2A2020)' }}>
                  {t('common.guestMode', 'Guest Mode (No Sign-In Required)')}
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted, #6B5C5C)', marginTop: '2px' }}>
                  {t('settings.guestNote', 'All AI consultations, weather forecasts, and route queries are freely available.')}
                </div>
              </div>

              <button
                type="button"
                data-testid="settings-signin-btn"
                onClick={onOpenAuthModal}
                className="btn btn-primary"
                style={{
                  padding: '0.5rem 1.4rem',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  borderRadius: '999px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                <LogIn size={15} />
                <span>{t('common.signInRegister', 'Sign In / Devotee Login')}</span>
              </button>
          </div>
        )}
        {deleteSuccess && (
          <div
            data-testid="settings-delete-success-banner"
            style={{
              marginTop: '10px',
              padding: '0.75rem 1rem',
              borderRadius: '10px',
              background: '#ECFDF5',
              border: '1px solid #10B981',
              color: '#065F46',
              fontSize: '0.82rem',
              fontWeight: 700,
            }}
          >
            {deleteSuccess}
          </div>
        )}
      </section>

      {/* SECTION C & D: PREFERENCES & DISPLAY */}
      <section
        style={{
          background: '#FFFFFF',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
          <Globe size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('settings.languageSection', 'Language & Display Preferences')}
          </h2>
        </div>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #6B5C5C)', marginBottom: '1.15rem' }}>
          {t('settings.languageDesc', 'Configure your preferred interface language and regional presentation style.')}
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          <div>
            <label
              htmlFor="app-lang-select"
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '6px' }}
            >
              {t('settings.appLanguageLabel', 'Interface Language')}
            </label>
            <select
              id="app-lang-select"
              data-testid="settings-app-lang-select"
              value={appLanguage}
              onChange={(e) => handleLanguageChange(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1.5px solid var(--gold-border, #E5D2AD)',
                background: '#FFFFFF',
                color: '#1A0407',
                fontSize: '0.86rem',
                fontWeight: 600,
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              {SUPPORTED_UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeLabel}{l.nativeLabel !== l.label ? ` (${l.label})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="ai-chat-lang-select"
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '6px' }}
            >
              {t('settings.aiChatLanguageLabel', 'AI Conversation Language')}
            </label>
            <select
              id="ai-chat-lang-select"
              data-testid="settings-ai-chat-lang-select"
              value={chatLanguagePref}
              onChange={(e) => setChatLanguagePref(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1.5px solid var(--gold-border, #E5D2AD)',
                background: '#FFFFFF',
                color: '#1A0407',
                fontSize: '0.86rem',
                fontWeight: 600,
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              {AI_CHAT_LANGUAGES.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p style={{ marginTop: '4px', fontSize: '0.72rem', color: 'var(--text-secondary, #796D69)' }}>
              {t('settings.aiChatLanguageHelp', 'Auto-detect matches whichever language you type or speak, regardless of UI language.')}
            </p>
          </div>

          <div>
            <label
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '6px' }}
            >
              {t('settings.visualThemeLabel', 'Visual Theme')}
            </label>
            <div
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1.5px solid var(--gold-border, #E5D2AD)',
                background: 'var(--bg-subtle, #F8F4EC)',
                color: 'var(--burgundy, #58111A)',
                fontSize: '0.86rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: 'var(--burgundy)' }} />
              <span>{t('settings.visualThemeValue', 'Sacred Burgundy & Warm Ivory')}</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION E: VOICE INPUT SETTINGS */}
      <section
        style={{
          background: '#FFFFFF',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
          <Mic size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('settings.voiceSection', 'Voice Input & Speech Recognition')}
          </h2>
        </div>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #6B5C5C)', marginBottom: '1.15rem' }}>
          {t('settings.voiceDesc', 'Yatra AI features in-line voice transcription using the browser Web Speech API. Recognized queries can be reviewed and edited before sending.')}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <label
              htmlFor="voice-lang-select"
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '6px' }}
            >
              {t('settings.voiceDefaultLang', 'Default Speech Recognition Language')}
            </label>
            <select
              id="voice-lang-select"
              data-testid="settings-voice-lang-select"
              value={voiceLang}
              onChange={(e) => handleVoiceLanguageChange(e.target.value)}
              style={{
                width: '100%',
                maxWidth: '340px',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1.5px solid var(--gold-border, #E5D2AD)',
                background: '#FFFFFF',
                color: '#1A0407',
                fontSize: '0.86rem',
                fontWeight: 600,
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="en-IN">English (India) [en-IN]</option>
              <option value="hi-IN">Hindi (हिंदी) [hi-IN]</option>
              <option value="pa-IN">Punjabi (ਪੰਜਾਬੀ) [pa-IN]</option>
              <option value="ur-IN">Urdu (اردو) [ur-IN]</option>
            </select>
          </div>

          <div
            style={{
              background: isSpeechAvailable ? '#F0FDF4' : '#FEF2F2',
              border: `1px solid ${isSpeechAvailable ? '#10B981' : '#EF4444'}`,
              borderRadius: '10px',
              padding: '8px 12px',
              fontSize: '0.8rem',
              color: isSpeechAvailable ? '#15803D' : '#991B1B',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {isSpeechAvailable ? (
              <>
                <CheckCircle2 size={15} />
                <span>{t('settings.voiceAvailable', 'Web Speech API is available and active in your current browser.')}</span>
              </>
            ) : (
              <>
                <AlertCircle size={15} />
                <span>{t('settings.voiceUnavailable', 'Web Speech API is not supported in this browser. Please use Chrome, Edge, or Safari.')}</span>
              </>
            )}
          </div>

          <div
            style={{
              marginTop: '4px',
              padding: '12px',
              borderRadius: '12px',
              background: '#FDFBF7',
              border: '1px solid var(--gold-border, #E5D2AD)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--burgundy, #58111A)' }}>
              {t('settings.ttsPreviewTitle', 'Voice Playback Preview')}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {SUPPORTED_UI_LANGUAGES.map((lang) => {
                const selected = previewLang === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    data-testid={`settings-tts-lang-${lang.short}`}
                    onClick={() => {
                      stopWebSpeech();
                      setPreviewLang(lang.code);
                      setPreviewError('');
                    }}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '8px',
                      border: `1px solid ${selected ? 'var(--burgundy, #58111A)' : 'var(--gold-border, #E5D2AD)'}`,
                      background: selected ? 'var(--burgundy, #58111A)' : '#FFFFFF',
                      color: selected ? '#FFFFFF' : '#1A0407',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {lang.nativeLabel} ({lang.code})
                  </button>
                );
              })}
            </div>
            <div
              dir={getShortLang(previewLang) === 'ur' ? 'rtl' : 'ltr'}
              style={{ fontSize: '0.8rem', color: '#3F2E2E', lineHeight: 1.5 }}
            >
              {TTS_PREVIEW_SAMPLES[previewLang] || TTS_PREVIEW_SAMPLES['en-IN']}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
              <button
                type="button"
                data-testid={isPreviewSpeaking ? 'settings-tts-stop-btn' : 'settings-tts-preview-btn'}
                onClick={handlePreviewVoice}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: isPreviewSpeaking ? '#991B1B' : 'var(--burgundy, #58111A)',
                  color: '#FFFFFF',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isPreviewSpeaking ? <Square size={13} fill="currentColor" /> : <Volume2 size={14} />}
                <span>
                  {isPreviewSpeaking
                    ? t('settings.ttsStopPreviewBtn', 'Stop Preview')
                    : t('settings.ttsPreviewBtn', 'Preview Voice')}
                </span>
              </button>
              {voiceSupport && voiceSupport.available && voiceSupport.selectedVoice && (
                <span data-testid="settings-tts-matched-voice" style={{ fontSize: '0.76rem', color: '#15803D', fontWeight: 600 }}>
                  {t('settings.ttsMatchedVoice', 'Selected voice: {name} ({locale})', {
                    name: voiceSupport.selectedVoice.name,
                    locale: voiceSupport.selectedVoice.lang,
                  })}
                </span>
              )}
              {voiceSupport && !voiceSupport.available && (
                <span data-testid="settings-tts-missing-voice" style={{ fontSize: '0.76rem', color: '#991B1B', fontWeight: 600 }}>
                  {t('settings.ttsVoiceUnavailable', 'No suitable {lang} voice is installed on this browser/device.', {
                    lang:
                      SUPPORTED_UI_LANGUAGES.find((l) => l.code === previewLang)?.nativeLabel || previewLang,
                  })}
                </span>
              )}
            </div>
            {previewError && (
              <div style={{ fontSize: '0.76rem', color: '#991B1B', fontWeight: 600 }}>{previewError}</div>
            )}
          </div>
        </div>
      </section>

      {/* SECTION F: PRIVACY & SECURITY */}
      <section
        style={{
          background: '#FFFFFF',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
          <Shield size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('settings.privacySection', 'Privacy, Security & Storage')}
          </h2>
        </div>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #6B5C5C)', marginBottom: '1.15rem' }}>
          {t('settings.privacyDesc', 'Yatra AI respects your privacy. Consultation sessions are maintained locally during your visit. Simulated booking actions operate in a local sandbox without accessing external financial payment gateways.')}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 12px',
              borderRadius: '8px',
              background: 'var(--bg-subtle, #F8F4EC)',
              border: '1px solid var(--border-subtle, #EBE1D0)',
              fontSize: '0.82rem',
            }}
          >
            <div>
              <span style={{ fontWeight: 700, color: 'var(--burgundy, #58111A)' }}>{t('settings.activeBackend', 'Active Backend Service')}:</span>
              <span className="ltr-keep" style={{ marginInlineStart: '6px', color: 'var(--text-dark, #2A2020)', fontFamily: 'monospace' }}>
                {getApiBaseUrl() || (isApiConfigured() ? 'Cloudflare Pages / FastApi' : 'Disconnected')}
              </span>
            </div>
            <div style={{ fontSize: '0.74rem', color: '#166534', fontWeight: 700 }}>
              HTTPS / TLS 1.3
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-start', gap: '10px', flexWrap: 'wrap', marginTop: '6px' }}>
            <button
              type="button"
              data-testid="settings-privacy-policy-btn"
              onClick={() => setShowPrivacyModal(true)}
              style={{
                background: '#F8F4EC',
                border: '1.5px solid var(--gold-border, #E5D2AD)',
                color: '#58111A',
                borderRadius: '8px',
                padding: '6px 14px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Shield size={14} />
              <span>Privacy Policy, Terms &amp; Grievance Desk</span>
            </button>

            <button
              type="button"
              onClick={handleClearCache}
              style={{
                background: '#FFFFFF',
                border: '1.5px solid var(--gold-border, #E5D2AD)',
                color: '#C0392B',
                borderRadius: '8px',
                padding: '6px 14px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Trash2 size={14} />
              <span>{t('settings.clearCache', 'Clear Local Cache & Reset Storage')}</span>
            </button>
          </div>
        </div>
      </section>

      {showPrivacyModal && (
        <PrivacyPolicyView asModal onClose={() => setShowPrivacyModal(false)} />
      )}

      {/* SECTION G: ABOUT YATRA AI */}
      <section
        style={{
          background: '#FFFFFF',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
          <Info size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('settings.aboutSection', 'About Yatra AI')}
          </h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.84rem', color: 'var(--text-dark, #2A2020)' }}>
          <div>
            <strong>{t('settings.aboutApp', 'Application')}:</strong> Yatra AI — Unified Pilgrimage &amp; Tourism Assistant
          </div>
          <div>
            <strong>{t('settings.aboutVersion', 'Version')}:</strong> 1.0.0
          </div>
          <div>
            <strong>{t('settings.aboutFocus', 'Shrine Focus')}:</strong> Shri Mata Vaishno Devi Ji, Katra, Jammu &amp; Kashmir
          </div>
          <div>
            <strong>{t('settings.aboutNature', 'Project Nature')}:</strong> Minor Project • Academic &amp; Research Development
          </div>
          <p style={{ marginTop: '6px', fontSize: '0.78rem', color: 'var(--text-muted, #6B5C5C)', lineHeight: 1.5 }}>
            {t('settings.aboutDisclaimer', 'Dedicated to devotees of Shri Mata Vaishno Devi. Official parchi registrations, helicopter tickets, and room allotments must be confirmed directly through maavaishnodevi.org.')}
          </p>
        </div>
      </section>
    </div>
  );
}
