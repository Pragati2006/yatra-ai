import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import Header from '../components/Header';
import YatraLogo from '../components/YatraLogo';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth, deriveDisplayName } from '../context/AuthContext';
import {
  requestOtp,
  verifyOtp,
  logoutUser,
  getStoredAuthToken,
  getAuthMe,
  subscribeAuthInvalidation,
  saveConversation,
} from '../services/api';
import {
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
  setMobilePolicyConsentAck,
} from '../utils/privacyConfig';
import {
  getStoredUser,
  setStoredUser,
  removeStoredUser,
  getLocalChatMessages,
  clearLocalChatMessages,
  adoptGuestBookingDraftForUser,
} from '../utils/storage';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { t, textAlign } = useLanguage();
  const {
    user: authUser,
    hasToken: authHasToken,
    isHydrating: authHydrating,
    refreshAuth,
    signInWithUser,
    signOut,
  } = useAuth();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState(() => (authUser || authHasToken ? 'authenticated' : 'email')); // 'email' | 'otp' | 'authenticated'
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [currentUser, setCurrentUser] = useState(() => authUser || null);
  const [adultPolicyAccepted, setAdultPolicyAccepted] = useState(false);

  useEffect(() => {
    if (authUser) {
      setCurrentUser(authUser);
      setStep('authenticated');
    } else if (!authHydrating && !authHasToken) {
      setCurrentUser(null);
      setStep((prev) => (prev === 'otp' ? 'otp' : 'email'));
    }
  }, [authUser, authHasToken, authHydrating]);

  useEffect(() => {
    checkCurrentAuth();
    const unsubFocus = navigation?.addListener
      ? navigation.addListener('focus', () => {
          refreshAuth({ silent: Boolean(authUser) });
        })
      : null;
    const unsubInvalidation = subscribeAuthInvalidation(() => {
      setCurrentUser(null);
      setStep('email');
      setOtp('');
    });
    return () => {
      if (typeof unsubFocus === 'function') unsubFocus();
      unsubInvalidation();
    };
  }, [navigation, refreshAuth]);

  useEffect(() => {
    let timer;
    if (cooldown > 0) {
      timer = setInterval(() => {
        setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [cooldown]);

  const checkCurrentAuth = async () => {
    const restored = await refreshAuth({ silent: Boolean(authUser) });
    if (restored) {
      setCurrentUser(restored);
      setStep('authenticated');
      return;
    }
    const token = await getStoredAuthToken();
    const user = await getStoredUser();
    if (!token) {
      if (user) {
        await removeStoredUser();
      }
      setCurrentUser(null);
      setStep((prev) => (prev === 'otp' ? 'otp' : 'email'));
      return;
    }

    if (user) {
      setCurrentUser(user);
      setStep('authenticated');
    }

    try {
      const me = await getAuthMe();
      if (me?.authenticated && me?.user) {
        await signInWithUser(me.user);
        setCurrentUser(me.user);
        setStep('authenticated');
      } else if (me && me.authenticated === false) {
        setCurrentUser(null);
        setStep('email');
      }
    } catch (err) {
      if (err?.status === 401 || err?.authInvalidated) {
        setCurrentUser(null);
        setStep('email');
      }
      // Preserve offline/cold-start cached session on transient network errors
    }
  };

  const handleSendOtp = async (isResend = false) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !EMAIL_REGEX.test(cleanEmail)) {
      Alert.alert('Invalid Email', 'Please enter a valid email address (e.g., devotee@example.com).');
      return;
    }

    if (isResend && cooldown > 0) {
      Alert.alert('Please Wait', `You can request another verification code in ${cooldown} seconds.`);
      return;
    }

    setLoading(true);
    try {
      const res = await requestOtp(cleanEmail);
      setStep('otp');
      setCooldown(res?.cooldown_seconds || 60);
      Alert.alert(
        'Verification Code Sent',
        `A 6-digit verification code has been dispatched to ${cleanEmail}. Please check your inbox and spam folder.`
      );
    } catch (err) {
      const errMsg =
        err?.data?.detail?.message ||
        err?.data?.message ||
        err?.message ||
        'Unable to send verification code. Please verify your email address and check backend connectivity.';
      Alert.alert('Request Failed', errMsg);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();

    if (!cleanOtp || cleanOtp.length !== 6 || !/^\d+$/.test(cleanOtp)) {
      Alert.alert('Invalid Code', 'Please enter the 6-digit numeric verification code.');
      return;
    }

    if (!adultPolicyAccepted) {
      Alert.alert(
        'Age & Policy Confirmation Required',
        'Independent Yatra AI accounts require confirming age 18+ and accepting the Privacy Policy & Terms of Service.'
      );
      return;
    }

    setLoading(true);
    try {
      const res = await verifyOtp(cleanEmail, cleanOtp, {
        isAdultConfirmed: true,
        policyAccepted: true,
        policyVersion: PRIVACY_POLICY_VERSION,
        termsVersion: TERMS_VERSION,
      });
      await setMobilePolicyConsentAck({
        policyVersion: PRIVACY_POLICY_VERSION,
        termsVersion: TERMS_VERSION,
        isAdultConfirmed: true,
      });

      const userProfile = {
        email: res?.user?.email || cleanEmail,
        name: res?.user?.name || res?.user?.preferences?.name || deriveDisplayName({ email: res?.user?.email || cleanEmail }),
        user_id: res?.user?.user_id,
        role: 'Devotee Pilgrim (Verified)',
        authenticatedAt: new Date().toISOString(),
      };
      await signInWithUser(userProfile);
      setCurrentUser(userProfile);

      if (route?.params?.returnScreen === 'Booking' && userProfile.user_id) {
        await adoptGuestBookingDraftForUser(userProfile.user_id);
      }

      // Non-blocking guest conversation migration to MongoDB Atlas / Cloud
      try {
        const localMsgs = await getLocalChatMessages();
        if (localMsgs && localMsgs.length > 1) {
          const firstUser = localMsgs.find((m) => m.role === 'user');
          const title = firstUser?.content ? firstUser.content.slice(0, 45) : 'Pilgrimage Consultation';
          await saveConversation(title, localMsgs);
          await clearLocalChatMessages();
        }
      } catch {
        // non-blocking guest migration
      }

      setStep('authenticated');
      const nonPersistentNotice =
        res?._tokenStorage && res._tokenStorage.persisted === false
          ? `\n\nSecurity Notice: ${res._tokenStorage.notice}`
          : '';
      Alert.alert(
        'Welcome Devotee',
        `You are now verified and signed in to Yatra AI.${nonPersistentNotice}`,
        [
          {
            text: 'Continue',
            onPress: () => {
              if (route?.params?.returnScreen) {
                navigation.navigate(route.params.returnScreen, {
                  returnStep: route.params.returnStep || 1,
                  ...(route.params.returnParams || {}),
                  completedAuthAction:
                    route.params.returnAction ||
                    route.params.returnParams?.resumeAuthAction ||
                    null,
                  authCompletedAt: Date.now(),
                });
              } else if (navigation.canGoBack()) {
                navigation.goBack();
              }
            },
          },
        ]
      );
    } catch (err) {
      const errMsg =
        err?.data?.detail?.message ||
        err?.data?.message ||
        err?.message ||
        'Incorrect or expired verification code. Please check the code and try again.';
      Alert.alert('Verification Failed', errMsg);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert('Confirm Sign Out', 'Are you sure you want to sign out from your Yatra AI session?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await signOut();
          await removeStoredUser();
          setCurrentUser(null);
          setStep('email');
          setEmail('');
          setOtp('');
          setCooldown(0);
        },
      },
    ]);
  };

  const handleGuestContinue = () => {
    navigation.replace('MainTabs');
  };

  const handleChangeEmail = () => {
    setStep('email');
    setOtp('');
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
    >
      <Header
        title="Devotee Authentication"
        subtitle="Passwordless Email Verification"
        showBack={true}
        onBackPress={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, spacing.xl) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandingSection}>
          <YatraLogo size={64} />
          <Text style={styles.brandingTitle}>Shri Mata Vaishno Devi</Text>
          <Text style={styles.brandingSubtitle}>
            Devotee Identity & Verification
          </Text>
        </View>

        {authHydrating && !currentUser && step !== 'otp' ? (
          <View style={styles.formCard} testID="auth-hydrating-card">
            <ActivityIndicator size="large" color={colors.primary} style={{ marginBottom: spacing.sm }} />
            <Text style={[styles.formTitle, { textAlign: 'center' }]}>Restoring Devotee Session...</Text>
            <Text style={[styles.formSubtitle, { textAlign: 'center', marginBottom: 0 }]}>
              Verifying your saved Yatra AI credentials securely.
            </Text>
          </View>
        ) : step === 'authenticated' || (authHasToken && currentUser) ? (
          <View style={styles.profileCard} testID="auth-authenticated-profile-card">
            <Text style={styles.profileBadge}>Verified Devotee</Text>
            <Text style={[styles.formTitle, { marginBottom: 4 }]} testID="profile-user-name">
              {deriveDisplayName(currentUser)}
            </Text>
            <Text style={styles.profileEmail} testID="profile-user-email">
              {currentUser?.email || 'Authenticated Devotee'}
            </Text>
            <Text style={styles.profileRole}>{currentUser?.role || 'Devotee Pilgrim (Verified)'}</Text>
            <Text style={styles.profileDate}>
              Signed in: {new Date(currentUser?.authenticatedAt || currentUser?.created_at || Date.now()).toLocaleDateString()}
            </Text>

            <View style={styles.profileActions}>
              <TouchableOpacity
                style={styles.continueBtn}
                onPress={() => {
                  if (route?.params?.returnScreen) {
                    navigation.navigate(route.params.returnScreen, {
                      returnStep: route.params.returnStep || 1,
                      ...route.params.returnParams,
                    });
                  } else {
                    navigation.replace('MainTabs');
                  }
                }}
              >
                <Text style={styles.continueBtnText}>
                  {route?.params?.returnScreen ? `Return to ${route.params.returnScreen} →` : 'Proceed to Yatra AI →'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.logoutBtn}
                onPress={handleLogout}
              >
                <Text style={styles.logoutBtnText}>Sign Out</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.formCard}>
            {step === 'email' ? (
              <>
                <Text style={[styles.formTitle, { textAlign }]}>{t('auth.title', 'Devotee Email Login')}</Text>
                <Text style={[styles.formSubtitle, { textAlign }]}>
                  {t('auth.subtitle', 'Enter your email address to receive a secure 6-digit verification code. No password or phone number required.')}
                </Text>

                <View style={styles.inputContainer}>
                  <TextInput
                    style={[styles.emailInput, { textAlign }]}
                    value={email}
                    onChangeText={setEmail}
                    placeholder={t('auth.emailPlaceholder', 'devotee@example.com')}
                    placeholderTextColor={colors.textLight}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!loading}
                  />
                </View>

                <View
                  style={{
                    backgroundColor: '#F8F4EC',
                    borderColor: '#E5D2AD',
                    borderWidth: 1,
                    borderRadius: 10,
                    padding: 10,
                    marginBottom: 14,
                  }}
                >
                  <TouchableOpacity
                    testID="android-auth-adult-policy-checkbox"
                    onPress={() => setAdultPolicyAccepted((v) => !v)}
                    activeOpacity={0.75}
                    style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}
                  >
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 5,
                        borderWidth: 1.5,
                        borderColor: adultPolicyAccepted ? colors.primary : '#9C8A7A',
                        backgroundColor: adultPolicyAccepted ? colors.primary : '#FFFFFF',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginTop: 2,
                      }}
                    >
                      {adultPolicyAccepted && (
                        <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>✓</Text>
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12.5, color: '#4A3B32', lineHeight: 18 }}>
                        I confirm I am <Text style={{ fontWeight: '700' }}>18 years or older</Text> (independent accounts are restricted under 18) and accept the Privacy Policy &amp; Terms of Service.
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="android-auth-open-privacy-btn"
                    onPress={() => navigation.navigate('PrivacyPolicy')}
                    style={{ marginTop: 6, alignSelf: 'flex-start', paddingLeft: 30 }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary, textDecorationLine: 'underline' }}>
                      Read Privacy Policy, Terms &amp; AI Disclosure
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={[styles.submitBtn, (loading || !email.trim() || !adultPolicyAccepted) && styles.btnDisabled]}
                  onPress={() => {
                    if (!adultPolicyAccepted) {
                      Alert.alert(
                        'Age & Policy Confirmation Required',
                        'Independent accounts require confirming age 18+ and accepting the Privacy Policy & Terms of Service.'
                      );
                      return;
                    }
                    handleSendOtp(false);
                  }}
                  disabled={loading || !email.trim()}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.surface} />
                  ) : (
                    <Text style={styles.submitBtnText}>{t('auth.sendOtp', 'Send Verification Code →')}</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={[styles.formTitle, { textAlign }]}>{t('auth.otpLabel', 'Enter Verification Code')}</Text>
                <Text style={[styles.formSubtitle, { textAlign }]}>
                  {t('auth.otpLabel', 'Enter the 6-digit verification code sent to')} {email.trim().toLowerCase()}
                </Text>

                <TextInput
                  style={styles.otpInput}
                  value={otp}
                  onChangeText={setOtp}
                  placeholder="• • • • • •"
                  placeholderTextColor={colors.textLight}
                  keyboardType="number-pad"
                  maxLength={6}
                  textAlign="center"
                  editable={!loading}
                />

                <TouchableOpacity
                  style={[styles.submitBtn, (loading || otp.trim().length !== 6) && styles.btnDisabled]}
                  onPress={handleVerifyOtp}
                  disabled={loading || otp.trim().length !== 6}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.surface} />
                  ) : (
                    <Text style={styles.submitBtnText}>{t('auth.verifyOtp', 'Verify & Enter Yatra AI →')}</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.resendBtn}
                  onPress={() => handleSendOtp(true)}
                  disabled={loading || cooldown > 0}
                >
                  <Text style={[styles.resendBtnText, cooldown > 0 && styles.resendBtnDisabled]}>
                    {cooldown > 0 ? `${t('auth.resendOtp', 'Resend Code')} (${cooldown}s)` : t('auth.resendOtp', 'Resend Verification Code')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.backToEmailBtn}
                  onPress={handleChangeEmail}
                  disabled={loading}
                >
                  <Text style={styles.backToEmailText}>← {t('auth.changeEmail', 'Change Email Address')}</Text>
                </TouchableOpacity>
              </>
            )}

            <View style={styles.divider}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OR</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity
              style={styles.guestBtn}
              onPress={handleGuestContinue}
            >
              <Text style={styles.guestBtnText}>{t('auth.continueGuest', 'Continue as Guest Devotee')}</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.securityFooter}>
          <Text style={styles.securityText}>
            Authentication tokens are encrypted using device-level hardware keystore (Expo.SecureStore).
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: spacing.lg,
    alignItems: 'center',
  },
  brandingSection: {
    alignItems: 'center',
    marginVertical: spacing.md,
  },
  brandingTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary,
    marginTop: spacing.sm,
  },
  brandingSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: spacing.radiusLg,
    padding: spacing.lg,
    width: '100%',
    ...spacing.shadowMd,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  formTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  formSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.md,
    lineHeight: 18,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: spacing.radiusMd,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
    backgroundColor: colors.surfaceSecondary,
  },
  emailInput: {
    flex: 1,
    height: 48,
    fontSize: 15,
    color: colors.text,
  },
  otpInput: {
    height: 52,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: spacing.radiusMd,
    fontSize: 24,
    letterSpacing: 10,
    backgroundColor: colors.surfaceSecondary,
    color: colors.primary,
    fontWeight: '700',
    marginBottom: spacing.md,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: spacing.radiusMd,
    alignItems: 'center',
    ...spacing.shadowSm,
  },
  submitBtnText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  resendBtn: {
    marginTop: spacing.sm,
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  resendBtnText: {
    fontSize: 13,
    color: colors.primary,
    fontWeight: '600',
  },
  resendBtnDisabled: {
    color: colors.textMuted,
  },
  backToEmailBtn: {
    marginTop: spacing.xs,
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  backToEmailText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: spacing.md,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.borderLight,
  },
  dividerText: {
    marginHorizontal: spacing.sm,
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  guestBtn: {
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldSubtle,
    paddingVertical: 12,
    borderRadius: spacing.radiusMd,
    alignItems: 'center',
  },
  guestBtnText: {
    color: colors.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: spacing.radiusLg,
    padding: spacing.lg,
    width: '100%',
    alignItems: 'center',
    ...spacing.shadowMd,
  },
  profileBadge: {
    backgroundColor: '#DEF7EC',
    color: '#03543F',
    fontWeight: '700',
    fontSize: 12,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: spacing.radiusSm,
    marginBottom: spacing.sm,
  },
  profileEmail: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 4,
  },
  profileRole: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  profileDate: {
    fontSize: 11,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  profileActions: {
    width: '100%',
    gap: spacing.sm,
  },
  continueBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: spacing.radiusMd,
    alignItems: 'center',
  },
  continueBtnText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
  logoutBtn: {
    borderWidth: 1,
    borderColor: colors.error,
    paddingVertical: 10,
    borderRadius: spacing.radiusMd,
    alignItems: 'center',
  },
  logoutBtnText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: '600',
  },
  securityFooter: {
    marginTop: spacing.xl,
    paddingHorizontal: spacing.md,
  },
  securityText: {
    fontSize: 11.5,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 16,
  },
});
