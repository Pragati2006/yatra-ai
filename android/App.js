import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { LanguageProvider } from './src/i18n/LanguageContext';
import { AuthProvider } from './src/context/AuthContext';
import { initApiConfig } from './src/services/api';
import RootErrorBoundary from './src/components/RootErrorBoundary';

export default function App() {
  useEffect(() => {
    initApiConfig().catch(() => {});
  }, []);

  return (
    <SafeAreaProvider>
      <RootErrorBoundary>
        <LanguageProvider>
          <AuthProvider>
            <StatusBar style="light" />
            <AppNavigator />
          </AuthProvider>
        </LanguageProvider>
      </RootErrorBoundary>
    </SafeAreaProvider>
  );
}
