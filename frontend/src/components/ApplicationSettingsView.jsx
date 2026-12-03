import React, { useState, useEffect } from 'react';
import {
  SlidersHorizontal,
  Globe,
  Volume2,
  Palette,
  RotateCcw,
  CheckCircle2,
  Square,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { SUPPORTED_UI_LANGUAGES, AI_CHAT_LANGUAGES, getShortLang } from '../i18n/translations';
import {
  SPEECH_SPEED_OPTIONS,
  TTS_PREVIEW_SAMPLES,
  getWebTtsSnapshot,
  inspectWebVoiceSupport,
  previewWebLanguageVoice,
  stopWebSpeech,
  subscribeWebTts,
} from '../utils/tts';

/**
 * Dedicated Application Settings View (Web).
 * Strictly manages user-facing application preferences (UI language, AI response language,
 * voice narration language, speech speed, and visual theme) completely separate from Server Settings.
 */
export default function ApplicationSettingsView({ onReturnToAssistant }) {
  const {
    appLanguage,
    setAppLanguage,
    voiceLanguage,
    setVoiceLanguage,
    chatLanguagePref,
    setChatLanguagePref,
    speechSpeed,
    setSpeechSpeed,
    appearanceTheme,
    setAppearanceTheme,
    resetAppPreferences,
    isRTL,
    t,
  } = useLanguage();

  const [statusMsg, setStatusMsg] = useState('');
  const [previewLang, setPreviewLang] = useState(voiceLanguage || 'en-IN');
  const [voiceSupport, setVoiceSupport] = useState(null);
  const [ttsSnapshot, setTtsSnapshot] = useState(() => getWebTtsSnapshot());
  const previewOwnerId = `app-settings-preview-${previewLang}`;
  const isPreviewSpeaking = Boolean(ttsSnapshot.isSpeaking && ttsSnapshot.ownerId === previewOwnerId);

  useEffect(() => {
    const unsub = subscribeWebTts((next) => setTtsSnapshot(next));
    return () => {
      unsub();
      if (String(getWebTtsSnapshot().ownerId || '').startsWith('app-settings-preview-')) {
        stopWebSpeech();
      }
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

  const handlePreviewVoice = async () => {
    if (isPreviewSpeaking) {
      stopWebSpeech();
      return;
    }
    await previewWebLanguageVoice(previewLang, { ownerId: previewOwnerId, speechSpeed });
  };

  const handleReset = () => {
    stopWebSpeech();
    resetAppPreferences();
    setPreviewLang('en-IN');
    setStatusMsg(t('appSettings.resetDone', 'Application preferences restored to defaults.'));
    setTimeout(() => setStatusMsg(''), 3500);
  };

  const speedLabels = {
    slow: t('appSettings.speechSpeedSlow', 'Slow (0.75x)'),
    calm: t('appSettings.speechSpeedCalm', 'Calm (0.9x)'),
    normal: t('appSettings.speechSpeedNormal', 'Normal (1.0x)'),
    brisk: t('appSettings.speechSpeedBrisk', 'Brisk (1.15x)'),
    fast: t('appSettings.speechSpeedFast', 'Fast (1.25x)'),
  };

  const themeOptions = [
    { id: 'classic', label: t('appSettings.themeClassic', 'Warm Ivory (Classic)'), swatch: '#F7F1EB' },
    { id: 'soft-cream', label: t('appSettings.themeSoftCream', 'Soft Cream (High Contrast)'), swatch: '#FFFFFF' },
    { id: 'twilight-sand', label: t('appSettings.themeTwilightSand', 'Warm Sandstone'), swatch: '#F3ECE4' },
  ];

  return (
    <div
      data-testid="application-settings-view"
      dir={isRTL ? 'rtl' : 'ltr'}
      style={{
        maxWidth: '880px',
        margin: '0 auto',
        padding: '1.5rem 1.25rem 3.5rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, #58111A, #7D1B28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#F3D299',
              boxShadow: '0 2px 8px rgba(88, 17, 26, 0.25)',
            }}
          >
            <SlidersHorizontal size={20} strokeWidth={2.2} />
          </div>
          <div>
            <h1 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
              {t('appSettings.title', 'Application Settings')}
            </h1>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted, #6B5C5C)', margin: '2px 0 0' }}>
              {t('appSettings.subtitle', 'Customize app language, AI reply language, voice narration speed, and visual appearance.')}
            </p>
          </div>
        </div>

        {onReturnToAssistant && (
          <button
            type="button"
            data-testid="app-settings-back-btn"
            onClick={onReturnToAssistant}
            className="btn btn-secondary"
            style={{ fontSize: '0.82rem', padding: '0.45rem 1rem' }}
          >
            <span>{isRTL ? '→' : '←'}</span>
            <span>{t('common.backToAssistant', 'Return to Assistant')}</span>
          </button>
        )}
      </div>

      {statusMsg && (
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
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. Language & AI Control */}
      <section
        style={{
          background: 'var(--card-bg, #FFFCF9)',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
          <Globe size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('appSettings.languageCard', 'Languages & Conversation Control')}
          </h2>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          <div>
            <label
              htmlFor="app-settings-ui-lang"
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '6px' }}
            >
              {t('settings.appLanguageLabel', 'Interface Language')}
            </label>
            <select
              id="app-settings-ui-lang"
              data-testid="app-settings-ui-lang-select"
              value={appLanguage}
              onChange={(e) => setAppLanguage(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1.5px solid var(--gold-border, #E5D2AD)',
                background: '#FFFFFF',
                color: '#1A0407',
                fontSize: '0.86rem',
                fontWeight: 600,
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
              htmlFor="app-settings-ai-lang"
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '6px' }}
            >
              {t('settings.aiChatLanguageLabel', 'AI Conversation Language')}
            </label>
            <select
              id="app-settings-ai-lang"
              data-testid="app-settings-ai-lang-select"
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
        </div>
      </section>

      {/* 2. Voice Narration & Speech Speed */}
      <section
        style={{
          background: 'var(--card-bg, #FFFCF9)',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Volume2 size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('appSettings.speechCard', 'Voice Narration & Speech Speed')}
          </h2>
        </div>

        <div>
          <label
            htmlFor="app-settings-voice-lang"
            style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '6px' }}
          >
            {t('settings.voiceDefaultLang', 'Default Speech Recognition Language')}
          </label>
          <select
            id="app-settings-voice-lang"
            data-testid="app-settings-voice-lang-select"
            value={voiceLanguage}
            onChange={(e) => {
              setVoiceLanguage(e.target.value);
              setPreviewLang(e.target.value);
            }}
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
            }}
          >
            {SUPPORTED_UI_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.voiceLabel}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--burgundy, #58111A)', marginBottom: '8px' }}>
            {t('appSettings.speechSpeedLabel', 'Speech Narration Speed')} ({speedLabels[SPEECH_SPEED_OPTIONS.find((s) => s.value === speechSpeed)?.id || 'normal'] || `${speechSpeed}x`})
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {SPEECH_SPEED_OPTIONS.map((opt) => {
              const selected = Number(speechSpeed) === opt.value;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`app-settings-speed-${opt.id}`}
                  onClick={() => setSpeechSpeed(opt.value)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: '8px',
                    border: `1.5px solid ${selected ? 'var(--burgundy, #58111A)' : 'var(--gold-border, #E5D2AD)'}`,
                    background: selected ? 'var(--burgundy, #58111A)' : '#FFFFFF',
                    color: selected ? '#FFFFFF' : '#1A0407',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {speedLabels[opt.id] || opt.label}
                </button>
              );
            })}
          </div>
          <p style={{ marginTop: '6px', fontSize: '0.72rem', color: 'var(--text-secondary, #796D69)' }}>
            {t('appSettings.speechSpeedHelp', 'Controls playback speed across English, Hindi, Urdu, and Punjabi narration while preserving clear pronunciation.')}
          </p>
        </div>

        <div
          style={{
            padding: '12px',
            borderRadius: '12px',
            background: 'var(--bg-subtle, #F2EAE4)',
            border: '1px solid var(--gold-border, #E5D2AD)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--burgundy, #58111A)' }}>
            {t('settings.ttsPreviewTitle', 'Voice Playback Preview')}
          </div>
          <div dir={getShortLang(previewLang) === 'ur' ? 'rtl' : 'ltr'} style={{ fontSize: '0.8rem', color: '#3F2E2E' }}>
            {TTS_PREVIEW_SAMPLES[previewLang] || TTS_PREVIEW_SAMPLES['en-IN']}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              data-testid="app-settings-tts-preview-btn"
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
              <span style={{ fontSize: '0.75rem', color: '#15803D', fontWeight: 600 }}>
                {voiceSupport.selectedVoice.name} ({voiceSupport.selectedVoice.lang})
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 3. Theme / Appearance */}
      <section
        style={{
          background: 'var(--card-bg, #FFFCF9)',
          border: '1.5px solid var(--gold-border, #E5D2AD)',
          borderRadius: '16px',
          padding: '1.25rem 1.4rem',
          boxShadow: '0 2px 10px rgba(88, 17, 26, 0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.75rem' }}>
          <Palette size={18} strokeWidth={2.2} color="var(--burgundy, #58111A)" />
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--burgundy, #58111A)', margin: 0 }}>
            {t('appSettings.appearanceCard', 'Theme & Visual Appearance')}
          </h2>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          {themeOptions.map((opt) => {
            const selected = appearanceTheme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`app-settings-theme-${opt.id}`}
                onClick={() => setAppearanceTheme(opt.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: `1.5px solid ${selected ? 'var(--burgundy, #58111A)' : 'var(--gold-border, #E5D2AD)'}`,
                  background: selected ? 'var(--soft-plum-surface, #F0E3E7)' : '#FFFFFF',
                  color: 'var(--burgundy, #58111A)',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span
                  style={{
                    width: '14px',
                    height: '14px',
                    borderRadius: '50%',
                    background: opt.swatch,
                    border: '1px solid #C7B2A3',
                  }}
                />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Footer note & reset */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary, #796D69)' }}>
          {t('appSettings.scopeNote', 'Application preferences apply locally across your interface and voice playback without altering server configuration.')}
        </span>
        <button
          type="button"
          data-testid="app-settings-reset-btn"
          onClick={handleReset}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '7px 14px',
            borderRadius: '8px',
            border: '1.5px solid var(--gold-border, #E5D2AD)',
            background: '#FFFFFF',
            color: 'var(--burgundy, #58111A)',
            fontSize: '0.8rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <RotateCcw size={14} />
          <span>{t('appSettings.resetBtn', 'Reset Application Preferences')}</span>
        </button>
      </div>
    </div>
  );
}

