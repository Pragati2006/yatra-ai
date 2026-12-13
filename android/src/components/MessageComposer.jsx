import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  TextInput,
  TouchableOpacity,
  Text,
  StyleSheet,
  ScrollView,
  Platform,
  Keyboard,
  Modal,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';
import {
  MicIcon,
  SquareIcon,
  SendIcon,
  GlobeIcon,
  AlertCircleIcon,
  CheckIcon,
  CloseIcon,
  RefreshIcon,
} from './Icons';
import { useLanguage } from '../i18n/LanguageContext';
import {
  buildLanguageSelectorOptions,
  resolveSelectedLanguageOption,
} from '../i18n/languageSelectorModel';
import {
  VOICE_STATES,
  getVoiceLanguageMeta,
  mapVoiceRecognitionError,
  mergeTranscriptWithDraft,
  startDirectNativeVoiceSession,
} from '../utils/voiceInput';

const DEFAULT_PROMPTS = [
  'Delhi to Katra transport',
  'Bhairon Ghati altitude & tips',
  'Current weather at Bhawan',
  'Shrine Board accommodation',
  'Book Darshan slot',
];

export default function MessageComposer({ onSend, isLoading, disabled, suggestions = [] }) {
  const insets = useSafeAreaInsets();
  const {
    voiceLanguage,
    setVoiceLanguage,
    chatLanguagePref,
    setChatLanguagePref,
    shortLang,
    textAlign,
    rowDirection,
    t,
  } = useLanguage();
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [text, setText] = useState('');
  const [micState, setMicState] = useState(VOICE_STATES.IDLE); // 'idle' | 'requesting_permission' | 'listening' | 'processing' | 'completed' | 'error'
  const [micStatus, setMicStatus] = useState('');
  const [micErrorMeta, setMicErrorMeta] = useState(null);
  const [micVolume, setMicVolume] = useState(0.25);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  const inputRef = useRef(null);
  const recognitionRef = useRef(null);
  const nativeSessionRef = useRef(null);
  const micStateRef = useRef(VOICE_STATES.IDLE);
  const draftBeforeListeningRef = useRef('');
  const statusTimerRef = useRef(null);

  const selectedLang = voiceLanguage || 'en-IN';
  const setSelectedLang = setVoiceLanguage;

  const voiceSelectorOptions = React.useMemo(
    () => buildLanguageSelectorOptions({ mode: 'voice', includeAuto: false }),
    []
  );
  const chatSelectorOptions = React.useMemo(
    () => buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true }),
    []
  );
  const selectedVoiceOpt = resolveSelectedLanguageOption(voiceSelectorOptions, selectedLang);
  const selectedChatOpt = resolveSelectedLanguageOption(chatSelectorOptions, chatLanguagePref);

  const setMicStateSynced = (next) => {
    micStateRef.current = next;
    setMicState(next);
  };

  const clearStatusTimer = () => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
  };

  const isBusy = isLoading || disabled;
  const chipList = suggestions && suggestions.length > 0 ? suggestions : DEFAULT_PROMPTS;

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setIsKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setIsKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    return () => {
      clearStatusTimer();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      if (nativeSessionRef.current) {
        try {
          nativeSessionRef.current.dispose();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handleSend = () => {
    if (!text.trim() || isBusy) return;
    if (micStateRef.current === VOICE_STATES.LISTENING) {
      stopListening();
    }
    onSend(text.trim());
    setText('');
    setMicStatus('');
    setMicErrorMeta(null);
    setMicStateSynced(VOICE_STATES.IDLE);
  };

  const handleSelectPrompt = (prompt) => {
    if (isBusy) return;
    if (micStateRef.current === VOICE_STATES.LISTENING) {
      stopListening();
    }
    onSend(prompt);
    setMicStatus('');
    setMicErrorMeta(null);
    setMicStateSynced(VOICE_STATES.IDLE);
  };

  const stopListening = () => {
    clearStatusTimer();
    if (nativeSessionRef.current) {
      setMicStateSynced(VOICE_STATES.PROCESSING);
      setMicStatus(t('chat.voiceFinalizing', 'Finalizing transcription...'));
      try {
        nativeSessionRef.current.stop();
      } catch {
        setMicStateSynced(VOICE_STATES.IDLE);
        setMicStatus('');
      }
      return;
    }

    setMicStateSynced(VOICE_STATES.IDLE);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
  };

  const cancelListening = () => {
    clearStatusTimer();
    setMicErrorMeta(null);
    setMicVolume(0.25);

    if (nativeSessionRef.current) {
      try {
        nativeSessionRef.current.cancel();
      } catch {
        // ignore
      }
      nativeSessionRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    setText(draftBeforeListeningRef.current || '');
    setMicStatus('');
    setMicStateSynced(VOICE_STATES.IDLE);
  };

  const dismissErrorBanner = () => {
    clearStatusTimer();
    setMicErrorMeta(null);
    setMicStatus('');
    setMicStateSynced(VOICE_STATES.IDLE);
  };

  const handleManualKeyboardFallback = () => {
    dismissErrorBanner();
    inputRef.current?.focus();
  };

  const handleMicPress = async () => {
    if (isBusy) return;
    clearStatusTimer();
    setMicErrorMeta(null);

    // Toggle off via stop if already actively listening
    if (micStateRef.current === VOICE_STATES.LISTENING) {
      stopListening();
      return;
    }

    draftBeforeListeningRef.current = text;
    const activeLangMeta = getVoiceLanguageMeta(selectedLang);

    // 1. Web Platform (Expo Web) -> Preserved Web Speech API
    if (Platform.OS === 'web') {
      const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
      if (!SR) {
        const mapped = mapVoiceRecognitionError('service-not-allowed', '', selectedLang);
        setMicStateSynced(VOICE_STATES.ERROR);
        setMicErrorMeta(mapped);
        setMicStatus(t('chat.micUnsupported', 'Speech recognition is not supported in this browser.'));
        return;
      }

      try {
        const recognition = new SR();
        recognition.lang = activeLangMeta.code;
        recognition.interimResults = true;
        recognitionRef.current = recognition;

        recognition.onstart = () => {
          setMicStateSynced(VOICE_STATES.LISTENING);
          setMicStatus(
            t('chat.listeningIn', `Listening in ${activeLangMeta.label}... Speak now.`, {
              lang: activeLangMeta.label,
            })
          );
        };

        recognition.onresult = (event) => {
          let interim = '';
          let final = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              final += event.results[i][0].transcript;
            } else {
              interim += event.results[i][0].transcript;
            }
          }
          const speech = (final || interim).trim();
          if (speech) {
            setText(mergeTranscriptWithDraft(draftBeforeListeningRef.current, speech));
          }
          if (final) {
            setMicStateSynced(VOICE_STATES.COMPLETED);
            setMicStatus(t('chat.voiceReviewHint', `Recognized (${activeLangMeta.shortLabel}) — edit or tap Send`));
            statusTimerRef.current = setTimeout(() => {
              if (micStateRef.current === VOICE_STATES.COMPLETED) {
                setMicStateSynced(VOICE_STATES.IDLE);
                setMicStatus('');
              }
            }, 3500);
          }
        };

        recognition.onerror = (e) => {
          if (e?.error === 'aborted') {
            setMicStateSynced(VOICE_STATES.IDLE);
            setMicStatus('');
            return;
          }
          const mapped = mapVoiceRecognitionError(e?.error, e?.message || '', activeLangMeta.code);
          setMicStateSynced(VOICE_STATES.ERROR);
          setMicErrorMeta(mapped);
          setMicStatus(mapped.message || `Recognition notice: ${e?.error}`);
        };

        recognition.onend = () => {
          if (micStateRef.current === VOICE_STATES.LISTENING) {
            setMicStateSynced(VOICE_STATES.IDLE);
          }
        };

        recognition.start();
      } catch (err) {
        const mapped = mapVoiceRecognitionError('audio-capture', err?.message || '', activeLangMeta.code);
        setMicStateSynced(VOICE_STATES.ERROR);
        setMicErrorMeta(mapped);
        setMicStatus(mapped.message);
      }
      return;
    }

    // 2. Native Android / iOS Platform -> Direct In-App Speech Recognition (no auto keyboard focus)
    if (isKeyboardVisible && typeof Keyboard?.dismiss === 'function') {
      Keyboard.dismiss();
    }

    const session = await startDirectNativeVoiceSession({
      lang: activeLangMeta.code,
      baseDraft: draftBeforeListeningRef.current,
      onStateChange: (nextState) => {
        setMicStateSynced(nextState);
        if (nextState === VOICE_STATES.REQUESTING_PERMISSION) {
          setMicStatus(t('chat.voiceRequestingPerm', 'Checking microphone permission...'));
        } else if (nextState === VOICE_STATES.LISTENING) {
          setMicStatus(
            t('chat.listeningIn', `Listening in ${activeLangMeta.label}... Speak now.`, {
              lang: activeLangMeta.label,
            })
          );
        } else if (nextState === VOICE_STATES.PROCESSING) {
          setMicStatus(t('chat.voiceFinalizing', 'Finalizing transcription...'));
        } else if (nextState === VOICE_STATES.IDLE) {
          setMicStatus('');
        }
      },
      onTranscriptChange: (mergedText) => {
        setText(mergedText);
      },
      onFinalTranscript: (mergedText) => {
        nativeSessionRef.current = null;
        if (mergedText && mergedText.trim()) {
          setText(mergedText);
        }
        setMicErrorMeta(null);
        setMicStateSynced(VOICE_STATES.COMPLETED);
        setMicStatus(t('chat.voiceReviewHint', 'Recognized — edit or tap Send'));
        statusTimerRef.current = setTimeout(() => {
          if (micStateRef.current === VOICE_STATES.COMPLETED) {
            setMicStateSynced(VOICE_STATES.IDLE);
            setMicStatus('');
          }
        }, 4000);
      },
      onVolumeChange: (level) => {
        setMicVolume(level);
      },
      onCancel: (restoredDraft) => {
        nativeSessionRef.current = null;
        setText(restoredDraft);
        setMicErrorMeta(null);
        setMicStatus('');
        setMicStateSynced(VOICE_STATES.IDLE);
      },
      onError: (mappedError) => {
        nativeSessionRef.current = null;
        setMicErrorMeta(mappedError);
        setMicStateSynced(VOICE_STATES.ERROR);
        setMicStatus(mappedError?.message || 'Speech recognition error.');
      },
    });

    if (session) {
      nativeSessionRef.current = session;
    }
  };

  const activeLang = getVoiceLanguageMeta(selectedLang);
  const bottomInsetPadding = isKeyboardVisible ? 6 : Math.max(insets.bottom, 10);
  const isListeningOrProcessing =
    micState === VOICE_STATES.LISTENING ||
    micState === VOICE_STATES.REQUESTING_PERMISSION ||
    micState === VOICE_STATES.PROCESSING;

  return (
    <View style={[styles.container, { paddingBottom: bottomInsetPadding }]}>
      {/* Quick Suggestion Chips (hidden when keyboard is open to maximize chat view) */}
      {!isKeyboardVisible && chipList.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsContainer}
          keyboardShouldPersistTaps="handled"
        >
          {chipList.map((p, idx) => (
            <TouchableOpacity
              key={idx}
              style={styles.chip}
              onPress={() => handleSelectPrompt(p)}
              disabled={isBusy}
              activeOpacity={0.7}
            >
              <Text style={styles.chipText}>{p}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Direct In-App Voice Listening / Status Panel */}
      {(micStatus || isListeningOrProcessing) ? (
        <View
          style={[
            styles.statusBanner,
            isListeningOrProcessing
              ? styles.statusBannerListening
              : micState === VOICE_STATES.ERROR
              ? styles.statusBannerError
              : micState === VOICE_STATES.COMPLETED
              ? styles.statusBannerCompleted
              : null,
          ]}
        >
          <View style={styles.statusBody}>
            <View style={styles.statusLeft}>
              {isListeningOrProcessing ? (
                <View style={styles.listeningDot} />
              ) : micState === VOICE_STATES.ERROR ? (
                <AlertCircleIcon size={14} color="#C0392B" />
              ) : micState === VOICE_STATES.COMPLETED ? (
                <CheckIcon size={14} color="#15803D" />
              ) : null}
              <Text style={styles.statusText} numberOfLines={2}>
                {micStatus || t('chat.listeningIn', { lang: activeLang.label })}
              </Text>
            </View>

            {micState === VOICE_STATES.LISTENING && (
              <View style={styles.voiceMeterRow}>
                {[0.25, 0.45, 0.7, 0.5, 0.3].map((factor, idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.voiceMeterBar,
                      { height: Math.max(4, Math.round(4 + micVolume * factor * 16)) },
                    ]}
                  />
                ))}
                <Text style={styles.voicePrivacyNote} numberOfLines={1}>
                  {t('chat.voicePrivacyHint', 'Audio never stored or auto-sent')}
                </Text>
              </View>
            )}
          </View>

          {isListeningOrProcessing && (
            <View style={styles.statusActions}>
              <TouchableOpacity
                onPress={stopListening}
                style={styles.stopBtn}
                activeOpacity={0.8}
                accessibilityLabel="Stop listening"
              >
                <SquareIcon size={10} color="#FFFFFF" />
                <Text style={styles.stopBtnText}>{t('chat.stop', 'Stop')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={cancelListening}
                style={styles.cancelBtn}
                activeOpacity={0.8}
                accessibilityLabel="Cancel voice input"
              >
                <CloseIcon size={10} color={colors.royalPlum} />
                <Text style={styles.cancelBtnText}>{t('chat.voiceCancel', 'Cancel')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {micState === VOICE_STATES.ERROR && (
            <View style={styles.statusActions}>
              {micErrorMeta?.canRetry !== false && (
                <TouchableOpacity
                  onPress={handleMicPress}
                  style={styles.retryBtn}
                  activeOpacity={0.8}
                  accessibilityLabel="Retry voice input"
                >
                  <RefreshIcon size={10} color="#FFFFFF" />
                  <Text style={styles.stopBtnText}>{t('chat.voiceRetry', 'Retry')}</Text>
                </TouchableOpacity>
              )}
              {micErrorMeta?.suggestKeyboardFallback && (
                <TouchableOpacity
                  onPress={handleManualKeyboardFallback}
                  style={styles.cancelBtn}
                  activeOpacity={0.8}
                  accessibilityLabel="Use keyboard input"
                >
                  <Text style={styles.cancelBtnText}>{t('chat.voiceUseKeyboard', 'Keyboard')}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={dismissErrorBanner}
                style={styles.dismissBtn}
                activeOpacity={0.8}
                accessibilityLabel="Dismiss voice notice"
              >
                <CloseIcon size={11} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : null}

      {/* Independent Voice & AI Reply Bottom Sheet Modal */}
      <Modal
        visible={showLangMenu}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowLangMenu(false)}
      >
        <View style={styles.langModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setShowLangMenu(false)}
            accessibilityLabel="Dismiss language selector"
          />
          <View style={styles.langSheet} testID="composer-language-sheet">
            <View style={styles.langSheetHandle} />
            <View style={styles.langSheetHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.langSheetTitle}>Conversation &amp; Voice Languages</Text>
                <Text style={styles.langSheetSub}>
                  AI reply and microphone input are stored independently.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowLangMenu(false)}
                style={styles.langSheetCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="Close language selector"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <CloseIcon size={16} color={colors.royalPlum} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.langSheetScroll} showsVerticalScrollIndicator={false}>
              <Text style={[styles.langSectionTitle, { textAlign }]}>
                {t('chat.aiChatLangLabel', 'AI Reply Language')} ({selectedChatOpt?.modeBadge || 'Auto'})
              </Text>
              {chatSelectorOptions.map((opt) => {
                const isSelected = opt.value === selectedChatOpt?.value;
                return (
                  <TouchableOpacity
                    key={`chat-pref-${opt.value}`}
                    testID={`composer-ai-lang-option-${opt.value}`}
                    activeOpacity={0.8}
                    onPress={() => setChatLanguagePref(opt.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`AI reply: ${opt.primaryLabel}, ${opt.modeBadge}`}
                    style={[styles.langOptionRow, isSelected && styles.langOptionRowActive]}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={styles.langOptionTitleRow}>
                        <Text style={[styles.langOptionPrimary, opt.dir === 'rtl' && { writingDirection: 'rtl' }]}>
                          {opt.primaryLabel}
                        </Text>
                        {opt.secondaryLabel ? (
                          <Text style={styles.langOptionSecondary}>— {opt.secondaryLabel}</Text>
                        ) : null}
                      </View>
                      {opt.description ? (
                        <Text style={styles.langOptionDesc}>{opt.description}</Text>
                      ) : null}
                    </View>
                    <View style={styles.langOptionRight}>
                      <View style={[styles.langModeBadge, opt.isAuto && styles.langModeBadgeAuto]}>
                        <Text style={styles.langModeBadgeText}>{opt.modeBadge}</Text>
                      </View>
                      {isSelected ? (
                        <CheckIcon size={15} color={colors.royalPlum} strokeWidth={2.5} />
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}

              <Text style={[styles.langSectionTitle, { marginTop: 12, textAlign }]}>
                {t('chat.voiceLangLabel', 'Voice Input Language')} ({selectedVoiceOpt?.primaryLabel || 'English'})
              </Text>
              {voiceSelectorOptions.map((opt) => {
                const isSelected = opt.value === selectedVoiceOpt?.value;
                return (
                  <TouchableOpacity
                    key={`voice-pref-${opt.value}`}
                    testID={`composer-voice-lang-option-${opt.value}`}
                    activeOpacity={0.8}
                    onPress={() => setSelectedLang(opt.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`Voice input: ${opt.primaryLabel}, Manual`}
                    style={[styles.langOptionRow, isSelected && styles.langOptionRowActive]}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={styles.langOptionTitleRow}>
                        <Text style={[styles.langOptionPrimary, opt.dir === 'rtl' && { writingDirection: 'rtl' }]}>
                          {opt.primaryLabel}
                        </Text>
                        {opt.secondaryLabel ? (
                          <Text style={styles.langOptionSecondary}>— {opt.secondaryLabel}</Text>
                        ) : null}
                      </View>
                    </View>
                    <View style={styles.langOptionRight}>
                      <View style={styles.langModeBadge}>
                        <Text style={styles.langModeBadgeText}>{opt.modeBadge}</Text>
                      </View>
                      {isSelected ? (
                        <CheckIcon size={15} color={colors.royalPlum} strokeWidth={2.5} />
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TouchableOpacity
              style={styles.langSheetDoneBtn}
              onPress={() => setShowLangMenu(false)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Done selecting languages"
            >
              <Text style={styles.langSheetDoneText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Main Input Row: Language Pill + Text Input + Direct Microphone Button + Send Button */}
      <View
        style={[
          styles.inputRow,
          { flexDirection: rowDirection },
          isFocused && styles.inputRowFocused,
          isListeningOrProcessing && styles.inputRowListening,
        ]}
      >
        <TouchableOpacity
          testID="composer-lang-pill"
          style={styles.langPill}
          onPress={() => setShowLangMenu((prev) => !prev)}
          activeOpacity={0.75}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityState={{ expanded: showLangMenu }}
          accessibilityLabel={`Language settings: AI ${selectedChatOpt?.primaryLabel || 'Auto'}, Voice ${selectedVoiceOpt?.primaryLabel || 'English'}`}
        >
          <GlobeIcon size={12} color={colors.royalPlum} strokeWidth={2} />
          <Text style={styles.langPillText} numberOfLines={1}>
            {selectedChatOpt?.primaryLabel || 'Auto'}
          </Text>
        </TouchableOpacity>

        {/* High-Contrast Visible Input */}
        <TextInput
          ref={inputRef}
          style={[
            styles.input,
            {
              textAlign:
                /[\u0600-\u06FF]/.test(text) || shortLang === 'ur' || selectedLang === 'ur-IN'
                  ? 'right'
                  : 'left',
            },
          ]}
          placeholder={
            isListeningOrProcessing
              ? t('chat.listeningIn', 'Listening... Speak now', { lang: activeLang.label })
              : t('chat.placeholder', "Ask Yatra AI (e.g. 'How to reach Bhawan?')")
          }
          placeholderTextColor={colors.textMuted}
          value={text}
          onChangeText={setText}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          multiline
          maxLength={1000}
          editable={!isBusy}
          cursorColor={colors.royalPlum}
          selectionColor={colors.softPlum}
          accessibilityLabel="Message input field"
        />

        {/* Direct In-App Voice Input Microphone Button */}
        <TouchableOpacity
          style={[styles.micButton, isListeningOrProcessing && styles.micButtonActive]}
          onPress={handleMicPress}
          disabled={isBusy}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          accessibilityLabel={isListeningOrProcessing ? 'Stop voice listening' : 'Start direct voice input'}
          accessibilityRole="button"
        >
          {isListeningOrProcessing ? (
            <SquareIcon size={14} color="#FFFFFF" />
          ) : (
            <MicIcon size={18} color={colors.royalPlum} strokeWidth={2.2} />
          )}
        </TouchableOpacity>

        {/* Send Button (Always manual user action — voice never auto-sends) */}
        <TouchableOpacity
          style={[styles.sendButton, (!text.trim() || isBusy) && styles.sendButtonDisabled]}
          onPress={handleSend}
          disabled={!text.trim() || isBusy}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          accessibilityLabel="Send message"
        >
          <SendIcon size={15} color="#FFFFFF" strokeWidth={2.4} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'transparent',
    paddingTop: 6,
    paddingHorizontal: 12,
  },
  chipsContainer: {
    flexDirection: 'row',
    paddingBottom: 8,
    gap: 6,
  },
  chip: {
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 16,
    ...Platform.select({
      android: { elevation: 1 },
      ios: {
        shadowColor: '#54152D',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.03,
        shadowRadius: 2,
      },
    }),
  },
  chipText: {
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  statusBanner: {
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusBannerListening: {
    backgroundColor: '#FAEBEC',
    borderColor: colors.danger,
  },
  statusBannerError: {
    backgroundColor: '#FAEBEC',
    borderColor: colors.danger,
  },
  statusBannerCompleted: {
    backgroundColor: '#E8F5EE',
    borderColor: colors.success,
  },
  statusBody: {
    flex: 1,
    gap: 4,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  listeningDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.danger,
  },
  statusText: {
    fontSize: 11,
    color: colors.royalPlum,
    fontWeight: '700',
    flex: 1,
  },
  voiceMeterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingLeft: 14,
  },
  voiceMeterBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: colors.royalPlum,
  },
  voicePrivacyNote: {
    fontSize: 9.5,
    color: colors.textSecondary,
    marginLeft: 6,
    flex: 1,
  },
  statusActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stopBtn: {
    backgroundColor: colors.danger,
    borderRadius: 10,
    paddingVertical: 4,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  retryBtn: {
    backgroundColor: colors.royalPlum,
    borderRadius: 10,
    paddingVertical: 4,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stopBtnText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  cancelBtn: {
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    borderRadius: 10,
    paddingVertical: 4,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  cancelBtnText: {
    color: colors.royalPlum,
    fontSize: 10,
    fontWeight: '700',
  },
  dismissBtn: {
    padding: 4,
  },
  langModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 10, 16, 0.56)',
    justifyContent: 'flex-end',
  },
  langSheet: {
    backgroundColor: '#FFFCF9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1.5,
    borderColor: '#DFCFC1',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 22,
    maxHeight: '82%',
  },
  langSheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#DFCFC1',
    marginBottom: 10,
  },
  langSheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#EAE0D6',
    paddingBottom: 10,
    marginBottom: 10,
  },
  langSheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#54152D',
  },
  langSheetSub: {
    fontSize: 11.5,
    color: '#6E5A50',
    marginTop: 2,
  },
  langSheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  langSheetScroll: {
    flexGrow: 0,
  },
  langSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#54152D',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  langOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAE0D6',
    backgroundColor: '#FFFFFF',
    marginBottom: 6,
    gap: 8,
  },
  langOptionRowActive: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1.5,
    borderColor: '#54152D',
  },
  langOptionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  langOptionPrimary: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#54152D',
  },
  langOptionSecondary: {
    fontSize: 12,
    fontWeight: '600',
    color: '#796D69',
  },
  langOptionDesc: {
    fontSize: 11.5,
    color: '#6E5A50',
    marginTop: 2,
  },
  langOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  langModeBadge: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  langModeBadgeAuto: {
    backgroundColor: '#EFE4DA',
    borderColor: '#A3826C',
  },
  langModeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#54152D',
  },
  langSheetDoneBtn: {
    marginTop: 10,
    backgroundColor: '#54152D',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  langSheetDoneText: {
    color: '#F7F1EB',
    fontSize: 14,
    fontWeight: '800',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1.5,
    borderColor: colors.borderDefault,
    borderRadius: 26,
    paddingHorizontal: 10,
    paddingVertical: 4,
    ...Platform.select({
      android: { elevation: 2 },
      ios: {
        shadowColor: '#54152D',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 5,
      },
    }),
  },
  inputRowFocused: {
    borderColor: colors.champagneTaupe,
  },
  inputRowListening: {
    borderColor: colors.danger,
    backgroundColor: '#FAEBEC',
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 7,
    borderRadius: 10,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    marginRight: 4,
    marginBottom: 5,
  },
  langPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.royalPlum,
  },
  input: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 20,
    color: colors.textPrimary,
    minHeight: 38,
    maxHeight: 120,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 4,
    textAlignVertical: 'top',
    fontWeight: '500',
  },
  micButton: {
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
    marginBottom: 3,
  },
  micButtonActive: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  sendButton: {
    backgroundColor: colors.royalPlum,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
    marginBottom: 3,
  },
  sendButtonDisabled: {
    backgroundColor: colors.warmBeige,
    opacity: 0.5,
  },
});
