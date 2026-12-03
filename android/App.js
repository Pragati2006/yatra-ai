import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { LanguageProvider } from './src/i18n/LanguageContext';
import { initApiConfig } from './src/services/api';

export default function App() {
  useEffect(() => {
    initApiConfig().catch(() => {});
  }, []);

  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <StatusBar style="light" />
        <AppNavigator />
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
