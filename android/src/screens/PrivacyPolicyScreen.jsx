import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Header from '../components/Header';
import { ShieldIcon, InfoIcon } from '../components/Icons';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import { fetchPrivacyPolicy } from '../services/api';
import { DEFAULT_PRIVACY_BUNDLE } from '../utils/privacyConfig';

export default function PrivacyPolicyScreen({ navigation }) {
  const insets = useSafeAreaInsets();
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
        // Use local transparency defaults offline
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

  return (
    <View style={styles.container}>
      <Header
        title="Privacy, Terms & AI Notice"
        subtitle={`Policy v${bundle.policy_version} • 18+ Account Eligibility`}
        showBack={true}
        onBackPress={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 24, spacing.xl) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Legal Review Notice */}
        <View style={styles.warningCard}>
          <Text style={styles.warningTitle}>Transparency Draft (Requires Formal Legal Review)</Text>
          <Text style={styles.warningText}>{bundle.legal_review_banner}</Text>
          {loading && <ActivityIndicator size="small" color="#92400E" style={{ marginTop: 6 }} />}
        </View>

        {/* Simulation Non-Validity Notice */}
        <View style={styles.dangerNoticeCard}>
          <Text style={styles.dangerNoticeTitle}>Non-Official Prototype Disclaimer</Text>
          <Text style={styles.dangerNoticeText}>{bundle.simulation_notice}</Text>
        </View>

        {/* Privacy Sections */}
        {(bundle.privacy_sections || []).map((sec) => (
          <View key={sec.id} style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <ShieldIcon size={16} color={colors.primary} />
              <Text style={styles.sectionHeader}>{sec.heading}</Text>
            </View>
            {(sec.bullets || []).map((b, idx) => (
              <Text key={idx} style={styles.bulletText}>
                • {b}
              </Text>
            ))}
          </View>
        ))}

        {/* Terms of Service */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <InfoIcon size={16} color={colors.primary} />
            <Text style={styles.sectionHeader}>Terms of Service Summary</Text>
          </View>
          {(bundle.terms_sections || []).map((sec) => (
            <Text key={sec.id} style={styles.bulletText}>
              <Text style={styles.bold}>{sec.heading}: </Text>
              {sec.text}
            </Text>
          ))}
        </View>

        {/* Retention Schedule */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeader}>Configurable Data Retention</Text>
          <Text style={styles.bulletText}>
            • OTP Codes: ~{retention.otp_expiry_seconds}s validity (+~{retention.otp_purge_grace_seconds}s cleanup grace)
          </Text>
          <Text style={styles.bulletText}>
            • Guest Session Capability Tokens: {retention.guest_session_days} days
          </Text>
          <Text style={styles.bulletText}>
            • Authenticated Sessions: {retention.auth_session_days} days (or immediate on Sign Out / Deletion)
          </Text>
          <Text style={styles.bulletText}>
            • Saved Records: {retention.saved_records_policy}
          </Text>
          <Text style={styles.mutedNote}>{retention.legal_review_note}</Text>
        </View>

        {/* Grievance Contact */}
        <View style={styles.grievanceCard} testID="android-grievance-card">
          <Text style={styles.grievanceTitle}>Privacy &amp; Grievance Contact (Configurable)</Text>
          <Text style={styles.grievanceLine}>
            <Text style={styles.bold}>Operator: </Text>
            {grievance.operator_name}
          </Text>
          <Text style={styles.grievanceLine}>
            <Text style={styles.bold}>Desk / Role: </Text>
            {grievance.officer_title}
          </Text>
          <Text style={styles.grievanceLine}>
            <Text style={styles.bold}>Email: </Text>
            {grievance.contact_email || 'Not configured (PRIVACY_GRIEVANCE_CONTACT_EMAIL)'}
          </Text>
          {Boolean(grievance.contact_phone) && (
            <Text style={styles.grievanceLine}>
              <Text style={styles.bold}>Phone: </Text>
              {grievance.contact_phone}
            </Text>
          )}
          <Text style={styles.grievanceLine}>
            <Text style={styles.bold}>Response Target: </Text>
            {grievance.response_target}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: spacing.md,
    gap: spacing.md,
  },
  warningCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 12,
    padding: spacing.md,
  },
  warningTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#92400E',
    marginBottom: 4,
  },
  warningText: {
    fontSize: 12,
    color: '#78350F',
    lineHeight: 18,
  },
  dangerNoticeCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 12,
    padding: spacing.md,
  },
  dangerNoticeTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#991B1B',
    marginBottom: 4,
  },
  dangerNoticeText: {
    fontSize: 12,
    color: '#7F1D1D',
    lineHeight: 18,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  sectionHeader: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 4,
  },
  bulletText: {
    fontSize: 12.5,
    color: colors.text,
    lineHeight: 19,
    marginBottom: 4,
  },
  bold: {
    fontWeight: '700',
  },
  mutedNote: {
    fontSize: 11.5,
    color: colors.textLight,
    marginTop: 4,
    lineHeight: 16,
  },
  grievanceCard: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 12,
    padding: spacing.md,
  },
  grievanceTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0369A1',
    marginBottom: 6,
  },
  grievanceLine: {
    fontSize: 12.5,
    color: '#0C4A6E',
    lineHeight: 18,
    marginBottom: 3,
  },
});

